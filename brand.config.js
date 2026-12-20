/**
 * 山河志 · 品牌配置中心（Single Source of Truth）
 * ---------------------------------------------------------------
 * 站名、域名、印章、法务声明等品牌字符串只在这里定义一次。
 *
 * 两个消费方：
 *   1. 浏览器运行期 —— <script src="brand.config.js"> 后读取 window.BRAND
 *   2. Node 构建期   —— require('./brand.config.js')（含 UMD 包装）
 *
 * 换名只需改这一个文件，然后重跑：
 *   node scripts/sync_version.js && node scripts/build_seo_topics.js
 *   python3 scripts/build_og_images.py
 *
 * 注意：legal.* 字段承载 GPL-3.0 的署名与来源声明义务，属于合规必需项，
 * 请勿删除或改写为「原创」字样。详见 README.md「数据来源与授权」。
 */
(function (root, factory) {
  'use strict';
  const BRAND = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = BRAND;
  } else {
    root.BRAND = BRAND;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BRAND = {
    /* ---------- 品牌标识 ---------- */
    name: {
      zh: '山河志',
      en: 'Chronicles of the Land',
      // 站名缩写（手机主屏图标、狭窄容器）
      short: { zh: '山河志', en: 'Shanhe' },
    },

    // 印章文字：建议 2–4 字，印章为竖排方形，超过 4 字会显得拥挤
    seal: { zh: '山河志', en: '山河' },

    // 副标题（印章右侧的小字）
    subtitle: {
      zh: '中国历史地图 · 公元前403年 → 今',
      en: 'Atlas of China · 403 BCE → Present',
    },

    // 分享卡 / 海报上的英文眉题
    kicker: { zh: '山河志 · 分享此刻', en: 'CHRONICLES OF THE LAND · SHARE THE MOMENT' },

    /* ---------- 域名与链接 ---------- */
    // 修改为你的正式域名后，所有 canonical / OG / sitemap 会随构建更新。
    // 构建期也可用环境变量覆盖：JIANGSHAN_BASE_URL=https://example.com
    // 注意：站点资源使用相对路径，应部署在域名根路径（如 https://map.c2b3.cc.cd/），
    //       若要放到子路径，需同时改 baseUrl 与 _headers。
    baseUrl: 'https://map.c2b3.cc.cd',
    // 无协议的主机 + 路径，用于卡片上的短链展示
    displayHost: 'map.c2b3.cc.cd',
    // 隐私政策的「最后更新」日期（ISO 格式）。改动隐私政策正文时同步更新，
    // privacy.html / privacy-en.html 的正文与 dateModified 都取这里。
    privacyUpdated: '2026-12-13',
    // 你的仓库地址（页面 Star 按钮、「关于」页指向这里）
    repoUrl: 'https://github.com/jiangjie714/his-map',

    // 埋点与反馈 Worker 的地址。留空则自动派生为 stats.<域名> / feedback.<域名>。
    //
    // ⚠️ 2026-12-17：statsEndpoint 曾留空，派生出的 stats.map.c2b3.cc.cd 实测 NXDOMAIN
    //    （该子域未配置 DNS），导致所有 beacon 静默失败、广告漏斗数据恒为 0。
    //
    //    现显式指向 stats.c2b3.cc.cd（workers/stats/wrangler.toml 已绑定该 custom domain）。
    //    为什么不直接用派生的 stats.map.c2b3.cc.cd：那是两级子域，
    //    Cloudflare 免费 Universal SSL 只覆盖 *.c2b3.cc.cd（一级子域），
    //    两级子域会 TLS 握手失败（实测 SSL alert 40），需付费 ACM 才能签出证书。
    //
    //    注意：该端点不随 displayHost 自动跟随。若将来更换域名，这里要手动同步，
    //    并同步 workers/stats/wrangler.toml 的 routes 与 src/index.js 的 ALLOWED_ORIGINS。
    statsEndpoint: 'https://stats.c2b3.cc.cd/e',
    feedbackEndpoint: '',

    // 联系邮箱（单点配置）。用于：
    //   · 反馈面板在线提交不可用时的兜底联系方式（复制/发信按钮）
    //   · 「关于」页勘误、贡献、权利人联系
    // 留空则反馈面板不渲染联系方式，文案自动降级为「稍后重试」。
    contactEmail: '57357806@qq.com',

    /* ---------- SEO 模板（占位符 {name} {subtitle}） ---------- */
    titleTemplate: '{name} · 中国历史地图时间轴（公元前2070年 → 今）',
    shortTitle: '{name} · 中国历史地图时间轴',
    ogTitle: '{name} · 中国历史地图时间轴（公元前2070年 → 今）',
    description:
      '{name}是一幅开源免费的中国历史交互地图时间轴，覆盖公元前2070年夏朝至今共22个历史时期，支持历代疆域、州郡政区、古今地名沿革与历史人物行踪可视化。',

    /* ---------- 视觉主题 ----------
     * 宣纸水墨：底色为宣纸，正文为墨色，点景为朱砂。
     * 修改后需同步 css/style.css 的同名变量（见 css/ 顶部 :root）。
     */
    theme: {
      paper: '#f5f1e8', // 宣纸
      ink: '#2b2622', // 浓墨
      inkSoft: '#5d554c', // 淡墨
      vermilion: '#b8432c', // 朱砂（印章、强调）
      gold: '#c6952b', // 赭石
    },

    /* ---------- 刊记（广告位）----------
     * 六个刊位的配置入口。优先级低于运行时填充函数 window.ATLAS_AD_FILL，
     * 高于空态。详见 docs/design/ad-slots.md。
     *
     * 启用/停用某个刊位：
     *   enabled: false  → 该刊位直接不渲染（连预留高度都不占）
     *   html: '<...>'   → 直接注入一段 HTML（如联盟广告的 <ins> 标签）
     *
     * 关闭行为由 js/ad_slot.js 统一管理，写入 localStorage，
     * 用户关闭后同一刊位在本设备不再出现。
     *
     * ⚠️ 同意闸门：html 里只要有内容，js/consent.js 就会在首访时弹"刊记广告说明"，
     *    用户同意前不会加载任何联盟脚本。全部留空则不会弹条、只显示"待刊"空态。
     *    这正是当前的默认状态 —— 拿到联盟代码后粘贴到这里即可。
     */
    ads: {
      // 全局开关：设为 false 可一次性关闭全站所有刊位（如审核期、活动期）
      enabled: true,

      /* 广告服务商名录：只用于隐私政策页（topics/privacy.html）的披露，
       * 不参与广告加载。换联盟时改这里，隐私政策会自动跟着变。 */
      providers: [
        {
          name: 'Adsterra',
          policyUrl: 'https://adsterra.com/privacy-policy-managed/',
          /* 这段是隐私政策页的法定披露，必须与实际启用的格式逐字对应。
           * 启用/停用任何格式后，这里和下面的 slots 要一起改 —— 少写就是漏披露。
           *
           * 当前启用：Native Banner（天内通栏）、固定尺寸 Banner 300×250（侧栏）、
           *          Social Bar（页面边缘悬浮，全站）
           * 当前停用：Popunder（新窗口弹窗）、Interstitial（插页）、Smartlink、Anti-Adblock
           *
           * Social Bar 特别说明：它是贴在页面边缘的小气泡/横条，会随页面滚动常驻，
           * 但不遮挡地图正文、不弹新窗口。GDPR/ePrivacy 与《个人信息保护法》下
           * 它同样属于需要事前同意的广告投放，所以它跟其他格式一样受同意闸门约束。 */
          note: {
            zh: '广告位填充。本站启用其原生横幅、固定尺寸横幅与社交条（Social Bar，页面边缘悬浮）；不启用弹窗（Popunder）、插页（Interstitial）、Smartlink 与 Anti-Adblock',
            en: 'Ad fill. Native banners, fixed-size display banners and Social Bar (edge-anchored floating unit) are used; pop-unders, interstitials, Smartlinks and Anti-Adblock are disabled',
          },
        },
      ],

      slots: {
        /* 天内通栏：整页顶部。
         * 用 Adsterra Native Banner（广告位 NativeBanner_1 / ID 32826222），
         * 是它家唯一响应式的格式，4:1 布局 + 系统字体大小/颜色继承（Inherit）。
         *
         * ⚠️ 一个 Native Banner 只能在页面里出现一次：官方帮助中心写明
         *    "在同一页中多次使用相同的代码片段可能会导致代码冲突"，
         *    且 Adsterra 后台限制「同一站点每种格式只能建一个」，
         *    额外代码须由客服开通（官方说法最多追加 2 个）。
         *    所以下面的 rail 保持空态，等拿到第二个代码再填。
         *
         * ⚠️ data-cfasync="false" 是 Adsterra 官方要求，缺了 Cloudflare
         *    RocketLoader 会改写脚本，导致曝光不计。consent.inject 会自动补，
         *    这里照抄官方代码以备人工核对。
         */
        headline: {
          enabled: true,
          format: 'native',
          html:
            '<script async fetchpriority="high" data-cfasync="false" src="https://bauval.org/21/7a35aeb6d5a8f88ddc18716ec3076950"><\/script>' +
            '<div id="container-7a35aeb6d5a8f88ddc18716ec3076950"></div>',
        },
        /* 侧栏方牌：编年栏内、「重大事件」列表之后。
         *
         * 用 Adsterra 固定尺寸 Display Banner 300×250（广告位 300x250_1 / ID 32827716）。
         * 选这个尺寸是实测出来的，不是拍的：.ad-slot--rail 在 1440px 视口下
         * 实际占位 296×236px，与 300×250 只差 4px 宽、14px 高，是六个可选尺寸里
         * 唯一能填满且不溢出的。
         *
         * ⚠️ Display Banner 与 Native Banner 相反，它**不响应式**：六种固定尺寸
         *    （468x60 / 300x250 / 160x300 / 160x600 / 320x50 / 728x90），
         *    给定尺寸就锁死。所以 rail 在窄屏（<960px）由 CSS 直接 display:none，
         *    避免 300px 宽的 iframe 撑破移动端版面。
         *
         * ⚠️ 代码是两段：atOptions 内联脚本 + 外链脚本。atOptions 必须**先于**
         *    外链执行，否则 bauval.org 的脚本读不到 key 就什么都不渲染。
         *    consent.inject 会按原顺序替换 script 节点，所以这里保持官方顺序即可。
         *    atOptions 是内联脚本，绝不能加 data-cfasync（那是给外链用的）。 */
        rail: {
          enabled: true,
          format: 'rail',
          html:
            '<script>' +
            "atOptions={'key':'800ba8dfab401587b455f407a8d73ad2','format':'iframe','height':250,'width':300,'params':{}};" +
            '<\/script>' +
            '<script data-cfasync="false" src="https://bauval.org/22/800ba8dfab401587b455f407a8d73ad2"><\/script>',
        },
        // 地脚书耳：时间轴右端窄竖条，76px 宽，联盟无对应尺寸，建议只放站内推广
        ear: { enabled: false, format: 'ear', html: '' },

        /* 专题页 · 文内刊记（topics/*.html 正文段落之间，96px 高）。
         *
         * ⚠️ 2026-12-17：此位此前在 slots 里**完全缺失**。ad_slot.js 的
         *    slotConfig() 取不到配置就返回 null，刊位一路走到"优先级 D 空态"。
         *    实测产物中 topic-colophon 有 351 个、topic-inline 有 323 个
         *    （28 个单 section 页按 layout.js 设计跳过文内位），
         *    合计 674 个刊位全部空转。
         *
         * ✅ 2026-12-20 启用，用 Adsterra Native Banner。
         *    原判断作废 —— 当时写的是「三个格式都已被首页占用，无物料可用」，
         *    这个结论把「每页一次」误读成了「每站一次」：
         *      · Adsterra 的冲突约束作用于**同一个 HTML 文档**。专题页是独立
         *        文档，上面只有 topic-colophon 一个 Display Banner，Native
         *        Banner（首页 headline 用的那个 key）从未在专题页出现过，
         *        因此本页放它不构成冲突，也不需要向客服申请第二个代码。
         *      · 原判断还说「96px 横条与 300×250 不匹配，硬塞留白 154px」——
         *        那也是拿 Display Banner 去套。Native Banner 是 Adsterra 唯一
         *        响应式的格式（4:1），宽度跟着容器走，96px 只是一个下限，
         *        容器会被撑到自然高度，不存在留白 154px。
         *
         *    ⚠️ 高度：正文列在 1440 视口约 660px 宽，4:1 → 约 165px，
         *       比 96px 预留高约 70px，会带来一次文内 CLS。目前无法在家宽
         *       环境实测真实高度（机房 IP 被 403），先按 96px 预留上线，
         *       拿到真实填充高度后再定 min-height，避免空态先占一大片。
         *
         *    ⚠️ 未填充时由 ad_slot.js 的 4 秒兜底换成 ads.houseAd 站内推广，
         *       不会留下空白横带（同 headline 的处理）。
         *
         * ⚠️ data-cfasync="false" 必须保留，且 div 的 id 要与 key 完全一致。 */
        'topic-inline': {
          enabled: true,
          format: 'inline',
          /* 未填充时由本页「关联图志」的链接生成「相关专题」横带，
           * 而不是全局 houseAd —— 此位宽 912px，通用三链接铺不满（见 ad_slot.js
           * 的 contextualHtml 注释）。 */
          contextual: true,
          html:
            '<script async fetchpriority="high" data-cfasync="false" src="https://bauval.org/21/7a35aeb6d5a8f88ddc18716ec3076950"><\/script>' +
            '<div id="container-7a35aeb6d5a8f88ddc18716ec3076950"></div>',
        },

        /* 专题页 · 卷末牌记（topics/*.html 页脚之前，240px 高）。
         *
         * 2026-12-17 补上：此位此前同样缺失，是 702 个空转刊位里最大的一个。
         * 卷末牌记是全站最大的展示位（240px），必须用上。
         *
         * 物料来源：复用 rail 的 Display Banner 300×250（广告位 300x250_1 /
         * ID 32827716）。三点依据：
         *   1. Adsterra 的「一个页面只能出现一次」约束作用于同一 HTML 文档。
         *      专题页没有 headline / rail 位（首页以 ?embed=1 嵌在 iframe 里，
         *      且 embed 模式下广告整体关停），所以本页是该 key 的唯一使用者。
         *   2. 预留高度 240px，实际撑到 264px（250 素材 + 12 body padding +
         *      2 边框），差 24px。槽位在正文最末、下方只有页脚，CLS 可忽略。
         *      ⚠️ 原注释写"只差 10px"，且断言"两侧留白由居中布局吃掉，
         *      视觉上读作牌记居中"—— 2026-12-17 截图实测推翻：外框当时没有
         *      宽度约束，被拉成 880×264，素材居中只占 300px，左右各空 290px，
         *      「刊记」标签和 × 被推到画面最两端，读者看到的是一条空横带里
         *      孤零零一块广告。已在 topics/assets/topics.css 里把外框收到
         *      min(314px, 100%) 并居中，详见 docs/商业化改造方案-v1.md C.7 §5。
         *   3. 不需要向 Adsterra 申请额外代码，即时生效。
         *
         * ⚠️ 代码顺序不能调：atOptions 必须先于外链脚本执行，否则 bauval.org
         *    的脚本读不到 key 就什么都不渲染。 */
        'topic-colophon': {
          enabled: true,
          format: 'colophon',
          html:
            '<script>' +
            "atOptions={'key':'800ba8dfab401587b455f407a8d73ad2','format':'iframe','height':250,'width':300,'params':{}};" +
            '<\/script>' +
            '<script data-cfasync="false" src="https://bauval.org/22/800ba8dfab401587b455f407a8d73ad2"><\/script>',
        },
        /* 浮层刊记：地图详情卡打开时出现（360x104，用原生横幅自适应）。
         *
         * ⚠️ 2026-12-17 关闭：此位 enabled 曾为 true 但 html 为空。ad_slot.js 在
         *    「已启用但无物料」时不会静默隐藏，而是渲染「待刊」空态占位 ——
         *    等于在详情卡下方固定露出一块写着"待刊"的空白框，属于坏库存展示。
         *    拿到第二个原生横幅代码后再改回 true 并填入 html。
         *    （Adsterra 单站每种格式仅一个代码，需客服开通追加，见文件上方注释。） */
        sheet: { enabled: false, format: 'sheet', html: '' },

        /* 社交条：Social Bar（广告位 SocialBar_1 / ID 32827715）。
         *
         * 它不是版面料位，而是贴在视口边缘的小气泡，随滚动常驻，自己定位自己。
         * 所以它**不参与 grid 布局、不占高度、不需要预留 CLS 空间** ——
         * ad_slot.js 会把它挂到 body 末尾，而不是塞进某个 .ad-slot-body。
         *
         * ⚠️ 官方要求放在 </body> 之前，且一个页面只加载一次。
         *    这里由 ad_slot.js 用独立的一次性标记保证只注入一次。
         *
         * ⚠️ 它是全站性的：首页加载后，351 个专题页（topics/*.html）里
         *    嵌入的是同一份 index.html 的 ?embed=1 视图，但 embed 模式下
         *    isAdsOn() 返回 false，Social Bar 不会跟着进 iframe。
         *    专题页自己的 <head> 里若有独立加载逻辑，另行处理。 */
        social: {
          enabled: true,
          format: 'social',
          html: '<script data-cfasync="false" src="https://bauval.org/14/1f5d7827333ae4301f0a457c4a2d9cb9"><\/script>',
        },
      },

      /* ---------- 填充失败兜底：站内推广 ----------
       * 广告脚本返回 200 **不等于**填充成功。联盟可能：
       *   · 无库存 → 返回空响应（实测：curl 默认 UA 拿到 200 + 0 字节）
       *   · 反无效流量 → 403（实测：机房 IP 142.249.39.128 被拒，
       *     家宽 IP 111.201.197.201 正常返回 55 KB 脚本）
       *   · 被读者的拦截插件挡掉
       *
       * 这几种情况下 .ad-slot-body 里只剩一个空容器，而刊位已经挂上
       * has-content，读者看到的是一条空白横带加一个 × 按钮 —— 比不放广告更糟，
       * 因为它既占了版面又什么也没给。
       *
       * 所以 js/ad_slot.js 注入后轮询最多 4 秒；确认里面没长出东西时改用下面
       * 这段本站推广（不涉及第三方、不需同意、不计曝光），把空出来的版心换成
       * 站内内链入口。没配这段就整槽移除，版面还给地图。
       *
       * 换内容只改这里。行内样式是刻意的：这段要能独立渲染，不依赖
       * css/style.css 的类名，否则专题页（topics/assets/）少样式时会塌。 */
      houseAd: {
        enabled: true,
        html:
          '<div style="display:flex;align-items:center;justify-content:center;padding:8px 12px;box-sizing:border-box;line-height:1.4">' +
          '<div style="text-align:center">' +
          '<div style="font-size:10px;letter-spacing:0.2em;color:#8a7f74">本站专题</div>' +
          '<div style="margin-top:5px;font-size:12.5px;white-space:nowrap">' +
          '<a href="/topics/persons" style="color:#2b2622;text-decoration:none;border-bottom:1px solid rgba(36,29,23,0.28);padding-bottom:1px">历代人物</a>' +
          '<span style="color:rgba(36,29,23,0.28);margin:0 7px">·</span>' +
          '<a href="/topics/places" style="color:#2b2622;text-decoration:none;border-bottom:1px solid rgba(36,29,23,0.28);padding-bottom:1px">地名索引</a>' +
          '<span style="color:rgba(36,29,23,0.28);margin:0 7px">·</span>' +
          '<a href="/topics/about" style="color:#2b2622;text-decoration:none;border-bottom:1px solid rgba(36,29,23,0.28);padding-bottom:1px">关于本站</a>' +
          '</div></div></div>',
      },
    },

    /* ---------- 法务（GPL-3.0 必需项，勿删） ---------- */
    legal: {
      license: 'GPL-3.0',
      upstreamName: '江山时序 Jiangshan Atlas',
      upstreamRepo: 'https://github.com/DeanChensj/jiangshan-map',
      upstreamSite: 'https://deanchen.me/jiangshan-map/',
      copyright: 'Copyright © 2026 DeanChensj',
      // 页脚/关于页的衍生项目声明（GPL 允许改品牌，但须标明来源）
      derivativeNotice: '本站基于开源项目《江山时序》二次开发，遵循 GPL-3.0 协议。',
    },
  };

  /* ---------- 便捷取值 ---------- */

  /** 用品牌名填充模板中的 {name} / {subtitle} */
  BRAND.fill = function (tpl, locale) {
    const lang = locale === 'en' ? 'en' : 'zh';
    return String(tpl == null ? '' : tpl)
      .replace(/\{name\}/g, BRAND.name[lang])
      .replace(/\{subtitle\}/g, BRAND.subtitle[lang]);
  };

  /** 按语言取一个双语字段 */
  BRAND.pick = function (pair, locale) {
    if (!pair) return '';
    if (typeof pair === 'string') return pair;
    return locale === 'en' ? pair.en : pair.zh;
  };

  return BRAND;
});
