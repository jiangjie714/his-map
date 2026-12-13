/**
 * 山河志 · 手机端强制横屏
 * -----------------------------------------------------------------------------
 * 手机竖屏时把整页顺时针旋转 90°，让内容以横向铺满屏幕 —— 用户不必转动手机。
 *
 * 顺时针（+90°）是"手机横屏"的通行方向：用户逆时针转动手机、右手侧朝上，
 * 正好看到内容顶部（天头在屏幕右缘转上来成为视觉顶部）。早先的逆时针版本
 * 要求用户顺时针转手机，与多数人的握持习惯相反。
 *
 * 三个必须同时成立的条件：
 *   1. 布局真的按横屏算。只加 transform 是不够的：内部所有 100vw / 100dvh、
 *      media query 仍按竖屏视口求值，地图会变成一条细缝。所以旋转时把
 *      #atlas-shell 显式设成 `100dvh 宽 × 100dvw 高`，再整体旋转，
 *      旋转后的外框正好铺满竖屏。
 *   2. 指针坐标要换算回去。旋转后 clientX/clientY 仍是屏幕坐标系，
 *      而事件的 target 落在已旋转的子树里。本模块把 client 点用逆矩阵
 *      映射回旋转前的局部坐标，供 app.js 的命中测试与拖拽使用。
 *   3. 只旋转一次。小程序 web-view / iframe 里我们旋转，宿主页面可能也旋转
 *      （平台自己的"强制横屏"），会叠成 180°。用位置探针检测：若本页外框的
 *      客户坐标与屏幕尺寸反向，说明外层已替我们转好，此时不再旋转。
 *
 * 只在手机（pointer: coarse 且短边 <= 640）竖屏时启用；桌面、平板、
 * 横屏、iframe 嵌入模式（?embed=1）一律不动。
 */
(function () {
  'use strict';

  const ROTATE_CLASS = 'is-forced-landscape';
  const DEG = 90; // 顺时针：屏幕顶部转到屏幕右缘，用户逆时针转手机（右手侧朝上）
  // 指针坐标的处理分三种情况，别混：
  //   · getBoundingClientRect() 返回的是**屏幕**轴对齐包围盒，必须整体反解回
  //     内容坐标（含 left/top，见 swapRectForRotation）。
  //   · offsetX / offsetY 浏览器已按旋转算好局部值，直接用，不要换算。
  //   · clientX / clientY 及其差值 —— 恒为屏幕坐标系，必须过
  //     screenDeltaToContent() 才能得到内容轴上的位移。

  let rotation = 0; // 0 = 未旋转；180 = 由宿主持有，本页放弃
  let active = false;

  const doc = document;
  const root = doc.documentElement;

  function shell() {
    return doc.getElementById('atlas-shell');
  }

  /** 手机？短边 <= 640 且无精确指针。 */
  function isPhone() {
    if (typeof window.matchMedia !== 'function') return false;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    if (!coarse) return false;
    const shortSide = Math.min(window.innerWidth, window.innerHeight);
    return shortSide > 0 && shortSide <= 640;
  }

  function isLandscape() {
    // screen.orientation 在部分 Android web-view 里是 null，回退到宽高比较。
    const so = window.screen && window.screen.orientation;
    if (so && typeof so.angle === 'number') return so.angle === 90 || so.angle === 270;
    return window.innerWidth > window.innerHeight;
  }

  function isEmbed() {
    return /[?&]embed=1/.test(window.location.search) || root.classList.contains('is-embed');
  }

  /** 上层是否已经替我们旋转（小程序 web-view 的"强制横屏"）。 */
  function hostAlreadyRotated() {
    const el = shell();
    if (!el) return false;
    const r = el.getBoundingClientRect();
    // 本页外框的客户坐标应当与物理屏幕同向。屏幕竖着（宽 < 高）而外框横着
    // （宽 > 高），说明宿主已经把整个渲染方向转了 90°。
    const screenPortrait = window.screen.width < window.screen.height;
    const boxLandscape = r.width > r.height;
    return screenPortrait && boxLandscape;
  }

  function edgePx() {
    return Math.round(Math.min(window.screen.width || 0, window.screen.height || 0) / 2);
  }

  function apply() {
    const el = shell();
    if (!el) return;

    // 旋转后的外框尺寸 = 按横屏布局的内容尺寸：
    //   内容宽 = 屏幕短边（竖屏下的 innerHeight），内容高 = 屏幕长边（innerWidth）。
    // 必须用 px 而非 100dvh/100dvw：dvh 在旋转前的书写方向下求值，
    // 与旋转后网格重新按横屏分行高的结果对不上，地图会被压成一条。
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    const w = `${vh}px`; // 内容宽
    const h = `${vw}px`; // 内容高

    el.classList.add(ROTATE_CLASS);
    // rotate(90deg) 以左上角为原点：内容里 (x, y) 映射到屏幕 (-y, x)，
    // 于是整块内容落到屏幕左侧（x 为负）。向右平移「屏幕宽度」把它压回视口。
    // 位移必须用 px：rotate 之后 translate 的百分比按内容自身宽高算，会算错。
    const dx = vw;
    const dy = 0;
    el.style.position = 'fixed';
    el.style.top = '0';
    el.style.left = '0';
    el.style.width = w;
    el.style.height = h;
    el.style.maxWidth = 'none';
    el.style.maxHeight = 'none';
    el.style.transformOrigin = '0 0';
    el.style.transform = `translate(${dx}px, ${dy}px) rotate(${DEG}deg)`;
    el.style.zIndex = '1';

    // 供挂在 body 上的浮层（如同意弹窗）复用同一套几何：
    // 内容宽 = 竖屏 innerHeight，内容高 = 竖屏 innerWidth，右移量 = 屏幕宽度。
    root.style.setProperty('--forced-ls-content-w', `${vh}px`);
    root.style.setProperty('--forced-ls-content-h', `${vw}px`);
    root.style.setProperty('--forced-ls-shift-x', `${vw}px`);

    root.classList.add(ROTATE_CLASS);
    showHint();

    // 旋转后横向的长内容（顶部工具栏、时间轴）需要多一点可滚动余量时，
    // 由 CSS 负责；这里只保证视觉视口不被浏览器默认的滚动挤压。
    if (doc.body) doc.body.style.overflow = 'hidden';

    rotation = 90;
    active = true;
    notify();
  }

  function revert() {
    const el = shell();
    if (el) {
      el.classList.remove(ROTATE_CLASS);
      el.style.position = '';
      el.style.top = '';
      el.style.left = '';
      el.style.width = '';
      el.style.height = '';
      el.style.maxWidth = '';
      el.style.maxHeight = '';
      el.style.transformOrigin = '';
      el.style.transform = '';
      el.style.zIndex = '';
    }
    if (doc.body) doc.body.style.overflow = '';
    root.classList.remove(ROTATE_CLASS);
    root.style.removeProperty('--forced-ls-content-w');
    root.style.removeProperty('--forced-ls-content-h');
    root.style.removeProperty('--forced-ls-shift-x');
    rotation = 0;
    active = false;
    notify();
  }

  function notify() {
    try {
      window.dispatchEvent(
        new CustomEvent('atlas:orientation', { detail: { rotated: active, angle: rotation } })
      );
    } catch (_) {
      /* 老浏览器没有 CustomEvent 构造器，忽略即可 */
    }
  }

  let hintShown = false;
  function hintText() {
    const s = String((window.location && window.location.search) || '');
    if (/[?&]lang=en(?:&|$)/i.test(s)) return 'Auto landscape · Turn your phone sideways';
    if (/[?&]lang=zh-tw(?:&|$)/i.test(s)) return '已自動橫屏 · 請橫握手機查看';
    return '已自动横屏 · 请横握手机查看';
  }

  /** 首次旋转时给一个短提示，避免用户以为页面转坏了。挂在已旋转的子树里随内容转正。 */
  function showHint() {
    if (hintShown || !doc.body) return;
    hintShown = true;
    const host = shell() || doc.body;
    const tip = doc.createElement('div');
    tip.id = 'forced-landscape-hint';
    tip.setAttribute('role', 'status');
    tip.textContent = hintText();
    host.appendChild(tip);
    requestAnimationFrame(() => tip.classList.add('is-visible'));
    setTimeout(() => tip.classList.remove('is-visible'), 2400);
    setTimeout(() => {
      if (tip.parentNode) tip.parentNode.removeChild(tip);
    }, 3200);
  }

  function evaluate() {
    if (isEmbed()) {
      if (active) revert();
      return;
    }
    const shouldRotate = isPhone() && !isLandscape();
    if (shouldRotate) {
      if (hostAlreadyRotated()) {
        // 宿主已转好：保持未旋转，避免 180° 叠加。
        if (active) revert();
        return;
      }
      // 已旋转时要按新视口重算 px（地址栏收缩、软键盘出现都会改变 innerWidth/Height）。
      if (!active) apply();
      else resize();
    } else if (active) {
      revert();
    }
  }

  /** 视口变化后只更新尺寸与位移，不重建状态。 */
  function resize() {
    const el = shell();
    if (!el || !active) return;
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    if (!vw || !vh) return;
    el.style.width = `${vh}px`;
    el.style.height = `${vw}px`;
    el.style.transform = `translate(${vw}px, 0px) rotate(${DEG}deg)`;
    root.style.setProperty('--forced-ls-content-w', `${vh}px`);
    root.style.setProperty('--forced-ls-content-h', `${vw}px`);
    root.style.setProperty('--forced-ls-shift-x', `${vw}px`);
  }

  let rafId = null;
  function schedule() {
    if (rafId !== null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      evaluate();
    });
  }

  /**
   * 把 getBoundingClientRect() 拿到的屏幕包围盒换算成**内容坐标系**的矩形。
   *
   * 变换是 `translate(W, 0) rotate(90deg)`（W = innerWidth，原点 0 0）：
   *   rotate(90) 把内容点 (u, v) 送到 (-v, u)，再过 translate 得
   *   屏幕点 Sx = W - v，Sy = u。
   * 反解即 u = Sy、v = W - Sx，于是：
   *   内容 left = 屏幕 top，内容 top = W - 屏幕 right，宽高互换。
   *
   * 只换宽高、不动 left/top 是错的：那样 left/top 仍停在屏幕轴上，
   * 地图区会被算到错误的起点，一直溢出到容器外。
   */
  function swapRectForRotation(rect) {
    if (!active || !rect) return rect;
    const W = window.innerWidth || 0;
    const w = rect.height;
    const h = rect.width;
    const left = rect.top;
    const top = W - (rect.left + rect.width);
    return {
      left,
      top,
      width: w,
      height: h,
      right: left + w,
      bottom: top + h,
      x: left,
      y: top,
    };
  }

  function init() {
    evaluate();
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('orientationchange', () => setTimeout(schedule, 120), { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', schedule, { passive: true });
    }
    // 首次布局可能晚于脚本执行（字体、图片）
    setTimeout(schedule, 80);
    setTimeout(schedule, 600);
  }

  /**
   * 把屏幕坐标增量换算成内容坐标增量。
   *
   * getBoundingClientRect() 与 offsetX/offsetY 由浏览器自动按旋转处理，但
   * **clientX/clientY 恒为屏幕坐标系**，它们的差值（拖拽的 dx/dy）于是也停在
   * 屏幕轴上。旋转 +90° 后两套轴互换：
   *   屏幕竖直 dy  →  内容水平 u，方向相同
   *   屏幕水平 dx  →  内容竖直 v，方向相反
   * 不做这一步，平移会"横拖竖走"。
   */
  function screenDeltaToContent(dx, dy) {
    if (!active) return [dx, dy];
    return [dy, -dx];
  }

  /**
   * 把屏幕点换算成内容坐标点。与 swapRectForRotation 同一套变换：
   * 屏幕 (Sx, Sy) 对应内容 (Sy, W - Sx)。
   */
  function screenPointToContent(clientX, clientY) {
    if (!active) return [clientX, clientY];
    return [clientY, (window.innerWidth || 0) - clientX];
  }

  /**
   * 是否正在强制横屏。init() 之前 active 还是 false，但 app.js 构造期就要用它
   * 决定相机参数，所以未初始化时按同样的条件预判一次，避免拿到竖屏的默认相机。
   */
  function isActiveNow() {
    if (active) return true;
    if (rotation === 180) return false; // 宿主已旋转，本页放弃
    return isPhone() && !isLandscape() && !isEmbed() && !hostAlreadyRotated();
  }

  const api = {
    init,
    swapRectForRotation,
    screenDeltaToContent,
    screenPointToContent,
    isActive: isActiveNow,
    getAngle: () => rotation,
    refresh: schedule,
    edgePx,
  };

  window.AtlasOrientation = api;

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
