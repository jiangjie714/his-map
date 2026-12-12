#!/usr/bin/env node
/**
 * 品牌同步器 —— 把 brand.config.js 的站名/域名/文案落到静态文件里。
 *
 * 为什么需要它：index.html 的 <title>、meta、JSON-LD、印章文字都是静态字符串，
 * 浏览器运行期读配置已经来不及（SEO 爬虫看到的就是静态 HTML）。所以构建期
 * 用本脚本按配置批量重写，之后再由 sync_version.js 打上版本哈希。
 *
 * 幂等：以「上一版品牌名」为查找键做替换，重复执行不会叠加或破坏。
 * 品牌名来源优先级：brand.config.js → 上次写入记录（.brand-state.json）。
 *
 * 用法：
 *   node scripts/sync_brand.js           # 按 brand.config.js 重写静态文件
 *   node scripts/sync_brand.js --check   # 只检查是否已同步（CI 用）
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BRAND = require(path.join(ROOT, 'brand.config.js'));
const STATE_FILE = path.join(ROOT, '.brand-state.json');

// 上一次同步时使用的品牌值。首次运行时从 git 或硬编码默认值推断。
const LEGACY = {
  zh: '江山时序',
  en: 'Jiangshan Atlas',
  sealZh: '江山时序',
  sealEn: '江山时序',
  baseUrl: 'https://deanchen.me/jiangshan-map',
  displayHost: 'deanchen.me/jiangshan-map',
  repoUrl: 'https://github.com/DeanChensj/jiangshan-map',
};

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch (_) {
    return { ...LEGACY };
  }
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function replaceAll(haystack, needle, replacement) {
  if (!needle || needle === replacement) return haystack;
  return haystack.split(needle).join(replacement);
}

/** 递归替换一个字符串里的全部旧品牌值 */
function rebrand(text, prev) {
  let out = text;
  // 顺序有讲究：先换更长的（含路径的域名），否则会被短串破坏
  out = replaceAll(out, prev.baseUrl, BRAND.baseUrl);
  out = replaceAll(out, prev.displayHost, BRAND.displayHost);
  out = replaceAll(out, prev.repoUrl, BRAND.repoUrl);
  out = replaceAll(out, prev.sealZh, BRAND.seal.zh);
  out = replaceAll(out, prev.zh, BRAND.name.zh);
  out = replaceAll(out, prev.en, BRAND.name.en);
  return out;
}

/* ------------------------------------------------------------------ */
/* 各文件的具体处理                                                    */
/* ------------------------------------------------------------------ */

const TARGETS = [
  'index.html',
  'manifest.webmanifest',
  'llms.txt',
  'robots.txt',
  'sitemap.xml',
];

function transformIndexHtml(html, prev) {
  let out = rebrand(html, prev);

  // 标题/meta 需要按模板重建，保证 {name} 占位语义
  out = out.replace(
    /<title>[^<]*<\/title>/,
    `<title>${BRAND.fill(BRAND.titleTemplate)}</title>`
  );
  out = out.replace(
    /(<meta property="og:site_name" content=")[^"]*(")/,
    `$1${BRAND.fill(BRAND.shortTitle)}$2`
  );
  out = out.replace(
    /(<meta property="og:title" id="og-title" content=")[^"]*(")/,
    `$1${BRAND.fill(BRAND.ogTitle)}$2`
  );
  out = out.replace(
    /(<meta name="twitter:title" id="tw-title" content=")[^"]*(")/,
    `$1${BRAND.fill(BRAND.ogTitle)}$2`
  );
  out = out.replace(
    /(<meta property="og:image:alt" content=")[^"]*(")/,
    `$1${BRAND.fill('{name} · 中国历史地图时间轴预览')}$2`
  );
  out = out.replace(
    /(<meta name="apple-mobile-web-app-title" content=")[^"]*(")/,
    `$1${BRAND.name.short.zh}$2`
  );
  out = out.replace(
    /(<meta name="description" content=")[^"]*(")/,
    `$1${BRAND.fill(BRAND.description)}$2`
  );
  // 关键词首项替换为新站名
  out = out.replace(
    /(<meta name="keywords" content=")[^,]*/,
    `$1${BRAND.name.zh}`
  );
  return out;
}

function transformManifest(json, prev) {
  let text = rebrand(json, prev);
  const data = JSON.parse(text);
  data.name = `${BRAND.name.zh} · ${BRAND.name.en}`;
  data.short_name = BRAND.name.short.zh;
  data.background_color = BRAND.theme.paper;
  data.theme_color = BRAND.theme.paper;
  return `${JSON.stringify(data, null, 2)}\n`;
}

/* ------------------------------------------------------------------ */

/**
 * sitemap 的首页两条（zh / en）写在文件头部、由人工维护，主题页 URL 由
 * build_seo_topics 注入。这里只把前两条 <loc> 对齐到当前 baseUrl，
 * 顺带把任何遗留的旧 origin 一并改写，避免 sitemap 混入其他域名。
 */
function transformSitemap(xml, prev) {
  let out = xml;
  // 上一轮的 origin 与上游站点 origin 都不应出现在自己的 sitemap 里
  if (prev.baseUrl && prev.baseUrl !== BRAND.baseUrl) {
    out = out.split(prev.baseUrl).join(BRAND.baseUrl);
  }
  out = out.split(BRAND.legal.upstreamSite.replace(/\/+$/, '')).join(BRAND.baseUrl);

  // 依次改写前两条 <loc>：首页与英文首页
  const homelocs = [`${BRAND.baseUrl}/`, `${BRAND.baseUrl}/?lang=en`];
  let idx = 0;
  out = out.replace(/<loc>[^<]*<\/loc>/g, (match) => {
    if (idx >= homelocs.length) return match;
    const next = `<loc>${homelocs[idx]}</loc>`;
    idx += 1;
    return next;
  });
  return out;
}

function build() {
  const prev = readState();
  const results = [];

  for (const rel of TARGETS) {
    if (!fs.existsSync(path.join(ROOT, rel))) continue;
    const before = read(rel);
    let after;
    if (rel === 'index.html') after = transformIndexHtml(before, prev);
    else if (rel === 'manifest.webmanifest') after = transformManifest(before, prev);
    else if (rel === 'sitemap.xml') after = transformSitemap(before, prev);
    else after = rebrand(before, prev);
    results.push({ rel, before, after });
  }

  // i18n 字典里的品牌键
  const i18nRel = 'js/i18n_dict.js';
  const i18nBefore = read(i18nRel);
  const i18nAfter = rebrand(i18nBefore, prev).replace(
    /"brand_seal":\s*"[^"]*"/,
    `"brand_seal": "${BRAND.seal.zh}"`
  ).replace(
    /"brand_sub":\s*"[^"]*"/,
    `"brand_sub": "${BRAND.subtitle.en}"`
  );
  results.push({ rel: i18nRel, before: i18nBefore, after: i18nAfter });

  return results;
}

function main() {
  const checkOnly = process.argv.includes('--check');
  const results = build();
  const stale = results.filter((r) => r.before !== r.after);

  if (checkOnly) {
    if (stale.length) {
      console.error(
        `sync_brand --check: ${stale.length} file(s) out of sync with brand.config.js:\n  ` +
          stale.map((r) => r.rel).join('\n  ')
      );
      process.exit(1);
    }
    console.log('sync_brand --check: all brand strings up to date');
    return;
  }

  for (const r of stale) {
    fs.writeFileSync(path.join(ROOT, r.rel), r.after);
    console.log(`sync_brand: updated ${r.rel}`);
  }
  if (!stale.length) console.log('sync_brand: nothing to change');

  // 记录本次使用的品牌值，供下次幂等替换
  fs.writeFileSync(
    STATE_FILE,
    `${JSON.stringify(
      {
        zh: BRAND.name.zh,
        en: BRAND.name.en,
        sealZh: BRAND.seal.zh,
        sealEn: BRAND.seal.en,
        baseUrl: BRAND.baseUrl,
        displayHost: BRAND.displayHost,
        repoUrl: BRAND.repoUrl,
      },
      null,
      2
    )}\n`
  );
}

if (require.main === module) main();

module.exports = { build, rebrand, BRAND };
