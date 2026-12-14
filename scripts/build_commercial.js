#!/usr/bin/env node
/**
 * Commercial site assembler for Chronicles of the Land (山河志).
 *
 * Produces a self-contained, deployable static site in dist/commercial/ that contains NO
 * CHGIS / Hartwell prefecture geometry bytes. It:
 *   1. builds the CHGIS-free bundles via build_atlas.js --commercial (js/atlas_snapshots.js,
 *      js/atlas_boot.js, js/snapshots/*.js);
 *   2. copies the runtime files the static site actually needs (never data/atlas/*.geojson,
 *      which carry restricted geometry);
 *   3. overwrites the site's atlas bundles with the commercial ones;
 *   4. rewrites index.html cache-bust hashes to match the new bundles;
 *   5. strips CHGIS / "non-commercial only" notices from the copied About pages;
 *   6. asserts with a grep-style scan that no CHGIS byte survives in shipped text assets.
 *
 * The default (non-commercial) site is never touched. Usage:
 *   node scripts/build_commercial.js            # assemble dist/commercial/
 *   node scripts/build_commercial.js --check    # verify an existing dist/commercial/ is clean
 */
'use strict';

const fs = require('fs');
const path = require('path');
const {
  writeCommercialBundles,
  buildOutputs,
  stripPrefectures,
  COMMERCIAL_DIR,
} = require('./build_atlas');
const { computeAssetHashes, applyHashesToIndexHtml } = require('./sync_version');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, COMMERCIAL_DIR);

// Top-level files that make up the deployed static site. Deliberately excludes data/atlas/
// (restricted source geometry), docs/, scripts/, .git/ and other repo-only material.
const COPY_FILES = [
  'index.html',
  'brand.config.js',
  'manifest.webmanifest',
  'robots.txt',
  'ads.txt',
  'llms.txt',
  'sitemap.xml',
  '_headers',
];
const COPY_DIRS = ['css', 'js', 'assets', 'topics', 'geojson'];
// The two About pages describe the (now absent) CHGIS layer; they are sanitized after copy.
const ABOUT_PAGES = ['topics/about.html', 'topics/about-en.html'];
const FORBIDDEN = /CHGIS|Hartwell|non-commercial|do not redistribute|仅限.*非商业|禁止.*再分发|不得再分发|不适用 GPL-3\.0/g;

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyRuntime() {
  // Idempotent overwrite: every shipped file is rewritten from its source on each build, so a
  // repeat build needs no delete (which also keeps build scripts safe under delete guards).
  // On a fresh machine the directory simply does not exist and is created below.
  for (const rel of COPY_FILES) {
    const src = path.join(ROOT, rel);
    if (fs.existsSync(src)) copyFile(src, path.join(OUT, rel));
  }
  for (const dir of COPY_DIRS) {
    const srcDir = path.join(ROOT, dir);
    if (!fs.existsSync(srcDir)) continue;
    const walk = (from, to) => {
      for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        const s = path.join(from, entry.name);
        const d = path.join(to, entry.name);
        if (entry.isDirectory()) {
          fs.mkdirSync(d, { recursive: true });
          walk(s, d);
        } else if (entry.isFile()) {
          copyFile(s, d);
        }
      }
    };
    walk(srcDir, path.join(OUT, dir));
  }
}

/**
 * Removes the CHGIS-only rows/sections from a copied About page.
 *
 * The source pages are authored HTML; we filter line-by-line so we can drop an entire <tr>
 * block or an entire <h3>+<p> section whenever its lines mention the restricted layer. This is
 * more robust than trying to hand-write one giant regex per language. Text that is safe (GPL
 * notices, features, other data sources) is preserved verbatim.
 */
function sanitizeAboutPage(rel) {
  const full = path.join(OUT, rel);
  const original = fs.readFileSync(full, 'utf8');
  const lines = original.split('\n');
  const out = [];
  const isPref = (line) => /CHGIS|Hartwell|prefecture|郡 \/ 州 \/ 府级边界|不适用 GPL-3\.0|Not GPL-3\.0|--with-prefectures/.test(line);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    // Whole data-source table row describing the restricted layer.
    if (/^\s*<tr>/.test(line)) {
      let block = [line];
      let j = i + 1;
      while (j < lines.length && !/^\s*<\/tr>/.test(lines[j])) {
        block.push(lines[j]);
        j += 1;
      }
      if (j < lines.length) block.push(lines[j]);
      if (block.some(isPref)) {
        i = j; // skip the entire row
        continue;
      }
    }

    // Whole standalone explanation section: <h3 ...>heading</h3> ... <p>...</p>.
    if (/^\s*<h3[^>]*class="about-subhead"/.test(line) && isPref(line)) {
      let j = i + 1;
      while (j < lines.length && !/^\s*<p>/.test(lines[j])) j += 1;
      if (j < lines.length) {
        // paragraph may span multiple lines until its closing </p>
        while (j < lines.length && !/<\/p>\s*$/.test(lines[j])) j += 1;
      }
      i = j; // skip heading + paragraph
      continue;
    }

    // A list item containing the prefecture-attribution clause: drop the trailing clause only,
    // otherwise keep the bullet. (Both languages put it at the end of the item.)
    if (/^\s*<li>/.test(line)) {
      let block = [line];
      let j = i + 1;
      while (j < lines.length && !/^\s*<\/li>/.test(lines[j])) {
        block.push(lines[j]);
        j += 1;
      }
      if (j < lines.length) block.push(lines[j]);
      if (block.some(isPref)) {
        block = block
          .map((l) => l
            .replace(/；含郡州府边界图层的截图同样受 CHGIS 条款约束。/, '')
            .replace(/ Screenshots showing the prefecture layer remain subject to CHGIS terms\./, ''))
          .filter((l) => !isPref(l));
        out.push(...block);
        i = j;
        continue;
      }
    }

    out.push(line);
  }

  let html = out.join('\n');

  // Inline prose/export-script sentences that mention the excluded layer.
  html = html
    .replace(/，?\s*CHGIS\s*\/\s*GPL-3\.0\s*数据(来源与)?授权声明/g, '、GPL-3.0 数据来源与授权声明')
    .replace(/,?\s*CHGIS\s*\/\s*GPL-3\.0\s*data (notices|licensing)/g, ', GPL-3.0 data notices')
    .replace(/，?\s*CHGIS授权声明/g, '')
    .replace(/,?\s*CHGIS License/g, '')
    .replace(/（默认不包含受 CHGIS 条款限制的郡州府边界图层）/g, '（默认导出全部矢量图层）')
    .replace(/ \(CHGIS prefecture boundaries are excluded by default\)/g, '');

  fs.writeFileSync(full, html, 'utf8');
  return original !== html;
}

/** Recomputes cache-bust hashes against the assembled site so lazy bundles load correctly. */
function refreshHashes() {
  const indexPath = path.join(OUT, 'index.html');
  const html = fs.readFileSync(indexPath, 'utf8');
  const hashes = computeAssetHashes(OUT);
  const updated = applyHashesToIndexHtml(html, hashes);
  if (updated !== html) fs.writeFileSync(indexPath, updated, 'utf8');
  return Object.keys(hashes).length;
}

/**
 * Scans shipped text assets for any surviving CHGIS / "restricted data" marker. Bundles are
 * binary-ish VLQ strings and the forbidden terms never appear legitimately, so a hit is fatal.
 */
function assertClean() {
  const offenders = [];
  const textExt = new Set(['.js', '.html', '.json', '.txt', '.css', '.md', '.webmanifest']);
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && textExt.has(path.extname(entry.name))) {
        const text = fs.readFileSync(full, 'utf8');
        const m = text.match(new RegExp(FORBIDDEN.source, 'g'));
        if (m) offenders.push(`${path.relative(OUT, full)}: ${[...new Set(m)].join(', ')}`);
      }
    }
  };
  walk(OUT);
  if (offenders.length) {
    throw new Error(`Commercial build still contains restricted-data markers:\n  - ${offenders.join('\n  - ')}`);
  }
}

/** Decode self-check: load a commercial bundle in a VM and confirm the layer is really gone. */
function verifyDecode() {
  const vm = require('vm');
  const code = fs.readFileSync(path.join(OUT, 'js/atlas_snapshots.js'), 'utf8');
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const snaps = ctx.window.ATLAS_SNAPSHOTS;
  if (!ctx.window.ATLAS_FULL_SNAPSHOTS_LOADED || !snaps) throw new Error('Commercial bundle failed to decode');
  const sample = ['s_qin_a', 's_tang_a', 's_ming_a', 's_qing_a', 's_xia_a'];
  for (const key of sample) {
    const s = snaps[key];
    if (!s) throw new Error(`Commercial bundle missing snapshot ${key}`);
    if ((s.prefectures || []).length !== 0) throw new Error(`${key}: prefectures layer survived in commercial build`);
    if ('prefRef' in s) throw new Error(`${key}: prefRef survived in commercial build`);
    if (!(s.polities || []).length) throw new Error(`${key}: polity layer was lost in commercial build`);
  }
  return Object.keys(snaps).length;
}

function build() {
  console.log('→ Building CHGIS-free bundles…');
  writeCommercialBundles(ROOT);
  // The per-dynasty chunks must also be free of the restricted layer: regenerate them into the
  // assembled site via the same outputs (buildOutputs already reports them under dist/commercial).
  console.log('→ Assembling static site…');
  copyRuntime();
  // Overwrite every atlas bundle in the copied site with its commercial counterpart.
  const outputs = buildOutputs(ROOT, { commercial: true });
  for (const [rel, text] of Object.entries(outputs)) {
    if (!rel.startsWith('js/')) continue; // only bundles; source geojson is intentionally absent
    const dest = path.join(OUT, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, text);
  }
  for (const rel of ABOUT_PAGES) if (fs.existsSync(path.join(OUT, rel))) sanitizeAboutPage(rel);
  console.log('→ Refreshing cache-bust hashes…');
  const n = refreshHashes();
  console.log('→ Verifying…');
  const snapshotCount = verifyDecode();
  assertClean();
  console.log(`✓ Commercial site ready at ${path.relative(ROOT, OUT)}/`);
  console.log(`  - ${snapshotCount} snapshots decoded; prefecture layer empty, polity/region layers intact`);
  console.log(`  - ${n} hashed assets in index.html`);
  console.log('  - no CHGIS / restricted-data markers in shipped assets');
}

function check() {
  if (!fs.existsSync(OUT)) throw new Error(`${COMMERCIAL_DIR}/ does not exist; run without --check first`);
  const snapshotCount = verifyDecode();
  assertClean();
  console.log(`✓ dist/commercial/ verified: ${snapshotCount} snapshots, no restricted-data markers`);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const wantCheck = args.includes('--check') || args.includes('-c');
  try {
    if (wantCheck) check();
    else build();
  } catch (err) {
    console.error(`✗ ${err.message}`);
    process.exitCode = 1;
  }
}

module.exports = { build, check, assertClean, verifyDecode, sanitizeAboutPage };
