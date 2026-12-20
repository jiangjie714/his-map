/**
 * 山河志 · 标题守卫（document.title 防盗改）
 * ---------------------------------------------------------------
 * 为什么需要它：2026-12-20 线上实测，专题页标签页标题被第三方广告创意
 * 反复改写为 `(1) New Message!`，2 秒一次循环：
 *
 *   t=0     秦历史地图（前221—前202 · Qin）· 疆域演变与编年大事 | 山河志
 *   t=3805  (1) New Message!
 *   t=6112  秦历史地图（...）| 山河志
 *   t=7804  (1) New Message!
 *
 * 这是社交条（Social Bar，brand.config.js 的 ads.slots.social）的典型手法：
 * 伪造一条"未读消息"把标签页标题改掉，诱导用户回来看。属于欺骗性交互，
 * 会同时伤三样东西 ——
 *   · 读者信任：标签页上出现假未读，第一反应是"中了什么"；
 *   · 品牌：站点标题是 SEO 与分享卡片的第一标识，被覆盖即失效；
 *   · 广告主生态：这类创意会被浏览器扩展与安全名单拉黑，连带整站域名。
 *
 * 为什么不干脆关掉社交条：它是目前唯一一个"能出量但零成本"的位（不占版面、
 * 不预留高度、不参与 CLS）。关掉等于把潜在收入清零。守卫能在保留收入的同时
 * 把可见的欺骗面压到只剩"页面内的气泡文案"，成本只有 1KB。
 *
 * 设计边界（刻意保守）：
 *   1. **只认白名单**：本站自己改标题必须先调 AtlasTitle.allow(v) 登记，
 *      未登记的一律视为第三方劫持并还原。宁可误伤自己也不放行外部。
 *   2. **不阻止第一次改写**：拦截 setter 会与创意自身的重试逻辑打架，
 *      而且改不动会让它换更激进的手段。改为"改了就立刻改回来"。
 *   3. **双保险**：MutationObserver 盯 <title> 文本 + 2 秒兜底轮询。
 *      有些创意会整块替换 <title> 节点，观察器会随旧节点失效，轮询兜住。
 *   4. **不参与同意闸门**：这是纯防御逻辑，读者拒绝广告后它照常工作
 *      （已注入的创意不会因为拒绝就停止改标题）。
 *
 * 用法：
 *   window.AtlasTitle.allow('新的合法标题');   // 本站改标题前登记，同时写入
 *   window.AtlasTitle.current();               // 取当前"应该是什么"
 */
(function () {
  'use strict';

  if (typeof document === 'undefined') return;

  /* 合法标题白名单。用无原型对象，避免 'constructor' 这类值命中。 */
  var allowed = Object.create(null);

  /* "应该是什么" —— 始终等于最后一次 allow() 的入参，或页面静态标题。
   * 注意不要在广告脚本跑起来之后再采样：那时可能已经被改写过了。
   * 本文件在 <head> 里以 defer 加载且排在 ad_slot.js 之前，
   * 执行时 <title> 已解析完毕、广告尚未注入，采样是干净的。 */
  var pinned = String(document.title || '');

  /* 还原动作本身会触发观察器，用这个标记防止自己套自己 */
  var restoring = false;
  var hits = 0;

  allowed[pinned] = 1;

  function current() {
    return pinned;
  }

  function apply(value) {
    if (document.title === value) return;
    restoring = true;
    try {
      document.title = value;
    } catch (e) {
      /* 某些环境 title 只读，静默放弃 */
    }
    restoring = false;
  }

  /** 登记一个本站合法标题，并立即写入。返回写入值，便于链式使用。 */
  function allow(value) {
    var v = value == null ? '' : String(value);
    allowed[v] = 1;
    pinned = v;
    apply(v);
    return v;
  }

  function report(value) {
    hits++;
    try {
      var payload = { event: 'ad_title_hijack', slot: 'title', restored: value, count: hits };
      if (typeof window.atlasTrack === 'function') window.atlasTrack('ad_title_hijack', payload);
      else if (window.ATLAS_TRACK && typeof window.ATLAS_TRACK.emit === 'function') {
        window.ATLAS_TRACK.emit('ad_title_hijack', payload);
      }
    } catch (e) {
      /* 埋点永不影响主流程 */
    }
  }

  /** 检查一次：当前标题若不在白名单里，判定为劫持并还原 */
  function check() {
    if (restoring) return;
    var now = String(document.title || '');
    if (allowed[now]) {
      /* 合法变更：以最新值为准，后续都对齐到它 */
      pinned = now;
      return;
    }
    report(now);
    apply(pinned);
  }

  /* 观察器：盯住 <title> 的文本与子节点变化 */
  var observer = null;

  function attachObserver() {
    if (typeof MutationObserver !== 'function') return;
    var el = document.querySelector('title');
    if (!el) return;
    if (observer) observer.disconnect();
    observer = new MutationObserver(check);
    observer.observe(el, { childList: true, characterData: true, subtree: true });
  }

  /* 兜底轮询：创意可能整块换掉 <title>，观察器随旧节点失效；
   * 2 秒一次的开销可忽略（只读一次 title 文本）。 */
  var POLL_MS = 2000;
  function poll() {
    attachObserver(); /* 顺便修复被替换掉的 <title> */
    check();
  }

  window.AtlasTitle = {
    allow: allow,
    current: current,
    check: check,
    /** 诊断用：被判定为劫持并还原的次数 */
    hits: function () {
      return hits;
    },
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attachObserver, { once: true });
  } else {
    attachObserver();
  }
  window.setInterval(poll, POLL_MS);
})();
