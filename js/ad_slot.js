/**
 * 山河志 · 刊记（广告位）运行时
 * ---------------------------------------------------------------
 * 设计原则：广告位在"没有广告"时也必须是一个完成态，而不是一个坏掉的占位框。
 *
 * 三条硬性行为：
 *   1. **不塌陷** —— 未填充时保留预留高度，显示"待刊"空态；关闭后整槽移除。
 *   2. **可关闭且被记住** —— 写入 localStorage，同一 slotId 不再渲染。
 *   3. **可接管** —— 页面上任意位置挂 window.ATLAS_AD_FILL[slotId] = fn，
 *      或直接在 HTML 里预置内容；本脚本只负责编排，不假设任何广告网络。
 *
 * 接入真实广告的四种方式（优先级从高到低）：
 *   A. window.ATLAS_AD_FILL['headline'] = (slotEl, bodyEl) => { ... }
 *   B. 在 <div class="ad-slot-body"> 里预写 HTML（服务端渲染直出）
 *   C. 在 brand.config.js 的 ads.slots[slotId].html 里配置一段 HTML
 *   D. 什么都不做 → 显示"待刊"空态
 *
 * 用法见 docs/design/ad-slots.md。
 */
(function () {
  'use strict';

  if (typeof document === 'undefined') return;

  var STORE_KEY = 'atlas.ad.dismissed.v1';
  var SLOT_SELECTOR = '[data-ad-slot]';

  /* ---------------- 关闭记忆 ---------------- */

  function readDismissed() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return {};
      var obj = JSON.parse(raw);
      return obj && typeof obj === 'object' ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function writeDismissed(map) {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(map));
    } catch (e) {
      /* 隐私模式 / 存储禁用：静默降级为"本次会话内关闭" */
    }
  }

  var dismissed = readDismissed();

  /* ---------------- 全局开关 ----------------
   * brand.config.js 的 ads.enabled 可一次性关闭全站刊位（审核期/活动期用）。
   * 这是"运维开关"，优先于一切：关掉后连空态都不渲染，页面回到无广告形态。
   *
   * 嵌入模式 (?embed=1) 强制关停：iframe 视口通常只有 300-400px 高，
   * 任何刊位都会把地图挤没。这条规则写死在代码里，避免运营误开。
   */
  function adsConfig() {
    var b = window.BRAND;
    return (b && b.ads) || null;
  }

  function isEmbedMode() {
    try {
      return /[?&]embed=1(?:&|$)/.test(window.location.search);
    } catch (e) {
      return false;
    }
  }

  function isGloballyOn() {
    if (isEmbedMode()) return false;
    var ads = adsConfig();
    return !ads || ads.enabled !== false;
  }

  function slotConfig(slotId) {
    var ads = adsConfig();
    var slots = ads && ads.slots;
    return (slots && slots[slotId]) || null;
  }

  /* ---------------- 同意闸门 ----------------
   * 任何第三方广告代码都必须在用户同意之后才落地。三个来源都要挡：
   *   · 配置里的 html（含 <script>）
   *   · 运行时填充函数 ATLAS_AD_FILL
   *   · 服务端预置在 .ad-slot-body 里的内容（构建期 SSR）
   * 没有同意 → 一律退回"待刊"空态，连域名解析都不发生。
   * 同意逻辑在 js/consent.js；本文件只问，不管。
   */
  function adsAllowed() {
    var c = window.ATLAS_CONSENT;
    if (!c || typeof c.allowsAds !== 'function') return false;
    return c.allowsAds();
  }

  function injectAdHtml(slot, body, html) {
    var c = window.ATLAS_CONSENT;
    if (c && typeof c.inject === 'function') {
      return c.inject(slot.getAttribute('data-ad-slot') || '', body, html);
    }
    body.innerHTML = html;
    return true;
  }

  /* ---------------- 埋点 ---------------- */

  function track(event, slotId, extra) {
    var payload = { event: event, slot: slotId };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) payload[k] = extra[k];
      }
    }
    try {
      if (window.atlasTrack && typeof window.atlasTrack === 'function') {
        window.atlasTrack(event, payload);
      } else if (window.ATLAS_TRACK && typeof window.ATLAS_TRACK.emit === 'function') {
        window.ATLAS_TRACK.emit(event, payload);
      }
    } catch (e) {
      /* 埋点永不影响主流程 */
    }
  }

  /* ---------------- 渲染 ---------------- */

  function buildChrome(slot, slotId, format) {
    var label = document.createElement('span');
    label.className = 'ad-slot-label';
    label.innerHTML = '<span class="ad-slot-mark">刊记</span>';
    slot.appendChild(label);

    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'ad-slot-close';
    close.setAttribute('aria-label', '关闭此刊记');
    close.textContent = '×';
    close.addEventListener('click', function (evt) {
      evt.preventDefault();
      evt.stopPropagation();
      dismiss(slot, slotId);
    });
    slot.appendChild(close);
  }

  function buildEmpty(body, format) {
    var hint = document.createElement('div');
    hint.className = 'ad-slot-hint';
    var title = '待刊';
    var sub = '刊位预留';
    if (format === 'banner') sub = '天内通栏 · 预留刊位';
    else if (format === 'native') sub = '天内通栏 · 预留刊位';
    else if (format === 'rail') sub = '侧栏方牌 · 预留刊位';
    else if (format === 'ear') sub = '书耳 · 预留';
    else if (format === 'sheet') sub = '页内刊记 · 预留';
    else if (format === 'colophon') sub = '卷末牌记 · 预留刊位';

    // 未同意广告时，空态要说明原因，否则读者会以为广告位坏了
    var c = window.ATLAS_CONSENT;
    var denied = c && typeof c.decided === 'function' && c.decided() && !(c.allowsAds && c.allowsAds());
    if (denied) {
      title = '未开启广告';
      sub = '尊重你的选择 · 可在隐私政策中更改';
    }
    hint.innerHTML = '<strong>' + title + '</strong>' + sub;
    body.appendChild(hint);
  }

  function dismiss(slot, slotId) {
    slot.classList.add('is-dismissed');
    dismissed[slotId] = Date.now();
    writeDismissed(dismissed);
    track('ad_slot_dismiss', slotId);
  }

  function fillSlot(slot) {
    var slotId = slot.getAttribute('data-ad-slot');
    if (!slotId) return;

    // 全局关停：整个刊位从布局移除（审核期 / 活动期一键关闭全站广告）
    if (!isGloballyOn()) {
      slot.classList.add('is-dismissed');
      return;
    }

    // 单刊位关停
    var ownConf = slotConfig(slotId);
    if (ownConf && ownConf.enabled === false) {
      slot.classList.add('is-dismissed');
      return;
    }

    // 已被用户关闭：连预留高度都不占
    if (dismissed[slotId]) {
      slot.classList.add('is-dismissed');
      return;
    }

    var format = slot.getAttribute('data-ad-format') || 'inline';
    var body = slot.querySelector('.ad-slot-body');
    if (!body) {
      body = document.createElement('div');
      body.className = 'ad-slot-body';
      slot.appendChild(body);
    }

    buildChrome(slot, slotId, format);

    var allowed = adsAllowed();

    // 优先级 A：运行时填充函数
    var filler = allowed && window.ATLAS_AD_FILL && window.ATLAS_AD_FILL[slotId];
    if (typeof filler === 'function') {
      try {
        body.innerHTML = '';
        filler(slot, body);
        if (body.childNodes.length) {
          slot.classList.add('has-content');
          track('ad_slot_fill', slotId, { source: 'runtime' });
          return;
        }
      } catch (e) {
        /* 填充器出错时退回空态，而不是留一个破框 */
      }
    }

    // 优先级 B：服务端已在 body 内预置内容（同样受同意闸门约束）
    if (
      allowed &&
      body.childNodes.length &&
      !body.querySelector('.ad-slot-hint')
    ) {
      slot.classList.add('has-content');
      track('ad_slot_fill', slotId, { source: 'ssr' });
      return;
    }

    // 优先级 C：品牌配置里的一段 HTML（受同意闸门约束）
    var cfg = window.BRAND && window.BRAND.ads && window.BRAND.ads.slots;
    var conf = cfg && cfg[slotId];
    if (allowed && conf && typeof conf.html === 'string' && conf.html.trim()) {
      if (injectAdHtml(slot, body, conf.html)) {
        slot.classList.add('has-content');
        track('ad_slot_fill', slotId, { source: 'config' });
        return;
      }
    }

    // 优先级 D：空态
    body.innerHTML = '';
    slot.classList.add('ad-slot--empty');
    buildEmpty(body, format);
    track('ad_slot_view', slotId, { state: 'empty' });
  }

  /* ---------------- 曝光观察 ---------------- */

  function observeView(slot) {
    if (!('IntersectionObserver' in window)) return;
    var slotId = slot.getAttribute('data-ad-slot');
    if (!slot.classList.contains('has-content')) return;

    var seen = false;
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting && !seen) {
            seen = true;
            track('ad_slot_view', slotId, {
              state: 'filled',
              ratio: Math.round(entry.intersectionRatio * 100),
            });
            io.disconnect();
          }
        });
      },
      { threshold: 0.5 }
    );
    io.observe(slot);
  }

  /* ---------------- 引导 ---------------- */

  function boot() {
    var slots = document.querySelectorAll(SLOT_SELECTOR);
    for (var i = 0; i < slots.length; i++) {
      fillSlot(slots[i]);
      observeView(slots[i]);
    }
  }

  /* 同意发生变化时重绘：同意 → 真正加载广告；拒绝 → 退回空态。
   * 这一步是"拒绝不是摆设"的关键：不是只在加载时判断一次。 */
  function onConsentChange() {
    var slots = document.querySelectorAll(SLOT_SELECTOR);
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      slot.removeAttribute('data-ad-ready');
      slot.classList.remove('has-content', 'ad-slot--empty');
      var body = slot.querySelector('.ad-slot-body');
      if (body) body.innerHTML = '';
      var existingLabel = slot.querySelector('.ad-slot-label');
      var existingClose = slot.querySelector('.ad-slot-close');
      if (existingLabel && existingLabel.parentNode) existingLabel.parentNode.removeChild(existingLabel);
      if (existingClose && existingClose.parentNode) existingClose.parentNode.removeChild(existingClose);
      fillSlot(slot);
      observeView(slot);
    }
  }

  // 对外暴露，便于后续动态插入的插槽（如浮层刊记）手动初始化
  window.ATLAS_AD = {
    boot: boot,
    refresh: function () {
      var slots = document.querySelectorAll(SLOT_SELECTOR + ':not([data-ad-ready])');
      for (var i = 0; i < slots.length; i++) {
        slots[i].setAttribute('data-ad-ready', '1');
        fillSlot(slots[i]);
        observeView(slots[i]);
      }
    },
    reset: function () {
      dismissed = {};
      writeDismissed({});
    },
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  if (window.ATLAS_CONSENT && typeof window.ATLAS_CONSENT.onChange === 'function') {
    window.ATLAS_CONSENT.onChange(onConsentChange);
  }
})();
