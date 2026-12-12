#!/usr/bin/env node
/**
 * Assemble the publishable payload for the `jiangshan-atlas-mcp` npm package.
 *
 * The MCP server in the repo root resolves its data relative to `scripts/`, e.g.
 *   - `js/*.js`                 (map data, lore, snapshots, controller scripts)
 *   - `data/sources/*.json`     (journey citations)
 *   - `scripts/sync_version.js` (controller script manifest)
 *
 * Because the published tarball cannot reach outside itself, we mirror exactly
 * that directory layout into `dist/` so the server code runs unchanged.
 *
 * Usage:
 *   node scripts/sync_payload.js          # rebuild dist/
 *   node scripts/sync_payload.js --check  # verify dist/ matches the source tree
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PKG_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(PKG_ROOT, '..', '..');
const DIST = path.join(PKG_ROOT, 'dist');

const FILES = [
  // 品牌配置：mcp_server.js 用 require(path.join(ROOT, 'brand.config.js')) 读取
  // baseUrl 等站点常量（沙箱 location、深链前缀都由此派生），
  // ROOT 在 dist/ 下解析为 dist/ 本身，所以它必须落在 dist/ 根，不能放子目录。
  'brand.config.js',
  // entry points & their local requires
  'scripts/mcp_server.js',
  'scripts/sync_version.js',
  'scripts/journey_sources.js',
  // geo / lore / snapshot / i18n payload read by createMcpRuntime()
  'js/china_geo_data.js',
  'js/atlas_boot.js',
  'js/atlas_snapshots.js',
  'js/map_data.js',
  'js/lore_core.js',
  'js/lore_detail.js',
  'js/event_pinyin.js',
  'js/i18n_dict.js',
  'js/zh_hant.js',
  // controller scripts listed in CONTROLLER_SCRIPTS
  'js/app.js',
  'js/atlas_person.js',
  'js/atlas_genealogy.js',
  'js/atlas_search.js',
  'js/atlas_api.js',
  'js/atlas_quiz.js',
  'js/atlas_narrator.js',
  'js/atlas_feedback.js',
  'js/atlas_annotate.js',
  // citation data for opt-in inspect exports
  'data/sources/works.json',
  'data/sources/journeys.json',
];

const digest = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function listTargets() {
  // Guard against drift: if CONTROLLER_SCRIPTS grows, fail loudly instead of shipping a broken package.
  const { CONTROLLER_SCRIPTS } = require(path.join(REPO_ROOT, 'scripts', 'sync_version.js'));
  const missing = CONTROLLER_SCRIPTS.filter((rel) => !FILES.includes(rel));
  if (missing.length) {
    throw new Error(
      `sync_payload: new controller scripts are not packed: ${missing.join(', ')}\n` +
        'Add them to FILES in packages/mcp/scripts/sync_payload.js.'
    );
  }
  return FILES;
}

function sync() {
  fs.rmSync(DIST, { recursive: true, force: true });
  let total = 0;
  for (const rel of listTargets()) {
    const from = path.join(REPO_ROOT, rel);
    const to = path.join(DIST, rel);
    if (!fs.existsSync(from)) throw new Error(`sync_payload: missing source file ${rel}`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    total += fs.statSync(to).size;
  }
  const mb = (total / 1024 / 1024).toFixed(1);
  console.log(`sync_payload: copied ${FILES.length} files (${mb} MB) into dist/`);
}

function check() {
  let stale = [];
  for (const rel of listTargets()) {
    const from = path.join(REPO_ROOT, rel);
    const to = path.join(DIST, rel);
    if (!fs.existsSync(to)) {
      stale.push(`${rel} (missing)`);
      continue;
    }
    if (digest(from) !== digest(to)) stale.push(`${rel} (content differs)`);
  }
  if (stale.length) {
    console.error(`sync_payload --check: dist/ is out of date:\n  ${stale.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`sync_payload --check: dist/ is up to date (${FILES.length} files)`);
}

if (require.main === module) {
  if (process.argv.includes('--check')) check();
  else sync();
}

module.exports = { FILES, sync, check };
