#!/usr/bin/env node
/**
 * Cloudflare Pages 部署组装器 for 山河志
 * ---------------------------------------------------------------
 * 为什么需要这个脚本，而不是直接 `wrangler pages deploy .`：
 *
 *   `data/atlas/` 里有 37MB 的源 GeoJSON，其中 `prefectures`（郡/州/府）
 *   图层源自 CHGIS V6 + Hartwell，授权条款明确「禁止互联网分发」。
 *   直接部署仓库根目录会把这些源文件一并上传到公网。
 *
 *   实测当前线上并未暴露 data/（访问返回的是 SPA fallback 的 index.html），
 *   说明历史部署用的是白名单组装。本脚本把这个白名单显式化、可审计、
 *   可重复执行，避免以后某次「图省事」的 `deploy .` 造成不可逆的合规事故。
 *
 * 与 scripts/build_commercial.js 的区别：
 *   build_commercial.js 会调用 stripPrefectures() 剔除受限几何，产出商用版；
 *   本脚本**不做任何数据裁剪**，只负责「哪些文件可以上传」。
 *   二者白名单基本相同，唯一差异是本脚本包含 LICENSE（线上实测存在）。
 *
 * 用法：
 *   node scripts/deploy_pages.js --dry-run   # 只组装并校验清单，不部署
 *   node scripts/deploy_pages.js             # 组装 + 部署到生产
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.deploy-tmp');
const PROJECT = 'shanhe-atlas';

// 允许上传的顶层文件。任何新增运行时文件都要加到这里，否则线上会 404。
const COPY_FILES = [
  'index.html',
  'brand.config.js',
  'manifest.webmanifest',
  'robots.txt',
  'ads.txt',
  'llms.txt',
  'sitemap.xml',
  '_headers',
  'LICENSE',
];

// 允许上传的目录。
const COPY_DIRS = ['css', 'js', 'assets', 'topics', 'geojson'];

// 绝不外传的目录：受限源数据、构建脚本、Worker 源码、文档与版本库元数据。
const FORBIDDEN_DIRS = ['data', 'docs', 'scripts', 'workers', 'skills', 'packages', '.git', '.github', 'node_modules'];
// 绝不外传的顶层文件。
const FORBIDDEN_FILES = ['package.json', 'package-lock.json', 'Dockerfile', 'docker-compose.yml', 'CONTRIBUTING.md', 'CONTRIBUTING_ZH.md'];

function copyFile(rel) {
  const src = path.join(ROOT, rel);
  if (!fs.existsSync(src)) return false;
  const dest = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

function copyDir(rel) {
  const srcDir = path.join(ROOT, rel);
  if (!fs.existsSync(srcDir)) return 0;
  let count = 0;
  const walk = (from, to) => {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      const s = path.join(from, entry.name);
      const d = path.join(to, entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(d, { recursive: true });
        walk(s, d);
      } else if (entry.isFile()) {
        fs.mkdirSync(path.dirname(d), { recursive: true });
        fs.copyFileSync(s, d);
        count++;
      }
    }
  };
  walk(srcDir, path.join(OUT, rel));
  return count;
}

function humanSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

function dirSize(dir) {
  let total = 0;
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.isFile()) total += fs.statSync(p).size;
    }
  };
  walk(dir);
  return total;
}

function assertClean() {
  const problems = [];
  for (const dir of FORBIDDEN_DIRS) {
    if (fs.existsSync(path.join(OUT, dir))) problems.push(`目录不应存在: ${dir}/`);
  }
  for (const f of FORBIDDEN_FILES) {
    if (fs.existsSync(path.join(OUT, f))) problems.push(`文件不应存在: ${f}`);
  }
  // 兜底：任何 .geojson 都不应进入部署包（运行时用的是 js/ 里的编码 bundle）
  let geo = 0;
  const scan = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) scan(p);
      else if (/\.geojson$/i.test(entry.name)) geo++;
    }
  };
  scan(OUT);
  if (geo > 0) problems.push(`部署包内含 ${geo} 个 .geojson 源文件`);
  return problems;
}

function main() {
  const dryRun = process.argv.includes('--dry-run');

  // 每次重建，避免上一轮的残留文件混进本次部署
  if (fs.existsSync(OUT)) fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const missing = [];
  for (const f of COPY_FILES) {
    if (!copyFile(f)) missing.push(f);
  }
  const dirCounts = {};
  for (const d of COPY_DIRS) dirCounts[d] = copyDir(d);

  const problems = assertClean();
  const size = dirSize(OUT);

  console.log('部署包组装完成: ' + OUT);
  console.log('  顶层文件: ' + (COPY_FILES.length - missing.length) + '/' + COPY_FILES.length);
  for (const d of COPY_DIRS) console.log('  ' + d + '/: ' + dirCounts[d] + ' 个文件');
  console.log('  总体积: ' + humanSize(size));

  if (missing.length) console.log('  ⚠️ 缺失顶层文件: ' + missing.join(', '));

  if (problems.length) {
    console.error('\n✘ 白名单校验失败，拒绝部署：');
    for (const p of problems) console.error('  - ' + p);
    process.exit(1);
  }
  console.log('✓ 白名单校验通过：无受限源数据、无脚本/文档/版本库文件');

  if (dryRun) {
    console.log('\n--dry-run：未执行部署。');
    return;
  }

  console.log('\n开始部署到 Cloudflare Pages (' + PROJECT + ')…');
  execFileSync(
    'npx',
    ['wrangler', 'pages', 'deploy', OUT, '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true'],
    { stdio: 'inherit', cwd: ROOT }
  );
}

main();
