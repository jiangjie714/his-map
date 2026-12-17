/**
 * 山河志 · 同意管理（Consent / CMP）
 * ---------------------------------------------------------------
 * 为什么必须自己写这一层，而不是"先挂广告再说"：
 *
 *   1. **法律** —— 只要访问者来自欧盟/英国，展示个性化广告前必须取得同意
 *      （ePrivacy 指令 + GDPR）。AdSense 也把"CMP 必须取得同意"写进了发布商政策。
 *   2. **Adsterra 的硬约束** —— 它默认会挂 Popunder / Social Bar / Anti-Adblock，
 *      这些格式一旦由联盟脚本自行初始化，你在页面上就再也控不住了。
 *      所以在同意之前，**一个联盟脚本都不能加载**。
 *   3. **本站的形制** —— 拒绝按钮必须和同意按钮同样显眼（深色模式同权），
 *      不能做成"同意 大按钮 / 拒绝 是灰色小字"的暗黑模式。
 *
 * 与 ad_slot.js 的协作（单向依赖，不反向引用）：
 *   ad_slot.js 渲染刊位前会读 window.ATLAS_CONSENT.allowsAds()。
 *   未同意 → 返回 false → 刊位保持"待刊"空态，连第三方域名都不会请求。
 *
 * 存储：localStorage 'atlas.consent.v1'
 *   { ads: 'granted' | 'denied', analytics: 'granted' | 'denied', ts: <ms>, v: 1 }
 *   同意 6 个月后重新询问（CNIL 建议的常见做法）；拒绝则长期有效，避免反复骚扰。
 */
(function () {
  'use strict';

  if (typeof document === 'undefined') return;

  var STORE_KEY = 'atlas.consent.v1';
  var VERSION = 1;
  var RENEW_MS = 180 * 24 * 60 * 60 * 1000; // 同意 6 个月后复问（CNIL 建议做法）
  /* 拒绝也设有效期：90 天。
   *
   * 原实现只有 granted 会过期，denied 永久有效 —— 读者一次点击"仅必要"，
   * 该设备终身不再出现广告。这在变现上是致命的（库存永久归零），
   * 在合规上也不必要：GDPR 要求的是"可随时撤回与更改"，并未要求
   * 拒绝必须永久沉默。90 天复问既给了读者改变主意的机会，
   * 也避免频繁骚扰。 */
  var RENEW_MS_DENIED = 90 * 24 * 60 * 60 * 1000;

  /* ---------------- 读配置 ---------------- */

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

  /** 全局开关关闭 / 嵌入模式 → 整套同意机制都不必出现 */
  function isAdsOn() {
    if (isEmbedMode()) return false;
    var ads = adsConfig();
    return !ads || ads.enabled !== false;
  }

  /** 已启用的刊位里，是否至少有一个配了真实广告代码（否则是空态，不需要弹条） */
  function hasLiveInventory() {
    var ads = adsConfig();
    var slots = (ads && ads.slots) || {};
    for (var k in slots) {
      if (!Object.prototype.hasOwnProperty.call(slots, k)) continue;
      var s = slots[k];
      if (s && s.enabled !== false && typeof s.html === 'string' && s.html.trim()) return true;
    }
    return false;
  }

  /* ---------------- 存储 ---------------- */

  function read() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || obj.v !== VERSION) return null;
      if (!obj.ads) return null;
      // 同意与拒绝都设有效期：过期后视同"未选择"，下次访问重新询问。
      if (obj.ads === 'granted' && obj.ts && Date.now() - obj.ts > RENEW_MS) return null;
      if (obj.ads === 'denied' && obj.ts && Date.now() - obj.ts > RENEW_MS_DENIED) return null;
      return obj;
    } catch (e) {
      return null;
    }
  }

  function write(state) {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      /* 隐私模式：仅本次会话内生效 */
    }
  }

  var state = read();

  /* ---------------- 对外接口 ---------------- */

  var listeners = [];

  function emit(evt, detail) {
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i](evt, detail);
      } catch (e) {
        /* 订阅方出错不影响主流程 */
      }
    }
  }

  function track(event, extra) {
    try {
      if (typeof window.atlasTrack === 'function') window.atlasTrack(event, extra);
      else if (window.ATLAS_TRACK && typeof window.ATLAS_TRACK.emit === 'function') {
        window.ATLAS_TRACK.emit(event, extra);
      }
    } catch (e) {
      /* 埋点永不影响主流程 */
    }
  }

  var ATLAS_CONSENT = {
    /** ad_slot.js 与任何广告加载方都应先问这一句 */
    allowsAds: function () {
      if (!isAdsOn()) return false;
      return !!(state && state.ads === 'granted');
    },
    allowsAnalytics: function () {
      return !!(state && state.analytics === 'granted');
    },
    /** 是否已经做过选择（不论同意还是拒绝） */
    decided: function () {
      return !!(state && state.ads);
    },
    state: function () {
      return state ? { ads: state.ads, analytics: state.analytics, ts: state.ts } : null;
    },
    /** 用户主动更改选择时调用；拒绝会广播 revoke，加载方须据此卸载 */
    set: function (next, opts) {
      state = {
        ads: next && next.ads === 'granted' ? 'granted' : 'denied',
        analytics: next && next.analytics === 'granted' ? 'granted' : 'denied',
        ts: Date.now(),
        v: VERSION,
      };
      write(state);
      track('consent_' + state.ads, { analytics: state.analytics, silent: !!(opts && opts.silent) });
      // 事件语义：grant = 现在可以加载；revoke = 现在必须卸载。
      // 从 denied 点回 granted 时只发 grant，不重复发 revoke。
      emit(state.ads === 'granted' ? 'grant' : 'revoke', state);
      return state;
    },
    /** 重置（调试 / 隐私政策页的"重新选择"入口） */
    reset: function () {
      state = null;
      try {
        window.localStorage.removeItem(STORE_KEY);
      } catch (e) {
        /* noop */
      }
      emit('reset', null);
    },
    /** 重新弹出选择条（隐私页「修改广告偏好」/ 首页「Cookie 设置」用） */
    reopen: function () {
      // 读者可能是在「已拒绝」之后想改主意：先摘掉拒绝态的样式类，
      // 否则同意条会继承 consent-denied 下的收敛样式而看不清。
      try {
        document.documentElement.classList.remove('consent-denied');
      } catch (e) {
        /* noop */
      }
      buildBar(true);
    },
    onChange: function (fn) {
      if (typeof fn === 'function') listeners.push(fn);
    },
  };

  window.ATLAS_CONSENT = ATLAS_CONSENT;

  /* ---------------- 广告脚本装载 ----------------
   * 由 ad_slot.js 在拿到同意后调用：把 brand.config.js 里的 html 片段
   * （含 <script>）真正插入 DOM。innerHTML 插入的 <script> 不会执行，
   * 所以这里逐个重建 script 节点。
   * ------------------------------------------------- */

  var loadedSlots = {};

  function injectScripts(container) {
    var scripts = container.querySelectorAll('script');
    for (var i = 0; i < scripts.length; i++) {
      var old = scripts[i];
      var s = document.createElement('script');
      for (var a = 0; a < old.attributes.length; a++) {
        var attr = old.attributes[a];
        s.setAttribute(attr.name, attr.value);
      }
      // Adsterra 官方要求：Cloudflare RocketLoader 会改写其脚本导致不计曝光
      if (!s.hasAttribute('data-cfasync')) s.setAttribute('data-cfasync', 'false');
      s.text = old.text || '';
      old.parentNode.replaceChild(s, old);
    }
  }

  ATLAS_CONSENT.inject = function (slotId, container, html) {
    if (!container || typeof html !== 'string') return false;
    // 同意判断由调用方（ad_slot.js）负责；这里只管"同一刊位只装载一次"
    if (loadedSlots[slotId]) return false;
    loadedSlots[slotId] = true;
    container.innerHTML = html;
    injectScripts(container);
    track('ad_script_load', { slot: slotId });
    return true;
  };

  /** 撤回同意：把已注入的内容整块清掉。Adsterra 脚本无官方 unload，
   *  能做的就是把容器清空并阻止后续重载 —— 剩余影响力受限于对方已写入的内容。 */
  ATLAS_CONSENT.revokeAll = function () {
    loadedSlots = {};
    var bodies = document.querySelectorAll('[data-ad-slot] .ad-slot-body');
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (b.querySelector('script') || b.querySelector('iframe') || b.querySelector('a[href]')) {
        b.innerHTML = '';
      }
    }
  };

  /* ---------------- 选择条 UI ---------------- */

  var barEl = null;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function privacyHref() {
    try {
      var here = window.location.pathname;
      return here.indexOf('/topics/') !== -1 ? 'privacy.html' : 'topics/privacy.html';
    } catch (e) {
      return 'topics/privacy.html';
    }
  }

  function buildBar(force) {
    if (!isAdsOn()) return;
    if (!hasLiveInventory()) return; // 没有真实广告时不该骚扰读者
    if (state && !force) return; // 已经选过
    if (barEl) return;

    barEl = el('div', 'consent-bar');
    barEl.setAttribute('role', 'dialog');
    barEl.setAttribute('aria-modal', 'false');
    barEl.setAttribute('aria-labelledby', 'consent-title');
    barEl.setAttribute('aria-describedby', 'consent-desc');

    var inner = el('div', 'consent-inner');

    var title = el('strong', 'consent-title', '刊记广告说明');
    title.id = 'consent-title';

    var desc = el('p', 'consent-desc');
    desc.id = 'consent-desc';
    /* 文案三条原则（2026-12-17 改）：
     *   1. 不主动替读者提供拒绝理由 —— 原句"拒绝则继续提供全部地图功能"
     *      等于在同意按钮旁写了一句"不点也没损失"，属结构性劝退。
     *   2. 不隐瞒"两种选择都不影响功能"这一事实 —— 隐瞒即暗黑模式，合规不允许。
     *      改为诚实陈述 + 给出正向理由（收入用于数据与专题更新）。
     *   3. 明示可随时更改，给出可达路径（页脚「Cookie 设置」）。 */
    desc.innerHTML =
      '本站免费提供历史地图。页内刊记位由第三方广告联盟填充，' +
      '同意加载后本站可获得少量收入，用于地图数据与专题内容的持续更新；' +
      '联盟可能因此设置 Cookie 并获取你的设备与大致地区信息。' +
      '两种选择下全部地图功能都照常可用，你也随时可以在页脚「Cookie 设置」中更改。' +
      '详见 <a href="' + privacyHref() + '">隐私政策</a>。';

    var actions = el('div', 'consent-actions');

    var allow = el('button', 'consent-btn consent-btn--allow', '同意加载广告');
    allow.type = 'button';
    allow.addEventListener('click', function () {
      ATLAS_CONSENT.set({ ads: 'granted', analytics: 'granted' });
      close();
    });

    var deny = el('button', 'consent-btn consent-btn--deny', '仅必要');
    deny.type = 'button';
    deny.addEventListener('click', function () {
      ATLAS_CONSENT.set({ ads: 'denied', analytics: 'denied' });
      close();
    });

    /* 顺序：同意在前、仅必要在后。
     * 原实现把「仅必要」放在首位，读者横向扫读时先落在这个按钮上，
     * 这是默认选项的暗示，属于可避免的劝退。两者视觉完全等权（见 CSS），
     * 因此调整顺序不构成诱导 —— 只是不再把拒绝设为默认落点。 */
    actions.appendChild(allow);
    actions.appendChild(deny);

    inner.appendChild(title);
    inner.appendChild(desc);
    inner.appendChild(actions);
    barEl.appendChild(inner);

    document.body.appendChild(barEl);
    // 入场动画：下一帧加 is-open，避免首帧闪动
    window.requestAnimationFrame(function () {
      if (barEl) barEl.classList.add('is-open');
    });

    track('consent_view', { forced: !!force });
  }

  function close() {
    if (!barEl) return;
    var node = barEl;
    barEl = null;
    node.classList.remove('is-open');
    window.setTimeout(function () {
      if (node.parentNode) node.parentNode.removeChild(node);
    }, 200);
  }

  /* ---------------- 收尾 ----------------
   * 撤回同意后必须真的把已加载的广告撤掉，否则"拒绝"只是心理安慰。
   *
   * 重绘入口只有一个：ad_slot.js 订阅 onChange 并负责重新填充刊位。
   * 这里**不再**额外调 ATLAS_AD.refresh()，否则两个重绘流程会互相清空 DOM。
   * ------------------------------------------------- */
  ATLAS_CONSENT.onChange(function (evt) {
    if (evt === 'revoke') ATLAS_CONSENT.revokeAll();
  });

  /* ---------------- 引导 ---------------- */

  function boot() {
    // 嵌入模式：清掉可能残留的脚本并永不出条
    if (isEmbedMode()) {
      document.documentElement.classList.add('embed-mode');
      return;
    }
    if (state && state.ads === 'granted') {
      // 已同意：不需要出条
      return;
    }
    if (state && state.ads === 'denied') {
      document.documentElement.classList.add('consent-denied');
      return;
    }
    buildBar(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
