'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const BRAND = require(path.join(ROOT, 'brand.config.js'));
const JS_DIR = path.join(ROOT, 'js');
const TOPICS_DIR = path.join(ROOT, 'topics');
const TOPICS_ASSETS_DIR = path.join(TOPICS_DIR, 'assets');
const DATA_TOPICS_DIR = path.join(ROOT, 'data', 'topics');
const SOURCES_DIR = path.join(ROOT, 'data', 'sources');
// Canonical origin for generated canonical/OG links, sitemap and embeds.
// 默认取自 brand.config.js 的 baseUrl，改域名只需改品牌配置。
// 构建期仍可用 JIANGSHAN_BASE_URL 覆盖（如预览部署到 Cloudflare Pages 临时域名）。
const BASE_URL = (process.env.JIANGSHAN_BASE_URL || BRAND.baseUrl).replace(/\/+$/, '');
// Date of the last data/content revision (not the build date). Bump this when
// curated history data changes so sitemap lastmod stays meaningful to crawlers.
const LASTMOD = '2026-12-11';
// Figures with at least 3 curated life events get a standalone, indexable page.
// Every such profile also carries a 90+ character biography, so the generated
// monograph has enough unique content to avoid thin-page quality signals.
const PERSON_MONOG_MIN_EVENTS = 3;

function isStandalonePersonMonograph(p) {
  return Boolean(
    p && !p.isStory && !p.journeyKey && (p.isRelic || (p.evCount || 0) >= PERSON_MONOG_MIN_EVENTS)
  );
}

function shortSha256(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);
}

function computeTopicAssetHashes() {
  const cssPath = path.join(TOPICS_ASSETS_DIR, 'topics.css');
  const jsPath = path.join(TOPICS_ASSETS_DIR, 'topics.js');
  const hantPath = path.join(JS_DIR, 'zh_hant.js');
  const adPath = path.join(TOPICS_ASSETS_DIR, 'ad_slot.js');
  const consentPath = path.join(TOPICS_ASSETS_DIR, 'consent.js');
  const titleGuardPath = path.join(TOPICS_ASSETS_DIR, 'title_guard.js');
  const brandPath = path.join(ROOT, 'brand.config.js');
  const has = (p) => (fs.existsSync(p) ? shortSha256(p) : '1');
  return {
    cssHash: shortSha256(cssPath),
    jsHash: shortSha256(jsPath),
    hantHash: shortSha256(hantPath),
    adHash: has(adPath),
    // 同意管理运行时：与 ad_slot.js 同目录同步，未同步时回落到 '1' 而非构建失败
    consentHash: has(consentPath),
    // 标题守卫：防第三方创意改写 document.title，须先于 consent/ad_slot 执行
    titleGuardHash: has(titleGuardPath),
    // 与主站 index.html 的 brand.config.js?v= 保持一致（两者都按内容 sha256 前 8 位）
    brandHash: has(brandPath),
  };
}

// 品牌取值汇总：专题页模板统一从这里取，避免 300+ 页面各写一遍站名。
const BRAND_STR = {
  zh: BRAND.name.zh,
  en: BRAND.name.en,
  sealZh: BRAND.seal.zh,
  sealEn: BRAND.seal.en,
  displayHost: BRAND.displayHost,
  repoUrl: BRAND.repoUrl,
  // 页脚/结构化数据里的「站名（英文名）」写法
  pair: `${BRAND.name.zh} (${BRAND.name.en})`,
  pairZh: `${BRAND.name.zh} · ${BRAND.name.en}`,
};

module.exports = {
  ROOT,
  JS_DIR,
  TOPICS_DIR,
  TOPICS_ASSETS_DIR,
  DATA_TOPICS_DIR,
  SOURCES_DIR,
  BASE_URL,
  BRAND,
  BRAND_STR,
  LASTMOD,
  PERSON_MONOG_MIN_EVENTS,
  isStandalonePersonMonograph,
  shortSha256,
  computeTopicAssetHashes,
};
