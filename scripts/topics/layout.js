'use strict';

const { BASE_URL } = require('./config');
const { escHtml, fmtDynSpanZh, buildMapHref } = require('./runtime');
const BRAND = require('../../brand.config.js');

// 品牌取值：专题页 300+ 个，全部经由这里生成，改品牌只动 brand.config.js。
const B = {
  nameZh: BRAND.name.zh,
  nameEn: BRAND.name.en,
  sealZh: BRAND.seal.zh,
  sealEn: BRAND.seal.en,
  taglineZh: BRAND.subtitle.zh,
  displayHost: BRAND.displayHost,
  repoUrl: BRAND.repoUrl,
};

const META_DESCRIPTION_MAX = 200;

/* ---------------- 刊记（广告位）渲染辅助 ----------------
 * 专题页的刊记随构建生成，不再靠后处理脚本改写产物（那会被下一次构建覆盖）。
 * 两个刊位：
 *   · 文内  topic-inline    —— 构建时由 injectInlineAdSlot 统一注入（作用于最终 HTML，
 *                               天然免疫各模板的条件分支与中英双语结构，且幂等）
 *   · 卷末  topic-colophon  —— renderFooter 统一输出
 * 视觉与交互契约见 docs/design/ad-slots.md；样式在 topics/assets/topics.css 末尾。
 */
function renderAdSlot(slotId, format, { label = '刊记', emptyTitle = '待刊', emptySub = '' } = {}) {
  const sub = emptySub || (format === 'inline' ? '文内刊记 · 预留刊位' : '卷末牌记 · 预留刊位');
  return `      <!-- 刊记 · ${format === 'inline' ? '文内' : '卷末牌记'}（ad-slot: ${slotId}） -->
      <aside class="ad-slot ad-slot--${format === 'inline' ? 'inline' : 'colophon'}" data-ad-slot="${slotId}" data-ad-format="${format}" aria-label="刊记广告位">
        <div class="ad-slot-body"></div>
      </aside>`;
}

/* 卷末牌记：renderFooter 在 footer-oss-bar 之前输出，作为全页统一收尾。 */
const AD_COLOPHON_HTML = renderAdSlot('topic-colophon', 'colophon', { emptySub: '卷末牌记 · 预留刊位' });

/* 把文内刊记注入到第一个正文卡片（section-card）之后。
 * 作用于最终 HTML 字符串，因此对模板内部的条件分支、中英双语结构天然免疫；
 * 幂等：若已存在 topic-inline 刊位则原样返回。
 * 通过「按 <section 开闭配对扫描」定位首个 section-card 的结束标签，不做正则脆弱匹配。
 * 仅在首个 section-card 之后「还有别的 section-card」时注入——单 section 页（人物志/行迹/故事等
 * 只有一张大表或一大块正文）无真正的中部位置，文内刊记会与卷末牌记相邻而冗余，此时跳过，
 * 由 renderFooter 的卷末牌记收尾即可。
 */
function injectInlineAdSlot(html, { emptySub = '文内刊记 · 预留刊位' } = {}) {
  const src = String(html);
  if (src.includes('data-ad-slot="topic-inline"')) return src;

  // 找到第一个开标签内含 section-card 的 <section>
  let openIdx = -1;
  let searchFrom = 0;
  while (true) {
    const tagStart = src.indexOf('<section', searchFrom);
    if (tagStart === -1) break;
    const tagEnd = src.indexOf('>', tagStart);
    if (tagEnd === -1) break;
    const tag = src.slice(tagStart, tagEnd);
    if (/class="[^"]*section-card[^"]*"/.test(tag)) {
      openIdx = tagStart;
      break;
    }
    searchFrom = tagEnd + 1;
  }
  if (openIdx === -1) return src; // 无正文卡片，跳过

  // 从开标签起配对扫描，找匹配的 </section>
  let depth = 0;
  let closeIdx = -1;
  const re = /<\/?section\b/g;
  re.lastIndex = openIdx;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (src[m.index] === '<' && src[m.index + 1] === '/') {
      depth -= 1;
      if (depth === 0) {
        // </section\b 只匹配到 </section，须再推进到 '>' 之后
        const gt = src.indexOf('>', m.index + m[0].length);
        if (gt === -1) return src;
        closeIdx = gt + 1;
        break;
      }
    } else {
      depth += 1;
    }
  }
  if (closeIdx === -1) return src;

  // 单 section 页：首个 section-card 之后不再有别的 section-card → 跳过（避免与卷末牌记相邻）
  let hasLaterCard = false;
  {
    let cursor = closeIdx;
    while (true) {
      const tagStart = src.indexOf('<section', cursor);
      if (tagStart === -1) break;
      const tagEnd = src.indexOf('>', tagStart);
      if (tagEnd === -1) break;
      const tag = src.slice(tagStart, tagEnd);
      if (/class="[^"]*section-card[^"]*"/.test(tag)) {
        hasLaterCard = true;
        break;
      }
      cursor = tagEnd + 1;
    }
  }
  if (!hasLaterCard) return src;

  const adHtml = renderAdSlot('topic-inline', 'inline', { emptySub });
  return src.slice(0, closeIdx) + '\n\n' + adHtml + '\n' + src.slice(closeIdx);
}


// Search and social cards cut long descriptions wherever they like; cut at a clause instead.
function clampDescription(text) {
  const str = String(text || '');
  if (str.length <= META_DESCRIPTION_MAX) return str;
  const head = str.slice(0, META_DESCRIPTION_MAX - 1);
  const cut = Math.max(...['。', '；', '，', '、', '：'].map((p) => head.lastIndexOf(p)));
  return `${head.slice(0, cut > META_DESCRIPTION_MAX - 60 ? cut : head.length)}…`;
}

function renderSharedHead({
  title,
  description,
  keywords,
  canonicalUrl,
  jsonLdObj,
  assetHashes,
  lang = 'zh',
  alternateLinks = [],
  ogImage = null,
}) {
  // Each static topic monograph gets its own pre-rendered social card (crawlers do
  // not run JS). Derive it from the canonical /topics/<slug>.html URL so every page
  // builder picks it up; fall back to the site-wide PNG only for non-topic pages.
  const derivedSlug = String(canonicalUrl).match(/\/topics\/([a-z0-9_-]+)\.html(?:[?#]|$)/i);
  const cardPath = ogImage
    ? `${ogImage.startsWith('/') ? '' : '/'}${ogImage}`
    : derivedSlug
      ? `/assets/og/topics/${derivedSlug[1]}.jpg`
      : '/assets/og_preview.png';
  const cardImage = `${BASE_URL}${cardPath}`;
  const cardType = cardPath.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
  const htmlLang = lang === 'en' ? 'en' : 'zh-CN';
  const ogLocale = lang === 'en' ? 'en_US' : 'zh_CN';
  const ogLocaleAlt = lang === 'en' ? 'zh_CN' : 'en_US';
  const altLinksHtml = Array.isArray(alternateLinks) && alternateLinks.length
    ? '\n' +
      alternateLinks
        .map((a) => `  <link rel="alternate" hreflang="${escHtml(a.hreflang)}" href="${escHtml(a.href)}" />`)
        .join('\n')
    : '';
  description = clampDescription(description);
  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escHtml(title)}</title>
  <meta name="description" content="${escHtml(description)}" />
  <meta name="keywords" content="${escHtml(keywords.join(', '))}" />
  <meta name="author" content="${escHtml(`${B.nameZh} ${B.nameEn}`)}" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
  <meta name="applicable-device" content="pc,mobile" />
  <meta name="mobile-agent" content="format=html5;url=${escHtml(canonicalUrl)}" />
  <meta http-equiv="Cache-Control" content="no-transform" />
  <meta http-equiv="Cache-Control" content="no-siteapp" />
  <meta name="theme-color" content="#f3eee4" />
  <link rel="canonical" href="${escHtml(canonicalUrl)}" />${altLinksHtml}
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="${escHtml(`${B.nameZh} · ${B.nameEn}`)}" />
  <meta property="og:locale" content="${ogLocale}" />
  <meta property="og:locale:alternate" content="${ogLocaleAlt}" />
  <meta property="og:title" content="${escHtml(title)}" />
  <meta property="og:description" content="${escHtml(description)}" />
  <meta property="og:url" content="${escHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escHtml(cardImage)}" />
  <meta property="og:image:type" content="${cardType}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escHtml(title)}" />
  <meta name="twitter:description" content="${escHtml(description)}" />
  <meta name="twitter:image" content="${escHtml(cardImage)}" />
  <link rel="icon" type="image/svg+xml" href="../assets/favicon.svg" />
  <link rel="icon" type="image/png" sizes="48x48" href="../assets/icons/favicon-48.png" />
  <link rel="icon" type="image/png" sizes="32x32" href="../assets/icons/favicon-32.png" />
  <link rel="stylesheet" href="assets/topics.css?v=${escHtml(assetHashes.cssHash)}" />
  <script type="application/ld+json">
${JSON.stringify(jsonLdObj, null, 2)}
  </script>
  <script defer src="assets/topics.js?v=${escHtml(assetHashes.jsHash)}" data-v-hant="${escHtml(assetHashes.hantHash)}"></script>
  <!-- 品牌配置（window.BRAND）：ad_slot.js 依赖其 ads.enabled / ads.slots 全局与按槽开关，须先于 ad_slot.js 加载 -->
  <script defer src="../brand.config.js?v=${escHtml(assetHashes.brandHash || '1')}"></script>
  <!-- 标题守卫：必须先于 consent.js / ad_slot.js，把 document.title 钉在页面自身标题上，
       只放行经 AtlasTitle.allow() 登记的本站改写（繁简切换在 topics.js 里登记）。 -->
  <script defer src="assets/title_guard.js?v=${escHtml(assetHashes.titleGuardHash || '1')}"></script>
  <script defer src="assets/consent.js?v=${escHtml(assetHashes.consentHash || '1')}"></script>
  <script defer src="assets/ad_slot.js?v=${escHtml(assetHashes.adHash || '1')}"></script>
  <script async src="https://events.vercount.one/js"></script>
  <script async src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "dc645937f75341b2a7416bd1fb81b635"}'></script>
</head>`;
}

function renderTopHeader({ activeNav = '', lang = 'zh', mapBase = '../', langSwitchHref = '' } = {}) {
  const mapHref = escHtml(buildMapHref('', { lang, base: mapBase }));
  if (lang === 'en') {
    const zhHref = escHtml(langSwitchHref || 'about.html');
    return `  <header class="top-bar">
    <div class="top-bar-inner">
      <a class="brand-link" href="${mapHref}">
        <span class="seal-badge">${escHtml(B.sealEn)}</span>
        <span>${escHtml(B.nameEn)}</span>
      </a>
      <nav class="top-nav" aria-label="Site navigation">
        <a href="${mapHref}">Interactive Map</a>
        <a href="index.html">Monographs</a>
        <a href="about-en.html"${activeNav === 'about' ? ' class="is-current"' : ''}>About</a>
        <a class="lang-switch-link" href="${zhHref}" lang="zh-CN" title="阅读中文版">中文</a>
      </nav>
    </div>
  </header>`;
  }
  const enSwitchHtml = langSwitchHref
    ? `\n        <a class="lang-switch-link no-hant" href="${escHtml(langSwitchHref)}" lang="en" title="Read in English">EN</a>`
    : '';
  return `  <header class="top-bar">
    <div class="top-bar-inner">
      <a class="brand-link" href="${mapHref}">
        <span class="seal-badge">${escHtml(B.sealZh)}</span>
        <span>${escHtml(B.taglineZh)}</span>
      </a>
      <nav class="top-nav" aria-label="专题图志导航">
        <a href="${mapHref}">交互舆图</a>
        <a href="index.html"${activeNav === 'index' ? ' class="is-current"' : ''}>图志总览</a>
        <a href="persons.html"${activeNav === 'persons' ? ' class="is-current"' : ''}>人物志</a>
        <a href="places.html"${activeNav === 'places' ? ' class="is-current"' : ''}>地区志</a>
        <a href="about.html"${activeNav === 'about' ? ' class="is-current"' : ''}>关于</a>
        ${enSwitchHtml}
        <button id="act-topic-hant" class="hant-toggle-btn no-hant" type="button" aria-pressed="false" title="切換為繁體中文">繁</button>
      </nav>
    </div>
  </header>`;
}

function hasTocSidebar(tocItems) {
  return Array.isArray(tocItems) && tocItems.length >= 3;
}

function renderTocSidebar(tocItems, navFooterHtml = '', { heading = '本页目录', ariaLabel = '' } = {}) {
  if (!hasTocSidebar(tocItems)) return '';
  const itemsHtml = tocItems
    .map(
      (item, idx) =>
        `        <li><a class="toc-link${idx === 0 ? ' is-active' : ''}" href="#${escHtml(item.id)}">${escHtml(item.label)}</a></li>`
    )
    .join('\n');
  return `    <aside class="topic-toc" aria-label="${escHtml(ariaLabel || heading)}">
      <div class="toc-heading">${escHtml(heading)}</div>
      <ul class="toc-list">
${itemsHtml}
      </ul>${navFooterHtml ? `\n      <div class="toc-prevnext">${navFooterHtml}</div>` : ''}
    </aside>`;
}

function renderEmbedMapSection({
  id = 'sec-map',
  iframeSrc,
  fullHref = '',
  titleZh,
  labelZh = '交互舆图',
  openLabelZh = '全屏打开',
}) {
  return `      <section id="${escHtml(id)}" class="embed-card" aria-label="交互式历史地图预览">
        <div class="embed-header">
          <span class="embed-label">${escHtml(labelZh)}</span>
          ${fullHref ? `<a class="embed-open-link" href="${escHtml(fullHref)}">${escHtml(openLabelZh)}</a>` : ''}
        </div>
        <div class="embed-frame-wrap">
          <iframe class="embed-iframe" src="${escHtml(iframeSrc)}" title="${escHtml(titleZh)}" loading="lazy" allowfullscreen></iframe>
        </div>
      </section>`;
}

function renderTableFilterBar(tableId, placeholderZh, totalCount, { force = false } = {}) {
  if (!force && totalCount < 30) return '';
  return `        <div class="table-filter-bar">
          <input class="table-filter-input" type="search" data-filter-table="${escHtml(tableId)}" placeholder="${escHtml(placeholderZh)}" aria-label="${escHtml(placeholderZh)}" />
          <button class="table-filter-clear is-hidden" type="button" data-filter-clear="${escHtml(tableId)}">清除</button>
          <span class="table-filter-count" data-filter-count="${escHtml(tableId)}">共 ${totalCount} 项</span>
        </div>`;
}

function renderFilterPresetChips(tableId, presets) {
  if (!Array.isArray(presets) || !presets.length) return '';
  const btns = presets
    .map(
      (pr, idx) =>
        `<button type="button" class="filter-preset-btn${idx === 0 ? ' is-active' : ''}" data-filter-preset-table="${escHtml(tableId)}" data-filter-preset-val="${escHtml(pr.value)}">${escHtml(pr.label)}</button>`
    )
    .join('\n          ');
  return `        <div class="filter-preset-row">
          ${btns}
        </div>`;
}

function renderPersonBioCard({ badgeLabel = '人物小传', metaText = '', descZh = '' } = {}) {
  if (!descZh) return '';
  return (
    `        <div class="person-bio-card">\n` +
    `          <div class="person-bio-head">\n` +
    `            <span class="person-bio-badge">${escHtml(badgeLabel)}</span>${
      metaText ? `<span class="person-bio-meta">${escHtml(metaText)}</span>` : ''
    }\n` +
    `          </div>\n` +
    `          <p class="person-bio-text">${escHtml(descZh)}</p>\n` +
    `        </div>`
  );
}

function renderGroupedSourcesSection(
  entries,
  sourcesBundle,
  { summaryPrefix = '史料出处与逐站考据', unitZh = '站', allLabel = null } = {}
) {
  if (!sourcesBundle || !sourcesBundle.refs || !Array.isArray(entries) || entries.length === 0) {
    return '';
  }
  const byWork = new Map();
  let citedCount = 0;
  for (const entry of entries) {
    if (!entry || !entry.recordKey) continue;
    const list = sourcesBundle.refs.get(entry.recordKey);
    if (!Array.isArray(list) || list.length === 0) continue;
    citedCount += 1;
    const label = entry.label || '';
    for (const r of list) {
      const w = sourcesBundle.works && sourcesBundle.works[r.w];
      const wTitle = w ? w.zh : r.w;
      const loc = (r.loc || '').trim();
      if (!byWork.has(wTitle)) byWork.set(wTitle, new Map());
      const byLoc = byWork.get(wTitle);
      if (!byLoc.has(loc)) byLoc.set(loc, []);
      const labels = byLoc.get(loc);
      if (label && !labels.includes(label)) labels.push(label);
    }
  }
  if (byWork.size === 0) return '';

  const groupsHtml = [];
  for (const [wTitle, byLoc] of byWork.entries()) {
    const itemsHtml = [];
    for (const [loc, labels] of byLoc.entries()) {
      const stopsText =
        allLabel && labels.length === entries.length && entries.length >= 2
          ? allLabel
          : labels.join('、');
      if (!loc) {
        itemsHtml.push(`            <li><span class="journey-source-stops">${escHtml(stopsText)}</span></li>`);
      } else if (labels.length === 1) {
        itemsHtml.push(
          `            <li><span class="journey-source-stops">${escHtml(labels[0])}</span>：${escHtml(loc)}</li>`
        );
      } else {
        itemsHtml.push(
          `            <li>${escHtml(loc)} <span class="journey-source-stops">（${escHtml(stopsText)}）</span></li>`
        );
      }
    }
    groupsHtml.push(`        <div class="journey-source-group">
          <div class="journey-source-work">${escHtml(wTitle)}</div>
          <ul class="journey-source-list">
${itemsHtml.join('\n')}
          </ul>
        </div>`);
  }

  return `
      <section id="sec-sources" class="section-card carto-notes-card">
        <details class="carto-details">
          <summary>${escHtml(summaryPrefix)}（${byWork.size} 部典籍 · ${citedCount} ${escHtml(unitZh)}）</summary>
          <div class="journey-sources-body">
${groupsHtml.join('\n')}
          </div>
        </details>
      </section>`;
}

function renderRelatedStrip(links) {
  if (!Array.isArray(links) || !links.length) return '';
  const chipsHtml = links
    .map(
      (lnk) =>
        `<a class="related-chip" href="${escHtml(lnk.href)}">${escHtml(lnk.label)}</a>`
    )
    .join('\n          ');
  return `        <div class="related-strip">
          <span>关联图志：</span>
          ${chipsHtml}
        </div>`;
}

function renderFooter(allDynasties, { showDynastyChips = false, lang = 'zh', mapBase = '../' } = {}) {
  const homeHref = escHtml(buildMapHref('', { lang, base: mapBase }));
  if (lang === 'en') {
    return `${AD_COLOPHON_HTML}
      <footer class="page-footer">
        <div>© ${escHtml(B.nameEn)} · <a href="${homeHref}">${escHtml(B.displayHost)}</a> · Derivative of <a href="${escHtml(BRAND.legal.upstreamRepo)}" target="_blank" rel="noopener noreferrer">${escHtml(BRAND.legal.upstreamName)}</a> under ${escHtml(BRAND.legal.license)} · Boundaries are schematic approximations</div>
        <div><a href="index.html">Monographs</a> · <a href="about-en.html#sec-disclaimer">About &amp; Notices</a> · <a href="privacy-en.html">Privacy</a> · <a href="about-en.html#sec-disclaimer">Feedback</a></div>
      </footer>`;
  }
  const dynNavHtml = showDynastyChips
    ? `      <section class="section-card footer-nav-card">
        <h2>中国十八历史时期疆域图志速查（前403年—今）</h2>
        <div class="chip-grid">
          ${allDynasties
            .map(
              (d) =>
                `<a class="chip-link" href="${escHtml(d.key)}.html">${escHtml(d.title)}（${fmtDynSpanZh(d)}）</a>`
            )
            .join('\n          ')}
        </div>
      </section>\n`
    : '';
  return `${dynNavHtml}${AD_COLOPHON_HTML}
      <footer class="page-footer">
        <div>© ${escHtml(B.nameZh)} · <a href="${homeHref}">${escHtml(B.displayHost)}</a> · 衍生自开源项目 <a href="${escHtml(BRAND.legal.upstreamRepo)}" target="_blank" rel="noopener noreferrer">${escHtml(BRAND.legal.upstreamName)}</a>（${escHtml(BRAND.legal.license)}）· 疆域为示意性近似</div>
        <div><a href="index.html">图志总览</a> · <a href="about.html">关于与声明</a> · <a href="privacy.html">隐私政策</a> · <a href="about.html#sec-disclaimer">勘误反馈</a></div>
      </footer>`;
}

module.exports = {
  renderSharedHead,
  renderTopHeader,
  renderAdSlot,
  AD_COLOPHON_HTML,
  injectInlineAdSlot,
  hasTocSidebar,
  renderTocSidebar,
  renderEmbedMapSection,
  renderTableFilterBar,
  renderFilterPresetChips,
  renderPersonBioCard,
  renderGroupedSourcesSection,
  renderRelatedStrip,
  renderFooter,
};
