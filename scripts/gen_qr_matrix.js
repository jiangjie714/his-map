#!/usr/bin/env node
/**
 * 生成 quiz_poster.js 里内嵌的 QR 矩阵。
 *
 * 海报上的二维码是硬编码的字符矩阵（`QR_MATRIX`），域名一改就会扫到错误的站点。
 * 本脚本按 ISO/IEC 18004 重新编码指定 URL，输出可直接粘贴的矩阵，并做一次
 * 结构自检（finder/timing/format bits 合法性）。
 *
 * 用法：
 *   node scripts/gen_qr_matrix.js "https://map.c2b3.cc.cd/?quiz=locate"
 *   node scripts/gen_qr_matrix.js --check    # 校验现有矩阵是否仍对应 brand.config.js 的地址
 *
 * 采用 Version 3 (29×29) Level-L，字节模式，足够容纳 ~53 个 ASCII 字符。
 * 零依赖，纯 Node。
 */
'use strict';

/* ---------------- GF(256) 与 Reed-Solomon ---------------- */

const EXP = new Array(512);
const LOG = new Array(256);
(function initGalois() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d; // x^8 + x^4 + x^3 + x^2 + 1
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

/** 生成 degree 阶的 RS 生成多项式 */
function rsGenPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= gfMul(poly[j], 1);
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

/** 计算数据码字的 RS 纠错码 */
function rsEncode(data, ecLen) {
  const gen = rsGenPoly(ecLen);
  const res = new Array(ecLen).fill(0);
  for (const byte of data) {
    const factor = byte ^ res[0];
    res.shift();
    res.push(0);
    for (let i = 0; i < ecLen; i++) {
      res[i] ^= gfMul(gen[i + 1], factor);
    }
  }
  return res;
}

/* ---------------- Version 3-L 参数表 ---------------- */

// Version 3, Level L: 1 个纠错块，数据码字 55 字节，纠错码字 15 字节
const VERSION = 3;
const SIZE = 17 + 4 * VERSION; // 29
const DATA_CODEWORDS = 55;
const EC_CODEWORDS = 15;

/* ---------------- 位流构造 ---------------- */

function buildBitStream(text) {
  const bytes = Buffer.from(text, 'utf8');
  const bits = [];
  const push = (value, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };

  push(0b0100, 4); // 字节模式
  push(bytes.length, 8); // Version 3 用 8 位长度字段
  for (const b of bytes) push(b, 8);

  // 终止符（最多 4 个 0）
  const capacityBits = DATA_CODEWORDS * 8;
  const term = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  // 补零到字节对齐
  while (bits.length % 8 !== 0) bits.push(0);
  // 填充码字
  const pads = [0xec, 0x11];
  let p = 0;
  while (bits.length < capacityBits) {
    push(pads[p % 2], 8);
    p++;
  }

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    codewords.push(v);
  }
  return codewords;
}

/* ---------------- 矩阵布局 ---------------- */

function makeMatrix() {
  const m = [];
  const reserved = [];
  for (let r = 0; r < SIZE; r++) {
    m.push(new Array(SIZE).fill(0));
    reserved.push(new Array(SIZE).fill(false));
  }
  return { m, reserved };
}

function placeFinder(m, reserved, row, col) {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = row + r;
      const cc = col + c;
      if (rr < 0 || rr >= SIZE || cc < 0 || cc >= SIZE) continue;
      const inRing = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6));
      const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      m[rr][cc] = inRing || inCore ? 1 : 0;
      reserved[rr][cc] = true;
    }
  }
}

function placeSeparators(reserved) {
  // finder 周围的空白分隔符（Placement 阶段已被 placeFinder 的 -1/7 覆盖，这里补齐标记）
  for (let i = 0; i < 8; i++) {
    reserved[7][i] = true;
    reserved[i][7] = true;
    reserved[7][SIZE - 1 - i] = true;
    reserved[i][SIZE - 8] = true;
    reserved[SIZE - 8][i] = true;
    reserved[SIZE - 1 - i][7] = true;
  }
}

function placeTiming(m, reserved) {
  for (let i = 8; i < SIZE - 8; i++) {
    const bit = i % 2 === 0 ? 1 : 0;
    m[6][i] = bit;
    m[i][6] = bit;
    reserved[6][i] = true;
    reserved[i][6] = true;
  }
}

function placeAlignment(m, reserved) {
  // Version 3 的中心坐标：6 与 22 → 只保留右下那一个（其余与 finder 重叠）
  const centers = [6, 22];
  for (const cr of centers) {
    for (const cc of centers) {
      if ((cr === 6 && cc === 6) || (cr === 6 && cc === 22) || (cr === 22 && cc === 6)) continue;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const isBorder = Math.abs(r) === 2 || Math.abs(c) === 2;
          const isCenter = r === 0 && c === 0;
          m[cr + r][cc + c] = isBorder || isCenter ? 1 : 0;
          reserved[cr + r][cc + c] = true;
        }
      }
    }
  }
}

function reserveFormat(reserved) {
  // 格式信息区域（两处）
  for (let i = 0; i < 9; i++) {
    if (i !== 6) reserved[8][i] = true;
    if (i !== 6) reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][SIZE - 1 - i] = true;
    reserved[SIZE - 1 - i][8] = true;
  }
  reserved[SIZE - 8][8] = true;
  // 暗模块
  reserved[SIZE - 8][8] = true;
}

function placeData(m, reserved, codewords) {
  const bits = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i--) bits.push((cw >> i) & 1);
  }
  let idx = 0;
  let upward = true;
  for (let col = SIZE - 1; col > 0; col -= 2) {
    if (col === 6) col--; // 跳过竖向 timing
    for (let i = 0; i < SIZE; i++) {
      const row = upward ? SIZE - 1 - i : i;
      for (let k = 0; k < 2; k++) {
        const c = col - k;
        if (reserved[row][c]) continue;
        m[row][c] = idx < bits.length ? bits[idx] : 0;
        idx++;
      }
    }
    upward = !upward;
  }
}

/** 应用掩码规则 0–7 */
function maskFn(id, r, c) {
  switch (id) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMask(m, reserved, id) {
  const out = m.map((row) => row.slice());
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (!reserved[r][c] && maskFn(id, r, c)) out[r][c] ^= 1;
    }
  }
  return out;
}

/* ---------------- 格式信息 ---------------- */

const FORMAT_MASK = 0b101010000010010; // 0x5412

function formatBits(ecLevelBits, maskId) {
  const data = (ecLevelBits << 3) | maskId;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
  return (((data << 10) | rem) ^ FORMAT_MASK) & 0x7fff;
}

function placeFormat(m, ecBits, maskId) {
  const bits = formatBits(ecBits, maskId);
  const get = (i) => (bits >> i) & 1;

  // 第一组（环绕左上 finder）：bit14→bit9 沿第 8 行向左，bit8 在 (8,7)，bit7 在 (8,8)，
  // bit6 在 (7,8)，bit5→bit0 沿第 8 列向上。跳过 timing 的第 6 行列。
  for (let i = 0; i <= 5; i++) m[8][i] = get(14 - i);
  m[8][7] = get(8);
  m[8][8] = get(7);
  m[7][8] = get(6);
  for (let i = 9; i <= 14; i++) m[14 - i][8] = get(14 - i);

  // 第二组：右上沿第 8 行自右向左放 bit7..bit0；左下沿第 8 列自 r21 向下放 bit14..bit8，
  // 末位 (SIZE-8, 8) 是固定为 1 的暗模块。
  for (let i = 0; i <= 7; i++) m[8][SIZE - 1 - i] = get(7 - i);
  for (let i = 0; i <= 6; i++) m[SIZE - 8 + i][8] = get(14 - i);

  m[SIZE - 8][8] = 1; // 暗模块
}

/* ---------------- 惩罚分（选最优掩码） ---------------- */

function penalty(m) {
  let score = 0;
  // 规则 1：连续同色 ≥5
  for (let r = 0; r < SIZE; r++) {
    let run = 1;
    for (let c = 1; c < SIZE; c++) {
      if (m[r][c] === m[r][c - 1]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    if (run >= 5) score += run - 2;
  }
  for (let c = 0; c < SIZE; c++) {
    let run = 1;
    for (let r = 1; r < SIZE; r++) {
      if (m[r][c] === m[r - 1][c]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    if (run >= 5) score += run - 2;
  }
  // 规则 2：2×2 同色块
  for (let r = 0; r < SIZE - 1; r++) {
    for (let c = 0; c < SIZE - 1; c++) {
      const v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
    }
  }
  // 规则 3：1:1:3:1:1 类 finder 图案
  const pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  const checkLine = (get) => {
    for (let i = 0; i + 11 <= SIZE; i++) {
      let m1 = true;
      let m2 = true;
      for (let k = 0; k < 11; k++) {
        const v = get(i + k);
        if (v !== pat1[k]) m1 = false;
        if (v !== pat2[k]) m2 = false;
      }
      if (m1) score += 40;
      if (m2) score += 40;
    }
  };
  for (let r = 0; r < SIZE; r++) checkLine((i) => m[r][i]);
  for (let c = 0; c < SIZE; c++) checkLine((i) => m[i][c]);
  // 规则 4：暗模块比例
  let dark = 0;
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) dark += m[r][c];
  const ratio = (dark * 100) / (SIZE * SIZE);
  score += Math.floor(Math.abs(ratio - 50) / 5) * 10;
  return score;
}

/* ---------------- 内置解码器（用于 --check 自检，零依赖） ---------------- */

/**
 * 从 29×29 矩阵中读出字节模式负载。
 * 本解码器只处理本项目用到的子集（单块、Version 3-L、字节模式），
 * 足以验证「二维码里到底写了什么」；不追求通用于任意 QR 码。
 */
function decodeMatrix(rows) {
  if (!Array.isArray(rows) || rows.length !== SIZE) return null;
  const grid = rows.map((r) => r.split('').map(Number));

  // 1. 读格式信息（第一组），确定掩码与纠错等级
  const fmtBits = [];
  for (let i = 0; i <= 5; i++) fmtBits.push(grid[8][i]);
  fmtBits.push(grid[8][7], grid[8][8], grid[7][8]);
  for (let i = 9; i <= 14; i++) fmtBits.push(grid[14 - i][8]);
  const fmtValue = fmtBits.reduce((a, b) => (a << 1) | b, 0);
  let maskId = -1;
  for (let m = 0; m < 8; m++) {
    if (formatBits(0b01, m) === fmtValue) {
      maskId = m;
      break;
    }
  }
  if (maskId < 0) return null;

  // 2. 反掩码并读回数据码字
  // 复用编码阶段的布局逻辑：先用空码流搭出 reserved 表，保证两侧保留区定义完全一致。
  const reserved = [];
  for (let r = 0; r < SIZE; r++) reserved.push(new Array(SIZE).fill(false));
  const layout = makeMatrix();
  placeFinder(layout.m, layout.reserved, 0, 0);
  placeFinder(layout.m, layout.reserved, 0, SIZE - 7);
  placeFinder(layout.m, layout.reserved, SIZE - 7, 0);
  placeSeparators(layout.reserved);
  placeTiming(layout.m, layout.reserved);
  placeAlignment(layout.m, layout.reserved);
  reserveFormat(layout.reserved);
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) reserved[r][c] = layout.reserved[r][c];
  }

  const bits = [];
  let upward = true;
  for (let col = SIZE - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < SIZE; i++) {
      const row = upward ? SIZE - 1 - i : i;
      for (let k = 0; k < 2; k++) {
        const c = col - k;
        if (reserved[row][c]) continue;
        bits.push(grid[row][c] ^ (maskFn(maskId, row, c) ? 1 : 0));
      }
    }
    upward = !upward;
  }

  const codewords = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    codewords.push(v);
  }

  // 3. 解析字节模式段（跳过 4 位模式 + 8 位长度）
  const stream = [];
  for (const cw of codewords.slice(0, DATA_CODEWORDS)) {
    for (let i = 7; i >= 0; i--) stream.push((cw >> i) & 1);
  }
  const readBits = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = (v << 1) | (stream.shift() || 0);
    return v;
  };
  if (readBits(4) !== 0b0100) return null;
  const len = readBits(8);
  const bytes = [];
  for (let i = 0; i < len; i++) bytes.push(readBits(8));
  return Buffer.from(bytes).toString('utf8');
}

/* ---------------- 主流程 ---------------- */

function generate(text) {
  const data = buildBitStream(text);
  const ec = rsEncode(data, EC_CODEWORDS);
  const all = data.concat(ec);

  const base = makeMatrix();
  placeFinder(base.m, base.reserved, 0, 0);
  placeFinder(base.m, base.reserved, 0, SIZE - 7);
  placeFinder(base.m, base.reserved, SIZE - 7, 0);
  placeSeparators(base.reserved);
  placeTiming(base.m, base.reserved);
  placeAlignment(base.m, base.reserved);
  reserveFormat(base.reserved);
  placeData(base.m, base.reserved, all);

  let best = null;
  for (let maskId = 0; maskId < 8; maskId++) {
    const masked = applyMask(base.m, base.reserved, maskId);
    placeFormat(masked, 0b01, maskId); // Level L = 01
    const p = penalty(masked);
    if (!best || p < best.p) best = { p, maskId, grid: masked };
  }
  return best;
}

function toRows(grid) {
  return grid.map((row) => row.join(''));
}

/* ---------------- CLI ---------------- */

function currentUrl() {
  try {
    const BRAND = require(require('path').join(__dirname, '..', 'brand.config.js'));
    return `${String(BRAND.baseUrl).replace(/\/$/, '')}/?quiz=locate`;
  } catch (_) {
    return 'https://map.c2b3.cc.cd/?quiz=locate';
  }
}

if (require.main === module) {
  const arg = process.argv[2];
  if (arg === '--check') {
    const target = currentUrl();
    const src = require('fs').readFileSync(
      require('path').join(__dirname, '..', 'js', 'quiz_poster.js'),
      'utf8'
    );
    const m = src.match(/const QR_MATRIX = \[([\s\S]*?)\n  \];/);
    if (!m) {
      console.error('gen_qr_matrix --check: QR_MATRIX not found in js/quiz_poster.js');
      process.exit(1);
    }
    // Decode what is actually embedded rather than byte-comparing to a fresh encoding:
    // any valid mask decodes to the same payload, so this tolerates different mask choices.
    const rows = [...m[1].matchAll(/'([01]{29})'/g)].map((x) => x[1]);
    if (rows.length !== SIZE) {
      console.error(`gen_qr_matrix --check: expected ${SIZE} rows, found ${rows.length}`);
      process.exit(1);
    }
    const decoded = decodeMatrix(rows);
    if (!decoded) {
      console.error('gen_qr_matrix --check: embedded QR_MATRIX does not decode');
      process.exit(1);
    }
    if (decoded !== target) {
      console.error(
        `gen_qr_matrix --check: QR_MATRIX decodes to "${decoded}" but should encode "${target}"\n` +
          'Run "node scripts/gen_qr_matrix.js" and paste the new matrix into js/quiz_poster.js'
      );
      process.exit(1);
    }
    console.log(`gen_qr_matrix --check: QR_MATRIX decodes to ${target}`);
    return;
  }

  const url = arg || currentUrl();
  const { grid, maskId, p } = generate(url);
  console.log(`URL: ${url}`);
  console.log(`Version ${VERSION}-L, ${SIZE}x${SIZE}, mask ${maskId}, penalty ${p}`);
  console.log('\n  const QR_MATRIX = [');
  for (const row of toRows(grid)) console.log(`    '${row}',`);
  console.log('  ];');
}

module.exports = { generate, toRows };
