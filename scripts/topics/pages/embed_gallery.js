'use strict';

const { BASE_URL, LASTMOD, BRAND_STR } = require('../config');
const { escHtml } = require('../runtime');
const {
  renderSharedHead,
  renderTopHeader,
  hasTocSidebar,
  renderTocSidebar,
  renderFooter,
} = require('../layout');

// Curated, valid deep-link scenarios. Keys are checked by audit_topics.js against
// real persons/journeys/stories, and years against the atlas bounds (-403..2026).
const SCENARIOS = [
  {
    id: 'changping',
    year: -260,
    place: '长平',
    zh: { title: '长平之战 · 战国秦赵决战', desc: '定位前260年赵国上党与长平，对照秦赵两国疆界与周边郡县，适合讲解决定战国走向的关键战役。' },
    en: { title: 'Battle of Changping · 260 BCE', desc: 'Pin the 260 BCE battlefield at Upper Dang and Changping, with Qin and Zhao borders for a decisive-war lesson.' },
  },
  {
    id: 'chibi',
    year: 208,
    place: '赤壁',
    zh: { title: '赤壁之战 · 三国格局起点', desc: '208年江夏郡赤壁与曹操南下路线，直观呈现孙刘联军以少胜多后的三分形势。' },
    en: { title: 'Battle of Red Cliffs · 208 CE', desc: 'The 208 CE battlefield and Cao Cao’s southern campaign, showing how the Three Kingdoms taking shape.' },
  },
  {
    id: 'sushi-huangzhou',
    year: 1080,
    place: '黄州',
    zh: { title: '苏轼谪居黄州 · 北宋元丰三年', desc: '1080年黄州（今湖北黄冈）政区与邻近治所，配合《念奴娇·赤壁怀古》讲解贬谪文学。' },
    en: { title: 'Su Shi in Huangzhou · 1080 CE', desc: 'Huangzhou in 1080 and its neighboring seats, paired with Su Shi’s famous ci poem for a literature lesson.' },
  },
  {
    id: 'dufu-return',
    year: 763,
    place: '剑外,巴峡,巫峡,襄阳,洛阳',
    zh: { title: '杜甫归乡路 · 《闻官军收河南河北》', desc: '沿剑外—巴峡—巫峡—襄阳—洛阳逐站回放763年归乡路线，把诗词朗读写成一张可交互地图。' },
    en: { title: 'Du Fu’s Journey Home · 763 CE', desc: 'Replay the 763 route from Jianwai to Luoyang station by station, turning a poem into an interactive map.' },
  },
  {
    id: 'xuanzang',
    person: 'xuanzang',
    zh: { title: '玄奘西行求法 · 行迹全程', desc: '一键铺开玄奘十二站西行路线，逐站查看古今地名对照与史料出处，适合丝绸之路专题。' },
    en: { title: 'Xuanzang’s Pilgrimage · Full Route', desc: 'Unfold all twelve stops of Xuanzang’s westward journey with ancient-modern place names and sources.' },
  },
  {
    id: 'anshi',
    event: 'anshi',
    zh: { title: '安史之乱 · 双阵营沙盘', desc: '以安史之乱为例演示事件沙盘：逐站切换唐军与叛军控制区，理解盛唐由盛转衰的空间过程。' },
    en: { title: 'An Lushan Rebellion · Two-Side Sandtable', desc: 'A two-faction event sandtable that steps through shifting Tang and rebel control during the rebellion.' },
  },
  {
    id: 'qin-unify',
    year: -221,
    zh: { title: '秦并六国 · 前221年疆域', desc: '定格前221年秦朝疆域与郡县设置，用于讲解中国第一个中央集权王朝的空间格局。' },
    en: { title: 'Qin Unification · 221 BCE', desc: 'Freeze the 221 BCE Qin empire and its commanderies to explain the first centralized Chinese dynasty.' },
  },
  {
    id: 'tang-changan',
    year: 750,
    place: '长安',
    zh: { title: '盛唐长安 · 天宝年间', desc: '定位750年长安京畿与周边州道，配合唐诗与遣唐使内容还原盛唐气象。' },
    en: { title: 'Tang Chang’an · 750 CE', desc: 'Locate the capital region in 750 CE for lessons on high Tang poetry and the Japanese envoys.' },
  },
];

const PARAM_ROWS_ZH = [
  ['embed=1', '开启嵌入模式（必需），隐藏多余控件并显示返回官网徽标'],
  ['year=750', '定位到指定公元年份，负数表示公元前（如 -221）'],
  ['place=长安', '在地图上定位地名，多个地名用英文逗号分隔'],
  ['person=xuanzang', '按人物 key 展开其行迹或事件站点'],
  ['event=anshi', '按事件 key 打开双阵营沙盘'],
  ['from=618&to=907', '限制时间轴区间，配合 autoplay=1 自动播放'],
  ['autoplay=1', '进入后按时间轴自动播放疆域演变'],
  ['lock=1', '锁定在 from / 至 year 指定年份，防止访客拖动'],
  ['lang=en', '以英文界面嵌入（否则跟随简体中文）'],
];

const PARAM_ROWS_EN = [
  ['embed=1', 'Enable embed mode (required); hides extra controls and shows a badge linking back.'],
  ['year=750', 'Jump to a given year; negative values mean BCE (e.g. -221).'],
  ['place=Chang’an', 'Pin a place name; separate multiple names with commas.'],
  ['person=xuanzang', 'Expand a figure’s route or event stops by key.'],
  ['event=anshi', 'Open a two-faction event sandtable by key.'],
  ['from=618&to=907', 'Restrict the timeline range; pair with autoplay=1.'],
  ['autoplay=1', 'Auto-play territorial change along the timeline on load.'],
  ['lock=1', 'Lock the view to `from` or `year` so visitors cannot scrub.'],
  ['lang=en', 'Render in English (otherwise Simplified Chinese).'],
];

function scenarioQuery(s) {
  const parts = ['embed=1'];
  if (s.year !== undefined) parts.push(`year=${s.year}`);
  if (s.place) parts.push(`place=${encodeURIComponent(s.place)}`);
  if (s.person) parts.push(`person=${encodeURIComponent(s.person)}`);
  if (s.event) parts.push(`event=${encodeURIComponent(s.event)}`);
  return parts.join('&');
}

function iframeCode(query) {
  const src = `${BASE_URL}/?${query}`;
  return `<iframe src="${src}" width="100%" height="520" frameborder="0" allowfullscreen loading="lazy" title="${BRAND_STR.zh}交互历史地图"></iframe>`;
}

function buildScenarioCards(lang, base) {
  const { buildEmbedHref } = require('../runtime');
  return SCENARIOS.map((s, i) => {
    const loc = s[lang] || s.en;
    const query = scenarioQuery(s);
    const previewSrc = buildEmbedHref(query, { lang, base });
    const code = iframeCode(query);
    const codeId = `embed-code-${s.id}`;
    return `        <article class="gallery-card">
          <div class="gallery-card-head">
            <span class="gallery-card-num">${String(i + 1).padStart(2, '0')}</span>
            <h3>${escHtml(loc.title)}</h3>
          </div>
          <p class="gallery-card-desc">${escHtml(loc.desc)}</p>
          <div class="gallery-preview">
            <iframe src="${escHtml(previewSrc)}" loading="lazy" title="${escHtml(loc.title)}" allowfullscreen></iframe>
          </div>
          <label class="gallery-code-label" for="${codeId}">${lang === 'en' ? 'Embed code (click to select, then copy)' : '嵌入代码（点击选中后复制）'}</label>
          <textarea id="${codeId}" class="gallery-code" readonly rows="3">${escHtml(code)}</textarea>
          <div class="gallery-card-actions">
            <button type="button" class="gallery-copy-btn" data-copy-embed="#${codeId}">${lang === 'en' ? 'Copy code' : '复制代码'}</button>
            <a class="gallery-open-link" href="${escHtml(buildEmbedHref(query, { lang, base }))}" target="_blank" rel="noopener noreferrer">${lang === 'en' ? 'Open ↗' : '全屏预览 ↗'}</a>
          </div>
        </article>`;
  }).join('\n');
}

function buildParamRows(rows) {
  return rows
    .map(([name, desc]) => `            <tr><td><code>${escHtml(name)}</code></td><td>${escHtml(desc)}</td></tr>`)
    .join('\n');
}

function buildZhContent({ mapBase }) {
  const { buildEmbedHref, buildMapHref } = require('../runtime');
  const heroQuery = 'embed=1&from=-221&to=220&autoplay=1';
  return {
    filename: 'embed.html',
    canonicalUrl: `${BASE_URL}/topics/embed.html`,
    pageTitle: `${BRAND_STR.zh}嵌入画廊 · 一键复制交互历史地图 iframe（教学 / 博客 / 课件）`,
    pageDesc: '把可交互的中国历史地图嵌入博客、Notion、课件与教学网站。提供朝代疆域、人物行迹、诗词路线、战役沙盘等精选场景，一键复制 iframe 代码，无需服务器、无需授权。',
    keywords: ['历史地图嵌入', 'iframe 代码', '教学资源', '交互地图', 'China history map embed', BRAND_STR.zh],
    tocItems: [
      { id: 'sec-start', label: '一、三步开始嵌入' },
      { id: 'sec-gallery', label: '二、精选嵌入场景' },
      { id: 'sec-params', label: '三、参数速查表' },
      { id: 'sec-notes', label: '四、署名与授权说明' },
    ],
    mainHtml: `      <nav class="breadcrumb" aria-label="面包屑导航">
        <a href="${escHtml(buildMapHref('', { lang: 'zh', base: mapBase }))}">${BRAND_STR.zh}首页</a> &rsaquo;
        <a href="index.html">专题图志总览</a> &rsaquo;
        <span>嵌入画廊</span>
      </nav>

      <article class="hero-card">
        <h1>嵌入画廊：把历史地图放进你的页面</h1>
        <p>${BRAND_STR.zh}的每一张地图都是一个独立网页。只要在网址后加上 <code class="about-prose-code">?embed=1</code>，就能作为 iframe 嵌进博客、Notion、Moodle、课堂课件或任何支持 iframe 的网站。访客无需安装插件、无需注册，打开即可拖动时间轴、点击地名查看古今政区。</p>
        <p>下面每个场景都已配好参数，点「复制代码」粘贴到你的页面即可。所有嵌入均指向官方域名，地图更新会自动同步到你的页面。</p>
      </article>

      <section id="sec-start" class="section-card">
        <h2>一、三步开始嵌入</h2>
        <ol class="gallery-steps">
          <li><strong>选场景</strong>：在下方的精选画廊中挑一个年份、行迹或战役，场景已预置好 <code class="about-prose-code">embed=1</code> 参数。</li>
          <li><strong>复制代码</strong>：点击场景卡片里的「复制代码」，得到完整的 <code class="about-prose-code">&lt;iframe&gt;</code> 标签。</li>
          <li><strong>粘贴发布</strong>：把代码贴进网页 HTML；在 Notion 中可粘贴为 Embed 代码块。建议高度 520px，宽度自适应。</li>
        </ol>
        <div class="gallery-feature-preview">
          <div class="embed-header"><span class="embed-label">动态演变示例 · 秦至东汉疆域自动播放</span></div>
          <div class="embed-frame-wrap">
            <iframe class="embed-iframe" src="${escHtml(buildEmbedHref(heroQuery, { lang: 'zh', base: mapBase }))}" title="疆域自动播放嵌入示例" loading="lazy" allowfullscreen></iframe>
          </div>
        </div>
      </section>

      <section id="sec-gallery" class="section-card">
        <h2>二、精选嵌入场景</h2>
        <p>涵盖朝代疆域、著名战役、诗词路线、人物行迹与事件沙盘，可直接复制，也可在「全屏预览」中调整参数后再复制。</p>
        <div class="gallery-grid">
${buildScenarioCards('zh', mapBase)}
        </div>
      </section>

      <section id="sec-params" class="section-card">
        <h2>三、参数速查表</h2>
        <p>在 <code class="about-prose-code">?embed=1</code> 后用英文 <code class="about-prose-code">&amp;</code> 连接多个参数，可自由组合出自己的地图视图。</p>
        <div class="table-wrap">
          <table id="tbl-embed-params" class="data-table">
            <thead><tr><th>参数</th><th>作用</th></tr></thead>
            <tbody>
${buildParamRows(PARAM_ROWS_ZH)}
            </tbody>
          </table>
        </div>
      </section>

      <section id="sec-notes" class="section-card">
        <h2>四、署名与授权说明</h2>
        <p>${BRAND_STR.zh}采用 GPL-3.0 开源。嵌入使用时，地图角标会自动显示「${BRAND_STR.zh}」并链接回官网——请保留该角标，不要移除或遮挡。历史疆域与政区为示意性近似，请勿用于精确边界判定。若用于教学或公开出版，建议注明数据来源与官网地址。</p>
        <p>需要定制尺寸、锁定年份或做课堂互动设计，欢迎通过首页「勘误反馈」联系，也欢迎在 GitHub 上提交场景建议。</p>
      </section>`,
  };
}

function buildEnContent({ mapBase }) {
  const { buildEmbedHref } = require('../runtime');
  const heroQuery = 'embed=1&from=-221&to=220&autoplay=1';
  return {
    filename: 'embed-en.html',
    canonicalUrl: `${BASE_URL}/topics/embed-en.html`,
    pageTitle: `Embed Gallery · Copy-Paste Interactive History Maps for Classrooms & Blogs | ${BRAND_STR.en}`,
    pageDesc: 'Embed an interactive map of Chinese history into your blog, Notion, slides, or course site. Curated dynasty, battle, poem-route and event scenarios with one-click iframe copy — no server, no permission needed.',
    keywords: ['history map embed', 'iframe code', 'teaching resources', 'interactive map', 'China historical atlas'],
    tocItems: [
      { id: 'sec-start', label: '1. Get started' },
      { id: 'sec-gallery', label: '2. Curated scenarios' },
      { id: 'sec-params', label: '3. Parameter reference' },
      { id: 'sec-notes', label: '4. Attribution & license' },
    ],
    mainHtml: `      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a href="../?lang=en">${BRAND_STR.en} home</a> &rsaquo;
        <a href="index.html">Monographs</a> &rsaquo;
        <span>Embed Gallery</span>
      </nav>

      <article class="hero-card">
        <h1>Embed Gallery: put a history map on your page</h1>
        <p>Every map in ${BRAND_STR.en} is a standalone page. Add <code class="about-prose-code">?embed=1</code> to its URL and drop it into a blog, Notion, Moodle, slide deck, or any iframe-capable site. Visitors need no plugin and no account — just scrub the timeline and click places to see ancient and modern administrative names.</p>
        <p>Each scenario below comes with working parameters. Hit “Copy code” and paste it into your page. Embeds point at the official domain, so map updates reach your page automatically.</p>
      </article>

      <section id="sec-start" class="section-card">
        <h2>1. Get started in three steps</h2>
        <ol class="gallery-steps">
          <li><strong>Pick a scenario</strong>: choose a year, route, or battle below — each already carries <code class="about-prose-code">embed=1</code>.</li>
          <li><strong>Copy the code</strong>: use the card’s “Copy code” button to get a full <code class="about-prose-code">&lt;iframe&gt;</code> tag.</li>
          <li><strong>Publish</strong>: paste into your page HTML, or add it as an Embed block in Notion. A height of 520px and full width work best.</li>
        </ol>
        <div class="gallery-feature-preview">
          <div class="embed-header"><span class="embed-label">Auto-play example · Qin to Eastern Han</span></div>
          <div class="embed-frame-wrap">
            <iframe class="embed-iframe" src="${escHtml(buildEmbedHref(heroQuery, { lang: 'en', base: mapBase }))}" title="Auto-play embed example" loading="lazy" allowfullscreen></iframe>
          </div>
        </div>
      </section>

      <section id="sec-gallery" class="section-card">
        <h2>2. Curated scenarios</h2>
        <p>Dynasty maps, famous battles, poem routes, journeys, and event sandtables — copy them directly, or open the full-screen preview to tune parameters first.</p>
        <div class="gallery-grid">
${buildScenarioCards('en', mapBase)}
        </div>
      </section>

      <section id="sec-params" class="section-card">
        <h2>3. Parameter reference</h2>
        <p>Chain parameters after <code class="about-prose-code">?embed=1</code> with <code class="about-prose-code">&amp;</code> to build your own view.</p>
        <div class="table-wrap">
          <table id="tbl-embed-params" class="data-table">
            <thead><tr><th>Parameter</th><th>Effect</th></tr></thead>
            <tbody>
${buildParamRows(PARAM_ROWS_EN)}
            </tbody>
          </table>
        </div>
      </section>

      <section id="sec-notes" class="section-card">
        <h2>4. Attribution &amp; license</h2>
        <p>${BRAND_STR.pairZh} is open source under GPL-3.0. The map badge shows “${BRAND_STR.zh}” and links back to the official site — please keep it visible. Historical borders are schematic approximations and must not be used for precise boundary decisions. If you publish for teaching or print, please credit the source and the official site.</p>
        <p>For custom sizes, locked years, or classroom interaction design, reach out via the feedback link on the home page, or open an issue on GitHub with your scenario idea.</p>
      </section>`,
  };
}

function buildEmbedGalleryPage({ dynasties, assetHashes, lang = 'zh', mapBase = '../' }) {
  const content = lang === 'en' ? buildEnContent({ mapBase }) : buildZhContent({ mapBase });
  const alternateLinks = [
    { hreflang: 'zh-CN', href: `${BASE_URL}/topics/embed.html` },
    { hreflang: 'en', href: `${BASE_URL}/topics/embed-en.html` },
    { hreflang: 'x-default', href: `${BASE_URL}/topics/embed.html` },
  ];
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        name: content.pageTitle,
        description: content.pageDesc,
        url: content.canonicalUrl,
        inLanguage: lang === 'en' ? 'en' : 'zh-CN',
        datePublished: LASTMOD,
        dateModified: LASTMOD,
        isPartOf: {
          '@type': 'WebSite',
          name: BRAND_STR.pairZh,
          url: `${BASE_URL}/`,
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: lang === 'en' ? `${BRAND_STR.en}` : `${BRAND_STR.zh}首页`, item: `${BASE_URL}/` },
          { '@type': 'ListItem', position: 2, name: lang === 'en' ? 'Monographs' : '专题图志总览', item: `${BASE_URL}/topics/index.html` },
          { '@type': 'ListItem', position: 3, name: lang === 'en' ? 'Embed Gallery' : '嵌入画廊', item: content.canonicalUrl },
        ],
      },
    ],
  };

  const langSwitchHref = lang === 'en' ? 'embed.html' : 'embed-en.html';
  const html = `${renderSharedHead({
    title: content.pageTitle,
    description: content.pageDesc,
    keywords: content.keywords,
    canonicalUrl: content.canonicalUrl,
    jsonLdObj: jsonLd,
    assetHashes,
    lang,
    alternateLinks,
  })}
<body>
${renderTopHeader({ activeNav: '', lang, mapBase, langSwitchHref })}
  <div class="${hasTocSidebar(content.tocItems) ? 'page-shell has-toc' : 'page-shell'}">
${renderTocSidebar(content.tocItems, '', { heading: lang === 'en' ? 'On this page' : '本页目录', ariaLabel: lang === 'en' ? 'Page contents' : '本页目录' })}
    <main class="main-col">
${content.mainHtml}
${renderFooter(dynasties, { showDynastyChips: false, lang, mapBase })}
    </main>
  </div>
</body>
</html>
`;

  return {
    filename: content.filename,
    html,
    meta: {
      slug: content.filename.replace(/\.html$/, ''),
      url: content.canonicalUrl,
      titleZh: lang === 'en' ? '嵌入画廊 · Embed Gallery' : '嵌入画廊：把历史地图放进你的页面',
      titleEn: 'Embed Gallery · Interactive History Maps',
      descZh: lang === 'en' ? '一键复制交互历史地图 iframe，用于教学、博客与课件。' : '一键复制交互历史地图 iframe，用于教学、博客与课件。',
      descEn: 'Copy-paste interactive history map iframes for classrooms, blogs and slides.',
    },
  };
}

module.exports = { buildEmbedGalleryPage };
