/**
 * 山河志 · 刊记（广告位）运行时
 * ---------------------------------------------------------------
 * 设计原则：广告位在"没有广告"时也必须是一个完成态，而不是一个坏掉的占位框。
 *
 * 三条硬性行为：
 *   1. **不塌陷** —— 读者尚未选择同意时保留预留高度、显示版心空态；
 *      刊位关闭或读者已拒绝时整槽移除，不留空框。
 *   2. **可关闭且被记住** —— 写入 localStorage，同一 slotId 不再渲染。
 *   3. **可接管** —— 页面上任意位置挂 window.ATLAS_AD_FILL[slotId] = fn，
 *      或直接在 HTML 里预置内容；本脚本只负责编排，不假设任何广告网络。
 *
 * 接入真实广告的四种方式（优先级从高到低）：
 *   A. window.ATLAS_AD_FILL['headline'] = (slotEl, bodyEl) => { ... }
 *   B. 在 <div class="ad-slot-body"> 里预写 HTML（服务端渲染直出）
 *   C. 在 brand.config.js 的 ads.slots[slotId].html 里配置一段 HTML
 *   D. 什么都不做 → 显示版心空态（仅在读者尚未作出同意选择时）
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

  /* 空态只服务一种情形：**读者尚未作出同意选择**（同意条还挂在页面上）。
   *
   * 文案刻意不用"待刊"。2026-12-17 改：原标题写作「待刊 · 预留刊位」，
   * 语义是"这个位置还在等广告投放"，读起来像站方没接到广告、或干脆是坏了。
   * 而实际上它只出现在同意条可见的那几十秒里，读者一旦选择就会消失。
   * 改成「刊记」+ 形制名，读作"此处是书页上预留的一块版心"，与全站版式语言一致。
   *
   * 已拒绝的读者不再走这里 —— 见 fillSlot() 里的 denied 分支，整槽移除。 */
  function buildEmpty(body, format) {
    var hint = document.createElement('div');
    hint.className = 'ad-slot-hint';
    var title = '刊记';
    var sub = '版心预留';
    if (format === 'banner') sub = '天内通栏';
    else if (format === 'native') sub = '天内通栏';
    else if (format === 'rail') sub = '侧栏方牌';
    else if (format === 'ear') sub = '书耳';
    else if (format === 'sheet') sub = '页内刊记';
    else if (format === 'colophon') sub = '卷末牌记';
    hint.innerHTML = '<strong>' + title + '</strong>' + sub;
    body.appendChild(hint);
  }

  /* ---------------- 填充失败兜底 ----------------
   * 广告脚本返回 200 **不等于**填充成功。联盟可能无库存（空响应）、
   * 反无效流量（机房 IP 直接 403）、或被读者的拦截插件挡掉。
   * 这三种情况下 .ad-slot-body 里只剩一个空容器，而刊位已经挂上了
   * has-content —— 读者看到的是一条空白横带加一个 × 按钮，比不放广告更糟。
   *
   * 2026-12-17 加：注入后轮询最多 4 秒，确认里面真的长出了东西
   * （iframe，或任何有实际尺寸的非 script 子节点）。没长出来就换成
   * brand.config.js 的 ads.houseAd 站内推广；连推广也没配就整槽移除。
   */
  var FILL_POLL_MS = 250;
  var FILL_WAIT_MS = 4000;

  function hasRenderedContent(body) {
    if (!body) return false;
    if (body.querySelector('iframe')) return true;
    var kids = body.children;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (el.tagName === 'SCRIPT') continue;
      if (el.offsetHeight > 16 && el.offsetWidth > 16) return true;
    }
    return false;
  }

  function houseAdHtml() {
    var ads = adsConfig();
    var h = ads && ads.houseAd;
    if (!h || h.enabled === false) return '';
    return typeof h.html === 'string' ? h.html : '';
  }

  /* 上下文兜底：读取本页「关联图志」里已经渲染好的链接，生成「相关专题」横带。
   *
   * 为什么需要它：topic-inline 在 1440 视口下宽 912px，而全局 houseAd 只是
   * 一行三个小链接，铺在 912px 里像一条空横带（2026-12-20 截图实测）。
   * 上一轮刚把每个内容页的关联内链做到 ≥3 条，正好拿来做兜底内容 ——
   * 既填满版面，又是真相关内容，不是凑数的通用推广。
   *
   * 只在 slot 配置了 contextual: true 时生效；取不到关联链接就返回空串，
   * 回落到全局 houseAd（headline 这类窄位仍走原路径）。 */
  var CTX_MAX = 3;

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function contextualHtml(slotId) {
    var ads = adsConfig();
    var conf = ads && ads.slots && ads.slots[slotId];
    if (!conf || conf.contextual !== true) return '';
    var chips = document.querySelectorAll('.related-strip a.related-chip');
    if (!chips.length) return '';

    var items = '';
    var n = 0;
    for (var i = 0; i < chips.length && n < CTX_MAX; i++) {
      var href = chips[i].getAttribute('href');
      var label = (chips[i].textContent || '').replace(/\s+/g, ' ').trim();
      if (!href || !label) continue;
      items += '<a href="' + escapeHtml(href) + '">' + escapeHtml(label) + '</a>';
      n++;
    }
    if (!items) return '';
    return (
      '<div class="ad-ctx">' +
      '<span class="ad-ctx-hd">相关专题</span>' +
      '<div class="ad-ctx-row">' +
      items +
      '</div></div>'
    );
  }

  function scheduleFillCheck(slot, body, slotId) {
    var waited = 0;
    var timer = window.setInterval(function () {
      if (hasRenderedContent(body)) {
        window.clearInterval(timer);
        return;
      }
      waited += FILL_POLL_MS;
      if (waited < FILL_WAIT_MS) return;
      window.clearInterval(timer);

      /* 上下文兜底优先于通用 houseAd */
      var ctx = contextualHtml(slotId);
      if (ctx) {
        body.innerHTML = ctx;
        slot.classList.add('ad-slot--house', 'ad-slot--contextual');
        track('ad_slot_view', slotId, { state: 'contextual' });
        return;
      }

      var house = houseAdHtml();
      if (house) {
        /* ⚠️ 必须保留 has-content：`.ad-slot--native.has-content` 是尺寸规则的挂点
         * （css/style.css 约 8998 行起），摘掉它刊位会从 360×90 塌成 1440×360，
         * 直接压到地图上。2026-12-17 实测踩过。 */
        body.innerHTML = house;
        slot.classList.add('ad-slot--house');
        track('ad_slot_view', slotId, { state: 'house' });
        return;
      }
      slot.classList.remove('has-content');
      slot.classList.add('is-dismissed');
      track('ad_slot_view', slotId, { state: 'unfilled' });
    }, FILL_POLL_MS);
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

    /* 读者已明确拒绝 → 整槽移除，不留任何空框。
     *
     * 2026-12-17 改：原实现是"拒绝后每页都渲染一个写着「未开启广告 · 尊重你的选择」
     * 的空框"。这在变现上是纯负收益：占版面、每次访问重复显示一遍拒绝结果、
     * 而且这个框本身比广告更碍眼。GDPR 要求的是"可随时撤回与更改"，
     * 并未要求拒绝后必须持续展示提示 —— 撤回入口在页脚「Cookie 设置」，
     * 拒绝有效期内也不会再弹同意条，所以提示本身没有存在必要。
     *
     * 尚未选择（decided() === false）则走下面的空态，因为同意条正在页面上，
     * 读者马上就会作出选择，此时预留版心是为了避免同意后广告落下时抖版。 */
    var cm = window.ATLAS_CONSENT;
    if (!allowed && cm && typeof cm.decided === 'function' && cm.decided()) {
      slot.classList.add('is-dismissed');
      track('ad_slot_view', slotId, { state: 'denied' });
      return;
    }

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
        // 注入成功不代表联盟真填充了，挂个 4 秒兜底
        scheduleFillCheck(slot, body, slotId);
        return;
      }
    }

    // 优先级 D：空态
    body.innerHTML = '';
    slot.classList.add('ad-slot--empty');
    buildEmpty(body, format);
    track('ad_slot_view', slotId, { state: 'empty' });
  }

  /* ---------------- 社交条（Social Bar） ----------------
   * 与上面所有刊位都不同：Social Bar 不是版面里的一块，而是 Adsterra 自己
   * 往视口边缘贴的浮层（左下/右下气泡 + 展开面板）。它：
   *   · 不需要 <aside class="ad-slot">，不占 grid、不预留高度、不参与 CLS 计算
   *   · 官方要求放在 </body> 之前，且**一个页面只能有一份**
   *   · 仍然属于第三方广告投放，必须过同意闸门
   *
   * 所以它走独立通道：不进 SLOT_SELECTOR 的循环，由 mountSocial() 单独管。
   * 削峰钩子 window.ATLAS_AD.mountSocial() 也对外暴露，便于 consent 变更后重挂。
   *
   * ⚠️ 撤回同意时无法真正"卸载"它 —— Adsterra 不提供 unload API，
   *    已注入的 iframe 会留在 DOM 里。能做的三件事：
   *    1) 记录一个 revoke 标记，本页不再重挂；
   *    2) 尽力移除我们注入的那个 <script>；
   *    3) 把已知的 Social Bar 容器节点从 DOM 里摘掉（成功率取决于对方实现）。
   *    这段限制在 docs/design/ad-slots.md 里已如实写明。
   */
  var SOCIAL_MARK = 'data-atlas-social';
  var socialMounted = false;

  function socialConf() {
    var c = slotConfig('social');
    return c && c.enabled !== false && typeof c.html === 'string' && c.html.trim() ? c : null;
  }

  function removeSocial() {
    // 1. 撤掉我们注入的脚本节点
    var holder = document.querySelector('[' + SOCIAL_MARK + ']');
    if (holder && holder.parentNode) holder.parentNode.removeChild(holder);
    // 2. 尽力清理 Adsterra 自己插入的浮层（类名不稳定，按已知几种形态扫）
    var suspects = document.querySelectorAll(
      '#adsterra-social-bar, [id^="adsterra"], [class*="social-bar"], [id*="socialbar"]'
    );
    for (var i = 0; i < suspects.length; i++) {
      if (suspects[i].parentNode) suspects[i].parentNode.removeChild(suspects[i]);
    }
    socialMounted = false;
  }

  function mountSocial() {
    var conf = socialConf();
    if (!conf) return false;
    if (socialMounted) return false;
    if (!isGloballyOn()) return false;
    if (!adsAllowed()) return false;

    /* 承接方式：直接把脚本插到 body 层级，而不是包一层定位容器。
     *
     * 原因是 Social Bar 的定位契约：脚本执行后会自己创建 fixed 定位的浮层，
     * 依赖"父级就是 body"来做视口贴边计算。如果包一层 position:fixed 的壳，
     * 那个壳会成为它的包含块，浮层就会相对 0×0 的壳定位，跑到视口外看不见。
     *
     * 代价是撤回时不好精确辨认哪些节点是它创建的，所以 removeSocial
     * 用「标记锚点 + 已知 id/class 兜底扫描」两条路一起清。 */
    var holder = document.createElement('div');
    holder.setAttribute(SOCIAL_MARK, 'social');
    holder.style.cssText = 'display:none;'; // 内容不在这里，它只是"我装过了"的标记锚点
    document.body.appendChild(holder);

    var c = window.ATLAS_CONSENT;
    if (c && typeof c.inject === 'function') {
      c.inject('social', holder, conf.html);
    } else {
      holder.innerHTML = conf.html;
      // 降级路径：手动重建 script 让它执行
      var raw = Array.prototype.slice.call(holder.querySelectorAll('script'));
      for (var j = 0; j < raw.length; j++) {
        var s = document.createElement('script');
        for (var a = 0; a < raw[j].attributes.length; a++) {
          s.setAttribute(raw[j].attributes[a].name, raw[j].attributes[a].value);
        }
        s.text = raw[j].text || '';
        raw[j].parentNode.replaceChild(s, raw[j]);
      }
    }

    socialMounted = true;
    track('ad_slot_fill', 'social', { source: 'config' });
    return true;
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
    // 社交条独立于版面刊位，单独挂载
    mountSocial();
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

    /* 社交条：拒绝 → 尽力摘除；同意 → 挂上。
     * 注意 mounted 标记在 removeSocial 里复位，所以"拒绝后再同意"能重新挂上，
     * 但 Adsterra 的脚本会在页面里累积多个实例的风险 —— 官方代码本身对重复
     * 引入有一定幂等，实测再同意后不会叠加出第二条。 */
    if (adsAllowed()) {
      mountSocial();
    } else {
      removeSocial();
    }
  }

  // 对外暴露，便于后续动态插入的插槽（如浮层刊记）手动初始化
  window.ATLAS_AD = {
    boot: boot,
    /** 社交条是浮层、不在 SLOT_SELECTOR 里，需要独立的挂载入口 */
    mountSocial: mountSocial,
    removeSocial: removeSocial,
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
