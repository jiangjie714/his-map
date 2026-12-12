'use strict';

/**
 * 隐私政策页（privacy.html / privacy-en.html）
 * ---------------------------------------------------------------
 * 这份页面有两个身份，缺一不可：
 *
 *   1. **法务身份** —— AdSense / Adsterra 等广告联盟审核都会看"隐私政策"页面，
 *      且明确要求写明：Cookie 与同类技术、第三方广告、数据用途、用户权利、
 *      未成年人、联系方式。缺任一项都会被拒审。
 *   2. **界面身份** —— 它属于这本书的形制，所以版式与 about.html 同源
 *      （hero-card + section-card + TocSidebar），不另起一套视觉。
 *
 * 内容全部由 brand.config.js 的 ads 节派生：
 *   · 只在 ads.enabled 为真时承认"本站展示广告"，避免写着有广告、实际全关的自相矛盾
 *   · 列出真正启用的刊位，而不是把六个都写上去
 *   · 广告供应商名称与隐私政策链接取 ads.providers，换联盟只改配置
 */

const { BASE_URL, BRAND, BRAND_STR } = require('../config');
const { escHtml } = require('../runtime');
const {
  renderSharedHead,
  renderTopHeader,
  renderTocSidebar,
  renderFooter,
} = require('../layout');

/** 联系邮箱内联链接；未配置时降级为纯文本，绝不输出 mailto:undefined */
function mailLink(label) {
  const email = String(BRAND.contactEmail || '').trim();
  if (!email) return escHtml(label || '（暂无联系方式）');
  return `<a href="${escHtml(`mailto:${email}`)}" rel="nofollow">${escHtml(label || email)}</a>`;
}

/**
 * 从 brand.config.js 派生"本站实际在跑的广告事实"。
 * 隐私政策必须是事实描述，不能是模板套话，否则与页面实际行为不符，
 * 反而会在联盟审核和 GDPR 投诉里成为把柄。
 *
 * 关键判断：ads.enabled 只是"运维开关"，真正决定页面会不会向第三方发请求的，
 * 是某个刊位的 html 里有没有实际代码。两者都为真才算"在展示广告"。
 */
function adFacts() {
  const ads = BRAND.ads || {};
  const slots = ads.slots || {};
  const globallyOn = ads.enabled !== false;
  const liveSlots = Object.keys(slots).filter(
    (k) => slots[k] && slots[k].enabled !== false && typeof slots[k].html === 'string' && slots[k].html.trim()
  );
  // 只有全局开 + 至少一个刊位有真实代码，才对外承认"本站有广告"
  const serving = globallyOn && liveSlots.length > 0;
  const providers = Array.isArray(ads.providers) ? ads.providers.filter((p) => p && p.name) : [];
  return { enabled: serving, globallyOn, liveSlots, providers };
}

const SLOT_LABEL_ZH = {
  headline: '天内通栏（页顶横幅）',
  rail: '侧栏方牌（编年栏内）',
  ear: '地脚书耳（时间轴右端窄条）',
  sheet: '浮层刊记（详情卡下方）',
  'topic-inline': '文内刊记（专题页正文中段）',
  'topic-colophon': '卷末牌记（专题页页脚之前）',
};

const SLOT_LABEL_EN = {
  headline: 'Headline banner (top of page)',
  rail: 'Rail panel (chronology column)',
  ear: 'Ear strip (right edge of the timeline)',
  sheet: 'Sheet card (below the detail panel)',
  'topic-inline': 'Inline colophon (mid-article, monograph pages)',
  'topic-colophon': 'Colophon (above the footer, monograph pages)',
};

function providerListHtml(providers, lang) {
  if (!providers.length) return '';
  const items = providers
    .map((p) => {
      const name = escHtml(p.name);
      const label = p.policyUrl
        ? `<a href="${escHtml(p.policyUrl)}" target="_blank" rel="noopener noreferrer nofollow">${name}</a>`
        : name;
      const note = p.note ? (lang === 'en' ? p.note.en : p.note.zh) : '';
      return `          <li><strong>${label}</strong>${note ? ` —— ${escHtml(note)}` : ''}</li>`;
    })
    .join('\n');
  return `        <ul class="about-prose-list">\n${items}\n        </ul>`;
}

function buildZhContent({ mapBase }) {
  const { enabled, liveSlots, providers } = adFacts();
  const mail = mailLink();
  const updated = BRAND.legal.privacyUpdated || '2026-12-13';

  const siteName = BRAND_STR.zh;
  const host = BRAND.displayHost;

  const tocItems = [
    { id: 'sec-summary', label: '一、一页纸摘要' },
    { id: 'sec-collect', label: '二、我们收集什么' },
    { id: 'sec-cookie', label: '三、Cookie 与本地存储' },
    { id: 'sec-ads', label: '四、广告与第三方' },
    { id: 'sec-use', label: '五、数据用途与共享' },
    { id: 'sec-rights', label: '六、你的权利' },
    { id: 'sec-minors', label: '七、未成年人' },
    { id: 'sec-change', label: '八、政策变更' },
    { id: 'sec-contact', label: '九、联系方式' },
  ];

  const slotListHtml = liveSlots.length
    ? `        <ul class="about-prose-list">
${liveSlots
  .map((s) => `          <li><code class="about-prose-code">${escHtml(s)}</code> —— ${escHtml(SLOT_LABEL_ZH[s] || '广告位')}</li>`)
  .join('\n')}
        </ul>`
    : '        <p>当前本站未启用任何广告位。</p>';

  const adsSectionHtml = enabled
    ? `      <section id="sec-ads" class="section-card">
        <h2>四、广告与第三方服务</h2>
        <p>本站以免费、无账号的方式提供历史地图服务，运营成本（带宽、CDN、数据整理）通过页面内的<strong>刊记广告位</strong>覆盖。刊记位在设计上遵守三条约束：显式预留高度以免页面跳动、左上角标注「刊记」以区别于正文、右上角提供关闭按钮且关闭后本设备不再出现。</p>

        <h3 class="about-subhead">4.1 当前启用的广告位</h3>
${slotListHtml}

        <h3 class="about-subhead">4.2 广告服务商</h3>
        <p>广告由下列第三方广告联盟提供。这些服务商作为独立的<strong>数据控制者</strong>，可能基于其自身政策收集并使用你的设备信息、粗略地理位置（通常精确到城市级）、浏览器语言与页面上下文，用于选择与衡量广告：</p>
${providerListHtml(providers, 'zh')}
        <p>我们与广告服务商之间不存在出售你个人信息的行为，也无法访问其在你设备上设置的 Cookie 明细。请查阅上表中各服务商的隐私政策以了解其完整处理规则，或使用其提供的个性化广告退出（opt-out）入口。</p>

        <h3 class="about-subhead">4.3 我们不接受、也不会展示的广告形式</h3>
        <ul class="about-prose-list">
          <li><strong>不接受任何弹窗、劫持跳转、强制下载类广告。</strong>若你在浏览本站时遇到自动跳转、诱导下载或伪装成系统提示的浮层，请立即通过下方邮箱告知，这是我们最优先处理的缺陷。</li>
          <li><strong>嵌入模式（<code class="about-prose-code">?embed=1</code>）下不加载任何广告。</strong>该约束写死在代码中，运营无法关闭。</li>
          <li>广告内容与本站立场无关；本站不对广告主的产品或服务作出任何背书。</li>
        </ul>

        <h3 class="about-subhead">4.4 其他第三方服务</h3>
        <p>本站使用以下第三方服务，其处理行为不属于广告投放：</p>
        <ul class="about-prose-list">
          <li><strong>Cloudflare</strong>（CDN 与安全防护）—— 处理请求所需的 IP 地址与请求头，用于分发内容与防御攻击。见 <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer nofollow">Cloudflare 隐私政策</a>。</li>
          <li><strong>访问统计</strong> —— 用于了解页面访问量与热门内容，采用无 Cookie 的聚合计数方式，不建立个人画像。</li>
          <li><strong>留言与勘误通道</strong> —— 仅在你主动提交反馈时处理你所填写的内容与联系方式。</li>
        </ul>
      </section>`
    : `      <section id="sec-ads" class="section-card">
        <h2>四、广告与第三方服务</h2>
        <p>本站当前<strong>未启用任何广告位</strong>。刊记位系统虽然已经内置于页面结构中，但全局开关处于关闭状态，不会加载任何广告脚本、也不会向广告联盟发送你的任何信息。</p>
        <h3 class="about-subhead">4.1 其他第三方服务</h3>
        <ul class="about-prose-list">
          <li><strong>Cloudflare</strong>（CDN 与安全防护）—— 处理请求所需的 IP 地址与请求头，用于分发内容与防御攻击。见 <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer nofollow">Cloudflare 隐私政策</a>。</li>
          <li><strong>访问统计</strong> —— 采用无 Cookie 的聚合计数方式，不建立个人画像。</li>
          <li><strong>留言与勘误通道</strong> —— 仅在你主动提交反馈时处理你所填写的内容与联系方式。</li>
        </ul>
        <p>如需了解未来启用广告时的处理规则，请以本页面后续更新为准。</p>
      </section>`;

  const mainHtml = `      <article class="hero-card">
        <h1>隐私政策</h1>
        <p>本页说明「${escHtml(siteName)}」（<code class="about-prose-code">${escHtml(host)}</code>）在提供服务过程中如何处理与你有关系的数据。最后更新：<time datetime="${escHtml(updated)}">${escHtml(updated)}</time>。</p>
      </article>

      <section id="sec-summary" class="section-card">
        <h2>一、一页纸摘要</h2>
        <p>为避免冗长条款掩盖关键事实，先把结论放前面：</p>
        <ul class="about-prose-list">
          <li><strong>不需要注册，不收集账号。</strong>本站是纯静态站点，没有登录、没有个人中心、没有订单。</li>
          <li><strong>不要求你提供任何个人信息</strong>即可使用全部地图与图志功能。</li>
          <li><strong>没有自建的访问画像。</strong>页面统计采用无 Cookie 的聚合计数，不记录可定位到个人的标识。</li>
          <li><strong>广告由第三方联盟提供</strong>${enabled ? '，其 Cookie 由对方设置，规则见第四节' : '，当前未启用'}。</li>
          <li><strong>你随时可以清空本地存储</strong>，效果等同于清除浏览器对该站的数据。</li>
        </ul>
      </section>

      <section id="sec-collect" class="section-card">
        <h2>二、我们收集什么</h2>
        <h3 class="about-subhead">2.1 你主动提供的信息</h3>
        <p>仅在你主动使用「留言与勘误」通道时，我们会收到你填写的<strong>留言内容</strong>，以及你自愿填写的<strong>联系方式</strong>（如邮箱）。该信息仅用于回复勘误、核实数据出处与改进内容，不用于营销，不与其他数据合并建立画像。</p>
        <h3 class="about-subhead">2.2 自动产生的技术信息</h3>
        <p>与绝大多数网站一样，你所访问的服务器与 CDN 在完成请求时必然接触到：IP 地址、请求时间、请求的资源路径、浏览器类型（User-Agent）与来源页（Referer）。这些信息用于<strong>分发内容、缓存命中与抵御攻击</strong>，由 CDN 服务商按其安全策略短期留存，本站不另行落库、不做长期归档、不做跨站关联。</p>
        <h3 class="about-subhead">2.3 我们不收集的信息</h3>
        <ul class="about-prose-list">
          <li>不收集姓名、身份证、手机号、收货地址等身份信息。</li>
          <li>不请求也不使用定位权限、麦克风、摄像头；页面已通过 <code class="about-prose-code">Permissions-Policy</code> 响应头显式禁用这三项能力。</li>
          <li>不读取你的剪贴板、通讯录、其他网站的内容或浏览器历史。</li>
        </ul>
      </section>

      <section id="sec-cookie" class="section-card">
        <h2>三、Cookie 与本地存储</h2>
        <p>本站自身<strong>不设置任何用于跟踪或广告的 Cookie</strong>。为记住你的界面偏好，仅使用浏览器本地存储（localStorage），其数据只存在于你的设备上，不会随请求发送给服务器：</p>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>键名</th>
                <th>用途</th>
                <th>留存</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code class="about-prose-code">jiangshan-theme</code></td>
                <td>记住你选择的界面主题（明亮宣纸 / 竹影水墨 / 暗黑夜墨）</td>
                <td>直到你清除或更换</td>
              </tr>
              <tr>
                <td><code class="about-prose-code">atlas.ad.dismissed.v1</code></td>
                <td>记住你已关闭了哪些刊记位，使其不再出现</td>
                <td>直到你清除站点数据</td>
              </tr>
              <tr>
                <td><code class="about-prose-code">atlas.consent.v1</code></td>
                <td>记住你对广告与统计的同意选择</td>
                <td>${enabled ? '6 个月后重新询问' : '直到你清除站点数据'}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>清除方式：浏览器的「设置 → 隐私与安全 → 网站数据」中删除本站条目即可，等同于新访客状态。删除后不会影响地图功能的可用性。</p>
        ${enabled ? '<p>广告联盟在你设备上设置的 Cookie 属于<strong>第三方 Cookie</strong>，其名称、用途与有效期由联盟决定，请查阅第四节所列服务商的 Cookie 政策。</p>' : ''}
      </section>

${adsSectionHtml}

      <section id="sec-use" class="section-card">
        <h2>五、数据用途与共享</h2>
        <p>我们只在以下目的内处理数据，且遵循最小必要原则：</p>
        <ul class="about-prose-list">
          <li><strong>提供与保护服务</strong> —— 分发页面、缓存加速、识别并拦截恶意请求。</li>
          <li><strong>改进内容</strong> —— 依据聚合访问量与留言勘误修正数据错误、补充缺失内容。</li>
          <li><strong>覆盖运营成本</strong> —— ${enabled ? '通过第三方广告联盟展示刊记广告，见第四节。' : '当前不涉及广告。'}</li>
        </ul>
        <p><strong>不共享：</strong>除上述服务商与广告联盟在其自身政策范围内处理外，本站不向任何第三方出售、出租或交换你的信息。如因法律程序（司法或行政机关依法调取）必须提供，我们会在法律允许的范围内告知你。</p>
      </section>

      <section id="sec-rights" class="section-card">
        <h2>六、你的权利</h2>
        <p>由于本站不建立个人账号、不保存访问明细，多数情况下我们手上<strong>没有可以定位到你个人的数据</strong>。你仍可行使以下权利：</p>
        <ul class="about-prose-list">
          <li><strong>知情与查询</strong> —— 本页面即为完整说明；如需进一步确认某类处理，可来信询问。</li>
          <li><strong>删除</strong> —— 本地存储由你的浏览器保存，你可随时自行清除；留言内容可来信要求删除。</li>
          <li><strong>拒绝个性化广告</strong> —— 通过第四节所列服务商提供的 opt-out 入口，或在浏览器中限制第三方 Cookie。</li>
          <li><strong>数据可携与撤回同意</strong> —— 你不必同意任何广告处理即可使用地图的全部功能；撤回方式为清除本站站点数据。</li>
        </ul>
        <p>我们会在收到请求后 <strong>15 个工作日内</strong>答复。若你对答复不满意，可向所在地的相关监管机构投诉。</p>
      </section>

      <section id="sec-minors" class="section-card">
        <h2>七、未成年人</h2>
        <p>本站是面向公众的历史教育内容站点，欢迎学生在教师与家长指导下使用，但我们<strong>不面向不满 14 周岁的儿童单独提供可能涉及个人信息处理的服务</strong>。本站不设账号、不收集身份信息，因此一般不会接触到儿童的个人信息。若你是监护人，发现孩子在本站留过言并向我们提供了个人信息，请通过下方邮箱联系，我们会尽快删除。</p>
      </section>

      <section id="sec-change" class="section-card">
        <h2>八、政策变更</h2>
        <p>本政策可能随功能调整（例如启用新的广告形式、接入新的服务商）而更新。变更后会修改本页顶部的「最后更新」日期；涉及你权利的实质性变更，我们会在首页显著位置提示。本页不保留历史版本，如需核对过往表述，请查阅代码仓库的提交记录。</p>
      </section>

      <section id="sec-contact" class="section-card">
        <h2>九、联系方式</h2>
        <ul class="about-prose-list">
          <li><strong>隐私问题、数据删除请求</strong> —— ${mail}</li>
          <li><strong>广告问题（劫持、恶意创意、违规素材）</strong> —— ${mail}，我们会优先处理并在 24 小时内向广告联盟提报。</li>
          <li><strong>内容勘误</strong> —— 也可在<a href="${escHtml(`${BASE_URL}/`)}">交互舆图</a>的「留言与勘误」中提交。</li>
        </ul>
      </section>`;

  return {
    filename: 'privacy.html',
    canonicalUrl: `${BASE_URL}/topics/privacy.html`,
    pageTitle: `隐私政策 · ${BRAND_STR.zh}（数据收集、Cookie 与广告说明）`,
    pageDesc: `${BRAND_STR.zh}的隐私政策：本站不设账号、不收集身份信息；说明 Cookie 与本地存储用途、第三方广告联盟的数据处理方式，以及你清除数据与拒绝个性化广告的方法。`,
    keywords: [BRAND_STR.zh, '隐私政策', 'Cookie', '广告', '数据保护', 'Privacy Policy'],
    tocHeading: '本页目录',
    tocAriaLabel: '隐私政策目录',
    tocItems,
    mainHtml,
  };
}

function buildEnContent({ mapBase }) {
  const { enabled, liveSlots, providers } = adFacts();
  const mail = mailLink();
  const updated = BRAND.legal.privacyUpdated || '2026-12-13';
  const siteName = BRAND_STR.en;
  const host = BRAND.displayHost;

  const tocItems = [
    { id: 'sec-summary', label: '1. Summary' },
    { id: 'sec-collect', label: '2. What We Collect' },
    { id: 'sec-cookie', label: '3. Cookies & Storage' },
    { id: 'sec-ads', label: '4. Ads & Third Parties' },
    { id: 'sec-use', label: '5. Use & Sharing' },
    { id: 'sec-rights', label: '6. Your Rights' },
    { id: 'sec-minors', label: '7. Children' },
    { id: 'sec-change', label: '8. Changes' },
    { id: 'sec-contact', label: '9. Contact' },
  ];

  const slotListHtml = liveSlots.length
    ? `        <ul class="about-prose-list">
${liveSlots
  .map((s) => `          <li><code class="about-prose-code">${escHtml(s)}</code> — ${escHtml(SLOT_LABEL_EN[s] || 'Ad slot')}</li>`)
  .join('\n')}
        </ul>`
    : '        <p>No ad slot is currently enabled on this site.</p>';

  const adsSectionHtml = enabled
    ? `      <section id="sec-ads" class="section-card">
        <h2>4. Advertising &amp; Third-Party Services</h2>
        <p>This atlas is free and requires no account. Bandwidth, CDN and data-curation costs are covered by the <strong>colophon ad slots</strong> embedded in the pages. Those slots obey three design rules: explicit reserved height so the layout never shifts, a visible “刊记 / Colophon” label so ads are never mistaken for editorial content, and a close button whose choice is remembered on your device.</p>

        <h3 class="about-subhead">4.1 Ad slots currently enabled</h3>
${slotListHtml}

        <h3 class="about-subhead">4.2 Ad networks</h3>
        <p>Ads are served by the third-party networks listed below. Each acts as an independent <strong>data controller</strong> and may collect device information, coarse location (typically city level), browser language and page context to select and measure ads:</p>
${providerListHtml(providers, 'en')}
        <p>We do not sell your personal information to any of them, and we cannot inspect the individual cookies they set on your device. Please review each network's own privacy policy, and use its opt-out if you prefer non-personalised ads.</p>

        <h3 class="about-subhead">4.3 What we refuse to serve</h3>
        <ul class="about-prose-list">
          <li><strong>No pop-unders, hijacking redirects, or forced downloads.</strong> If you ever see an automatic redirect, a fake download prompt, or an overlay imitating a system dialog on this site, please report it to the address below — we treat it as a defect of the highest priority.</li>
          <li><strong>Embed mode (<code class="about-prose-code">?embed=1</code>) loads no advertising at all.</strong> This is hard-coded and cannot be switched off by the operator.</li>
          <li>Ad content is not endorsed by this site.</li>
        </ul>

        <h3 class="about-subhead">4.4 Other third-party services</h3>
        <ul class="about-prose-list">
          <li><strong>Cloudflare</strong> (CDN and security) — processes IP address and request headers to deliver content and mitigate attacks. See the <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer nofollow">Cloudflare Privacy Policy</a>.</li>
          <li><strong>Visit counting</strong> — cookie-free aggregate counters used to understand page popularity; no profiling.</li>
          <li><strong>Feedback channel</strong> — processes only what you choose to submit.</li>
        </ul>
      </section>`
    : `      <section id="sec-ads" class="section-card">
        <h2>4. Advertising &amp; Third-Party Services</h2>
        <p><strong>No advertising is currently enabled</strong> on this site. The colophon slot system exists in the page structure, but its global switch is off: no ad script is loaded and no information is sent to any ad network.</p>
        <h3 class="about-subhead">4.1 Other third-party services</h3>
        <ul class="about-prose-list">
          <li><strong>Cloudflare</strong> (CDN and security) — processes IP address and request headers to deliver content and mitigate attacks. See the <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer nofollow">Cloudflare Privacy Policy</a>.</li>
          <li><strong>Visit counting</strong> — cookie-free aggregate counters; no profiling.</li>
          <li><strong>Feedback channel</strong> — processes only what you choose to submit.</li>
        </ul>
      </section>`;

  const mainHtml = `      <article class="hero-card">
        <h1>Privacy Policy</h1>
        <p>How “${escHtml(siteName)}” (<code class="about-prose-code">${escHtml(host)}</code>) handles data relating to you. Last updated: <time datetime="${escHtml(updated)}">${escHtml(updated)}</time>.</p>
      </article>

      <section id="sec-summary" class="section-card">
        <h2>1. Summary</h2>
        <p>The short version, before the details:</p>
        <ul class="about-prose-list">
          <li><strong>No account, no sign-up.</strong> This is a static site: no login, no dashboard, no orders.</li>
          <li><strong>No personal information required</strong> to use any map or monograph.</li>
          <li><strong>No first-party behavioural profile.</strong> Visit counting is cookie-free and aggregate.</li>
          <li><strong>Ads, if enabled, come from third-party networks</strong>${enabled ? ' that set their own cookies — see section 4' : ' — currently disabled'}.</li>
          <li><strong>You can clear local storage at any time</strong>, equivalent to visiting as a new reader.</li>
        </ul>
      </section>

      <section id="sec-collect" class="section-card">
        <h2>2. What We Collect</h2>
        <h3 class="about-subhead">2.1 Information you provide</h3>
        <p>Only when you voluntarily use the feedback form do we receive your <strong>message</strong> and any <strong>contact detail</strong> you choose to include. That is used solely to reply, verify citations and improve content — never for marketing, never merged into a profile.</p>
        <h3 class="about-subhead">2.2 Technical information</h3>
        <p>As with almost every website, the server and CDN necessarily see the IP address, request time, requested path, User-Agent and Referer while serving a request. This is used to deliver, cache and defend the site. It is retained briefly under the CDN provider's security policy; we do not archive it, correlate it across sites, or build profiles from it.</p>
        <h3 class="about-subhead">2.3 What we never collect</h3>
        <ul class="about-prose-list">
          <li>No name, national ID, phone number or postal address.</li>
          <li>No geolocation, microphone or camera access; a <code class="about-prose-code">Permissions-Policy</code> header disables all three.</li>
          <li>No clipboard, contacts, history or other-site content.</li>
        </ul>
      </section>

      <section id="sec-cookie" class="section-card">
        <h2>3. Cookies &amp; Local Storage</h2>
        <p>This site sets <strong>no tracking or advertising cookies of its own</strong>. To remember your interface preferences it uses local storage only, which never leaves your device:</p>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Key</th><th>Purpose</th><th>Retention</th></tr>
            </thead>
            <tbody>
              <tr><td><code class="about-prose-code">jiangshan-theme</code></td><td>Remembers your chosen theme (paper / bamboo / night ink)</td><td>Until cleared or changed</td></tr>
              <tr><td><code class="about-prose-code">atlas.ad.dismissed.v1</code></td><td>Remembers which ad slots you closed</td><td>Until site data is cleared</td></tr>
              <tr><td><code class="about-prose-code">atlas.consent.v1</code></td><td>Remembers your consent choice for ads and analytics</td><td>${enabled ? 'Re-asked after 6 months' : 'Until site data is cleared'}</td></tr>
            </tbody>
          </table>
        </div>
        <p>To clear them, remove this site's data under your browser's privacy settings. Map functionality is unaffected.</p>
        ${enabled ? '<p>Cookies set by ad networks are <strong>third-party cookies</strong>; their names, purposes and lifetimes are determined by each network — see section 4.</p>' : ''}
      </section>

${adsSectionHtml}

      <section id="sec-use" class="section-card">
        <h2>5. Use &amp; Sharing</h2>
        <ul class="about-prose-list">
          <li><strong>Operate and protect the service</strong> — serve pages, cache, block malicious traffic.</li>
          <li><strong>Improve content</strong> — use aggregate traffic and reported errata to correct and expand data.</li>
          <li><strong>Cover running costs</strong> — ${enabled ? 'through third-party ad networks, see section 4.' : 'not applicable today.'}</li>
        </ul>
        <p><strong>No sharing:</strong> beyond the processors above acting under their own policies, we do not sell, rent or trade your information. Where compelled by a lawful request, we will disclose only what is required and, where permitted, tell you.</p>
      </section>

      <section id="sec-rights" class="section-card">
        <h2>6. Your Rights</h2>
        <p>Because there is no account and no visit log, in most cases we hold <strong>no data that identifies you</strong>. You may still:</p>
        <ul class="about-prose-list">
          <li><strong>Be informed</strong> — this page is the complete description; write to us for specifics.</li>
          <li><strong>Erase</strong> — local storage lives in your browser and is yours to clear; ask us to delete any feedback you sent.</li>
          <li><strong>Refuse personalised ads</strong> — use the networks' opt-outs below, or restrict third-party cookies in your browser.</li>
          <li><strong>Withdraw consent</strong> — you never need to consent to any ad processing; clearing site data withdraws it.</li>
        </ul>
        <p>We answer within <strong>15 business days</strong>. You may also complain to your local data-protection authority.</p>
      </section>

      <section id="sec-minors" class="section-card">
        <h2>7. Children</h2>
        <p>This is a public educational site about history; students are welcome to use it with a teacher or parent. We do not knowingly offer services involving children's personal data, and with no accounts and no identity collection we generally do not come into contact with it. Guardians who believe a child submitted personal information through the feedback form may ask us to delete it.</p>
      </section>

      <section id="sec-change" class="section-card">
        <h2>8. Changes</h2>
        <p>This policy may change as features change (for example, enabling new ad formats or adding a provider). Updates change the date at the top of this page; material changes affecting your rights are announced on the home page. Prior wording can be checked in the code repository's history.</p>
      </section>

      <section id="sec-contact" class="section-card">
        <h2>9. Contact</h2>
        <ul class="about-prose-list">
          <li><strong>Privacy questions and erasure requests</strong> — ${mail}</li>
          <li><strong>Ad problems (hijacks, malicious creatives)</strong> — ${mail}; we escalate to the network within 24 hours.</li>
          <li><strong>Content errata</strong> — use “Feedback &amp; Errata” in the <a href="${escHtml(`${BASE_URL}/`)}">interactive map</a>.</li>
        </ul>
      </section>`;

  return {
    filename: 'privacy-en.html',
    canonicalUrl: `${BASE_URL}/topics/privacy-en.html`,
    pageTitle: `Privacy Policy · ${BRAND_STR.en}`,
    pageDesc: `Privacy policy for ${BRAND_STR.en}: no accounts and no identity collection; how cookies, local storage and third-party ad networks are used, and how to clear data or opt out of personalised ads.`,
    keywords: [BRAND_STR.en, 'Privacy Policy', 'Cookies', 'Advertising', 'Data Protection'],
    tocHeading: 'Contents',
    tocAriaLabel: 'Page contents',
    tocItems,
    mainHtml,
  };
}

function buildPrivacyPage({ dynasties, assetHashes, lang = 'zh', mapBase = '../' }) {
  const content = lang === 'en' ? buildEnContent({ mapBase }) : buildZhContent({ mapBase });
  const alternateLinks = [
    { hreflang: 'zh-CN', href: `${BASE_URL}/topics/privacy.html` },
    { hreflang: 'en', href: `${BASE_URL}/topics/privacy-en.html` },
    { hreflang: 'x-default', href: `${BASE_URL}/topics/privacy.html` },
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: content.pageTitle,
    description: content.pageDesc,
    url: content.canonicalUrl,
    inLanguage: lang === 'en' ? 'en' : 'zh-CN',
    isPartOf: {
      '@type': 'WebSite',
      name: BRAND_STR.pairZh,
      url: `${BASE_URL}/`,
    },
    publisher: { '@type': 'Organization', name: BRAND_STR.pairZh, url: `${BASE_URL}/` },
    dateModified: BRAND.legal.privacyUpdated || '2026-12-13',
  };

  const shellClass = 'page-shell has-toc';
  const langSwitchHref = lang === 'en' ? 'privacy.html' : 'privacy-en.html';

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
  <div class="${shellClass}">
${renderTocSidebar(content.tocItems, '', { heading: content.tocHeading, ariaLabel: content.tocAriaLabel })}
    <main class="main-col">
${content.mainHtml}
${renderFooter(dynasties, { showDynastyChips: false, lang, mapBase })}
    </main>
  </div>
</body>
</html>
`;

  return { filename: content.filename, html };
}

module.exports = { buildPrivacyPage };
