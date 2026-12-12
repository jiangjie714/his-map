/**
 * View share-card renderer for the atlas (brand name from brand.config.js).
 *
 * Lazy-loaded on demand by the toolbar "share this moment" button. Produces a
 * 750x1000 vertical card from the CURRENT view (dynasty, year, person/place
 * focus) so a shared image actually carries the moment instead of a bare link.
 *
 * Deliberately self-contained: no external raster assets and no dependence on
 * the quiz poster. All drawing is vector-based, so canvas.toDataURL() never
 * throws on file:// origins and the card works offline / in sandboxed tests.
 * Geometry comes from window.PROVINCE_OUTLINES (already a first-paint script),
 * simplified on the fly to keep the render fast.
 */
(function () {
  'use strict';

  const W = 750;
  const H = 1000;

  // Brand strings come from brand.config.js (window.BRAND); fall back to literals so the
  // module still renders if the config failed to load.
  function brand() {
    return (typeof window !== 'undefined' && window.BRAND) || null;
  }
  function brandName(en) {
    const b = brand();
    if (b) return en ? b.name.en : b.name.zh;
    return en ? 'Chronicles of the Land' : '山河志';
  }
  function brandSeal(en) {
    const b = brand();
    if (b) return en ? b.seal.en : b.seal.zh;
    return en ? '山河' : '山河志';
  }
  function brandHost() {
    const b = brand();
    return b ? `${b.displayHost.replace(/\/$/, '')}/` : 'map.c2b3.cc.cd/';
  }

  const SERIF =
    '"Noto Serif SC", "Songti SC", "STSong", "SimSun", "NSimSun", "Noto Serif CJK SC", Georgia, serif';
  const CALLI = '"Ma Shan Zheng", "Kaiti SC", "STKaiti", "KaiTi", "BiauKai", ' + SERIF;
  const CALLI_HANT = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", ' + SERIF;
  const SANS =
    '"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

  let lastState = null;

  function zh(ctrl, text) {
    if (!text || typeof text !== 'string') return text;
    return ctrl && typeof ctrl._zh === 'function' ? ctrl._zh(text) : text;
  }

  function clampText(text, max) {
    const s = String(text == null ? '' : text);
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function parseYear(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n) : 0;
  }

  function buildData(ctrl) {
    const en = Boolean(ctrl && ctrl.locale === 'en');
    const dynasties = (ctrl && ctrl.dynasties) || [];
    const idx = Math.max(0, Math.min(parseYear(ctrl && ctrl.dynastyIdx), Math.max(0, dynasties.length - 1)));
    const dynasty = dynasties[idx] || null;
    const year = parseYear(ctrl && ctrl.year);

    const dynText = ctrl && typeof ctrl.dynastyBadge === 'function'
      ? ctrl.dynastyBadge(dynasty)
      : (dynasty ? String(dynasty.badge || dynasty.title || '') : '');

    let focusTitle = '';
    let focusSub = '';
    const prof = ctrl && ctrl.activePerson && ctrl.activePerson.profile;
    if (prof) {
      focusTitle = en ? (prof.en || prof.zh || '') : zh(ctrl, prof.zh || '');
      const raw = en
        ? (prof.descEn || prof.enDesc || prof.desc || '')
        : (prof.descZh || prof.desc || '');
      focusSub = clampText(zh(ctrl, raw), 46);
    } else if (dynasty) {
      const seat = ctrl && typeof ctrl.dynastySeat === 'function' ? ctrl.dynastySeat(dynasty) : '';
      const summary = ctrl && typeof ctrl.dynastySummary === 'function' ? ctrl.dynastySummary(dynasty) : '';
      focusSub = clampText(zh(ctrl, summary), 46);
      focusTitle = en ? `Seat · ${seat || '—'}` : `都 · ${seat || '—'}`;
    } else {
      focusTitle = en ? 'Explore freely' : '自由探索';
      focusSub = en
        ? 'Scroll the map or the timeline to travel through time'
        : '滚动地图或时间轴，穿越历史时空';
    }

    return {
      en,
      dynasty,
      dynText: String(dynText || (en ? 'All Eras' : '历代')),
      yearText: en
        ? (year < 0 ? `${Math.abs(year)} BCE` : `${year} CE`)
        : (year < 0 ? `前${Math.abs(year)}年` : `${year}年`),
      focusTitle: String(focusTitle || ''),
      focusSub: String(focusSub || ''),
      dynastyCount: dynasties.length,
      dynastyIdx: idx,
    };
  }

  function drawParchment(ctx) {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#f7f2e7');
    grad.addColorStop(1, '#efe7d8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    let seed = 20261212;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 520; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(130,108,82,0.03)' : 'rgba(255,252,245,0.22)';
      ctx.fillRect(rand() * W, rand() * H, 1.4, 1.4);
    }
    ctx.strokeStyle = 'rgba(43,38,34,0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(20.5, 20.5, W - 41, H - 41);
    ctx.strokeStyle = 'rgba(43,38,34,0.08)';
    ctx.strokeRect(27.5, 27.5, W - 55, H - 55);
  }

  function drawSeal(ctx, cx, cy, size, text) {
    const chars = Array.from(String(text || '').slice(0, 4));
    while (chars.length < 4) chars.push('印');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.05);
    const half = size / 2;
    roundRect(ctx, -half, -half, size, size, 4);
    ctx.fillStyle = 'rgba(176,46,36,0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(247,242,231,0.86)';
    ctx.lineWidth = 1.4;
    roundRect(ctx, -half + 3, -half + 3, size - 6, size - 6, 2.2);
    ctx.stroke();
    ctx.fillStyle = '#f8f3e8';
    ctx.font = `700 ${Math.round(size * 0.32)}px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const q = size * 0.23;
    ctx.fillText(chars[0], q, -q);
    ctx.fillText(chars[1], q, q);
    ctx.fillText(chars[2], -q, -q);
    ctx.fillText(chars[3], -q, q);
    ctx.restore();
  }

  function drawHeader(ctx, data) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#b52e2e';
    ctx.font = `700 15px ${SANS}`;
    ctx.fillText(data.en ? `${brandName(true).toUpperCase()} · SHARE THE MOMENT` : `${brandName(false)} · 分享此刻`, 48, 70);
    ctx.fillStyle = '#2b2622';
    ctx.font = `700 30px ${SERIF}`;
    ctx.fillText(data.en ? 'A Moment in History' : '此刻山河', 48, 116);
    ctx.strokeStyle = 'rgba(43,38,34,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(48, 140);
    ctx.lineTo(W - 48, 140);
    ctx.stroke();
  }

  function drawMapPanel(ctx, data, box) {
    const { x, y, w, h } = box;
    ctx.save();
    roundRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = 'rgba(255,253,248,0.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(43,38,34,0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.clip();

    const provs = typeof window !== 'undefined' ? window.PROVINCE_OUTLINES : null;
    if (Array.isArray(provs) && provs.length) {
      const west = 70, east = 140, south = 16, north = 54;
      const RAD_TO_DEG = 180 / Math.PI;
      // Mercator latitude is in radians; convert to degrees so the aspect ratio
      // matches longitude (otherwise the map collapses to a thin horizontal strip).
      const latMerc = (lat) =>
        Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * RAD_TO_DEG;
      const northM = latMerc(north);
      const southM = latMerc(south);
      const scale = Math.min((w - 28) / (east - west), (h - 28) / (northM - southM));
      const offX = x + (w - (east - west) * scale) / 2;
      const offY = y + (h - (northM - southM) * scale) / 2;
      const proj = (lng, lat) => [
        offX + (lng - west) * scale,
        offY + (northM - latMerc(lat)) * scale,
      ];

      ctx.fillStyle = 'rgba(154,135,109,0.2)';
      ctx.strokeStyle = 'rgba(120,102,80,0.42)';
      ctx.lineWidth = 0.7;
      for (const p of provs) {
        if (!p || !Array.isArray(p.rings)) continue;
        for (const entry of p.rings) {
          // rings entries are [ring] (one extra nesting level); accept both that
          // shape and a bare coordinate ring.
          let ring = entry;
          if (Array.isArray(entry) && entry.length === 1 && Array.isArray(entry[0])) ring = entry[0];
          if (!Array.isArray(ring) || ring.length < 3) continue;
          ctx.beginPath();
          for (let i = 0; i < ring.length; i += 2) {
            const c = ring[i];
            if (!Array.isArray(c) || c.length < 2) continue;
            const pt = proj(c[0], c[1]);
            if (i === 0) ctx.moveTo(pt[0], pt[1]);
            else ctx.lineTo(pt[0], pt[1]);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    ctx.fillStyle = 'rgba(43,38,34,0.34)';
    ctx.font = `500 12px ${SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(data.en ? 'Schematic basemap · not to scale' : '示意底图 · 非精确疆界', x + 14, y + h - 14);
    ctx.restore();
  }

  function drawFocus(ctx, data, top) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#8c2f2a';
    ctx.font = `700 52px ${CALLI}`;
    ctx.fillText(clampText(data.focusTitle, 22), W / 2, top + 62, W - 100);
    ctx.fillStyle = '#5d554c';
    ctx.font = `400 17px ${SANS}`;
    ctx.fillText(data.focusSub, W / 2, top + 98, W - 110);
  }

  function drawDynasty(ctx, data, top) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#2b2622';
    ctx.font = `700 74px ${CALLI_HANT}`;
    ctx.fillText(clampText(data.dynText, 8), W / 2, top + 74, W - 96);
    ctx.fillStyle = '#8c2f2a';
    ctx.font = `600 26px ${SERIF}`;
    ctx.fillText(data.yearText, W / 2, top + 116);
  }

  function drawTimeline(ctx, data, top) {
    const x0 = 70, x1 = W - 70;
    ctx.strokeStyle = 'rgba(43,38,34,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, top);
    ctx.lineTo(x1, top);
    ctx.stroke();
    const count = Math.max(1, data.dynastyCount);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const x = x0 + t * (x1 - x0);
      const active = i === data.dynastyIdx;
      ctx.beginPath();
      ctx.arc(x, top, active ? 5.5 : 2, 0, Math.PI * 2);
      ctx.fillStyle = active ? '#b52e2e' : 'rgba(43,38,34,0.24)';
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8d847a';
    ctx.font = `500 12px ${SANS}`;
    ctx.fillText(data.en ? 'TIMELINE' : '时间轴', W / 2, top + 22);
  }

  function drawFooter(ctx, data) {
    const divY = 906;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(43,38,34,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(48, divY);
    ctx.lineTo(W - 48, divY);
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#2b2622';
    ctx.font = `700 22px ${SERIF}`;
    ctx.fillText(brandName(!!data.en), 48, divY + 42);
    ctx.fillStyle = '#8d847a';
    ctx.font = `500 14px ${MONO}`;
    ctx.fillText(brandHost(), 48, divY + 68);
    drawSeal(ctx, W - 96, divY + 44, 68, brandSeal(!!data.en));
  }

  function render(ctrl) {
    const data = buildData(ctrl);
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return { canvas: null, dataUrl: '', data };
    }
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return { canvas: null, dataUrl: '', data };

    drawParchment(ctx);
    drawHeader(ctx, data);
    drawDynasty(ctx, data, 150);
    drawFocus(ctx, data, 286);
    drawMapPanel(ctx, data, { x: 48, y: 424, w: W - 96, h: 418 });
    drawTimeline(ctx, data, 862);
    drawFooter(ctx, data);

    let dataUrl = '';
    try {
      dataUrl = canvas.toDataURL('image/png');
    } catch (_) {
      dataUrl = '';
    }
    lastState = { canvas, dataUrl, data };
    return lastState;
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve) => {
      if (!canvas) return resolve(null);
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((blob) => resolve(blob || null), 'image/png');
      } else {
        resolve(null);
      }
    });
  }

  if (typeof window !== 'undefined') {
    window.JiangshanShareCard = {
      render,
      canvasToBlob,
      buildData,
      W,
      H,
    };
  }
})();
