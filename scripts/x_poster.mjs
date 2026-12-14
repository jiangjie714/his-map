#!/usr/bin/env node
/**
 * x_poster.mjs — 山河志 Chronicles of the Land · X (Twitter) 发帖器
 *
 * 零依赖：只用 Node 内置模块（crypto / https / fs）。
 * 认证：OAuth 1.0a User Context（发帖需要 write 权限）。
 *
 * 凭证从环境变量读取，绝不写进仓库：
 *   X_API_KEY               (Consumer Key)
 *   X_API_SECRET            (Consumer Secret)
 *   X_ACCESS_TOKEN          (Access Token)
 *   X_ACCESS_TOKEN_SECRET   (Access Token Secret)
 *
 * 用法：
 *   node scripts/x_poster.mjs --text "文案" [--lang zh|en] [--dry-run]
 *   node scripts/x_poster.mjs --file /tmp/post.txt
 *   node scripts/x_poster.mjs --plan daily            # 按当日轮播主题生成并发布两条
 *   node scripts/x_poster.mjs --plan daily --dry-run  # 只打印不发布
 *   node scripts/x_poster.mjs --plan daily --only zh  # 只发中文条
 *   node scripts/x_poster.mjs --verify                # 校验凭证是否可用
 *
 * 幂等：同一 (date, lang) 已经成功发过就跳过，除非加 --force。
 * 日志：scripts/../.x-post-log.jsonl 追加写入。
 */

import crypto from 'node:crypto';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LOG_PATH = path.join(ROOT, '.x-post-log.jsonl');
const PLAN_PATH = path.join(__dirname, 'x_content_plan.json');

const SITE = 'https://map.c2b3.cc.cd/';

/* ------------------------------------------------------------------ */
/* CLI 解析                                                             */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        out[key] = true;
      } else {
        out[key] = next;
        i++;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* OAuth 1.0a                                                           */
/* ------------------------------------------------------------------ */

function pctEncode(s) {
  return encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

function nonce() {
  return crypto.randomBytes(16).toString('hex');
}

function buildOAuthHeader({ method, url, bodyParams = {}, creds }) {
  const oauth = {
    oauth_consumer_key: creds.apiKey,
    oauth_nonce: nonce(),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_token: creds.accessToken,
    oauth_version: '1.0',
  };

  // 签名基串：query 参数 + oauth 参数 + form body 参数（JSON body 不参与签名）
  const u = new URL(url);
  const params = [];
  for (const [k, v] of u.searchParams.entries()) params.push([k, v]);
  for (const [k, v] of Object.entries(oauth)) params.push([k, v]);
  for (const [k, v] of Object.entries(bodyParams)) params.push([k, v]);

  const paramStr = params
    .map(([k, v]) => [pctEncode(k), pctEncode(v)])
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  const baseUrl = `${u.protocol}//${u.host}${u.pathname}`;
  const base = [method.toUpperCase(), pctEncode(baseUrl), pctEncode(paramStr)].join('&');
  const key = `${pctEncode(creds.apiSecret)}&${pctEncode(creds.accessTokenSecret)}`;
  oauth.oauth_signature = crypto.createHmac('sha1', key).update(base).digest('base64');

  return (
    'OAuth ' +
    Object.keys(oauth)
      .map((k) => `${pctEncode(k)}="${pctEncode(oauth[k])}"`)
      .join(', ')
  );
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                 */
/* ------------------------------------------------------------------ */

function request(method, url, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request(
      {
        method,
        hostname: u.hostname,
        path: u.pathname + u.search,
        headers: {
          'User-Agent': 'shanhe-atlas-x-poster/1.0',
          ...headers,
        },
        timeout: 30000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch {
            /* 非 JSON 响应，保留 raw */
          }
          resolve({ status: res.statusCode, headers: res.headers, json, raw });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('请求超时（30s）')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

/* ------------------------------------------------------------------ */
/* 凭证                                                                 */
/* ------------------------------------------------------------------ */

function readCreds() {
  // 凭证来源优先级：环境变量 > 本地 ~/.x-credentials.json（不入库）
  let fileCreds = {};
  const credPath = path.join(process.env.HOME || '', '.x-credentials.json');
  if (fs.existsSync(credPath)) {
    try {
      fileCreds = JSON.parse(fs.readFileSync(credPath, 'utf8'));
    } catch (e) {
      throw new Error(`读取 ${credPath} 失败：${e.message}`);
    }
  }

  const c = {
    apiKey: process.env.X_API_KEY || fileCreds.apiKey,
    apiSecret: process.env.X_API_SECRET || fileCreds.apiSecret,
    accessToken: process.env.X_ACCESS_TOKEN || fileCreds.accessToken,
    accessTokenSecret: process.env.X_ACCESS_TOKEN_SECRET || fileCreds.accessTokenSecret,
  };
  const missing = Object.entries(c)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) {
    throw new Error(
      `缺少凭证：${missing.join(', ')}\n` +
        `请写入 ~/.x-credentials.json：\n` +
        `{"apiKey":"...","apiSecret":"...","accessToken":"...","accessTokenSecret":"..."}\n` +
        `或 export X_API_KEY / X_API_SECRET / X_ACCESS_TOKEN / X_ACCESS_TOKEN_SECRET`
    );
  }
  return c;
}

/* ------------------------------------------------------------------ */
/* API 调用                                                             */
/* ------------------------------------------------------------------ */

const API_BASE = 'https://api.x.com/2';

async function verifyCredentials(creds) {
  const url = `${API_BASE}/users/me`;
  const header = buildOAuthHeader({ method: 'GET', url, creds });
  return request('GET', url, { headers: { Authorization: header } });
}

async function postTweet(text, creds) {
  const url = `${API_BASE}/tweets`;
  const payload = JSON.stringify({ text });
  const header = buildOAuthHeader({ method: 'POST', url, creds });
  return request('POST', url, {
    headers: {
      Authorization: header,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
    },
    body: payload,
  });
}

/* ------------------------------------------------------------------ */
/* 轮播与文案                                                           */
/* ------------------------------------------------------------------ */

function hashDate(dateStr) {
  // 用日期做稳定索引：同一天多次运行得到同一主题
  return crypto.createHash('sha1').update(dateStr).digest('hex');
}

function todayKey() {
  // 按北京时间取日期
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

function pickTheme(plan, dateKey) {
  const themes = plan.themes;
  const epoch = plan.epoch || '2026-12-14';
  const days = Math.max(
    0,
    Math.floor(
      (Date.parse(dateKey + 'T00:00:00Z') - Date.parse(epoch + 'T00:00:00Z')) / 86400000
    )
  );
  return themes[days % themes.length];
}

function buildPost(theme, lang, dateKey) {
  // 同主题里多个 variant 轮换，保证细节不机械重复
  const h = hashDate(dateKey + ':' + theme.id);
  const variants = theme[lang];
  const idx = parseInt(h.slice(0, 8), 16) % variants.length;
  const chosen = variants[idx];

  const link =
    lang === 'zh'
      ? `${SITE}?lang=zh`
      : `${SITE}?lang=en`;

  const deep = chosen.deep || '';
  const url = deep ? `${SITE}?${deep}${lang === 'en' ? '&lang=en' : '&lang=zh'}` : link;

  // hashtag 拼在链接之后：X 的链接预取只读末尾 URL，标签在前会被吞进链接尾部。
  // 标签按剩余长度容纳：正文优先，放不下就少放几个，不截断正文。
  const tagStr = lang === 'zh' ? theme.tagsZh : theme.tagsEn;
  const body = chosen.text
    .replace(/\{URL\}/g, url)
    .replace(/\{SITE\}/g, SITE);

  let text = body;
  if (tagStr) {
    const room = 280 - weightedLength(body) - 2; // 换行占 2
    const kept = [];
    for (const tag of tagStr.split(/\s+/).filter(Boolean)) {
      const candidate = [...kept, tag].join(' ');
      if (weightedLength(candidate) <= room) kept.push(tag);
    }
    if (kept.length) text = `${body}\n\n${kept.join(' ')}`;
  }
  return { text, tags: tagStr, url };
}

/* ------------------------------------------------------------------ */
/* 长度校验（X 按 weighted length，CJK 计 2）                            */
/* ------------------------------------------------------------------ */

const URL_RE = /https?:\/\/\S+/g;

function weightedLength(str) {
  // X 把所有 URL 一律按 23 字符折算（t.co 短链），先从文本里摘出来单独计
  const urls = str.match(URL_RE) || [];
  const stripped = str.replace(URL_RE, '');
  let n = urls.length * 23;

  for (const ch of stripped) {
    const cp = ch.codePointAt(0);
    if (
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x1f300 && cp <= 0x1faff)
    ) {
      n += 2;
    } else {
      n += 1;
    }
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* 幂等日志                                                             */
/* ------------------------------------------------------------------ */

function readLog() {
  if (!fs.existsSync(LOG_PATH)) return [];
  return fs
    .readFileSync(LOG_PATH, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function appendLog(entry) {
  fs.appendFileSync(LOG_PATH, JSON.stringify(entry) + '\n', 'utf8');
}

function alreadyPosted(dateKey, lang) {
  return readLog().some((e) => e.date === dateKey && e.lang === lang && e.ok);
}

/* ------------------------------------------------------------------ */
/* 主流程                                                               */
/* ------------------------------------------------------------------ */

async function sendOne({ text, lang, dateKey, dryRun, force, creds }) {
  const wlen = weightedLength(text);

  console.log(`\n── ${lang === 'zh' ? '中文' : '英文'}条 · weighted length ${wlen}/280 ──`);
  console.log(text);
  console.log('─'.repeat(60));

  if (wlen > 280) {
    console.error(`✗ 超长：${wlen} > 280，已中止本條。`);
    appendLog({ date: dateKey, lang, ok: false, error: `too_long:${wlen}`, at: new Date().toISOString() });
    return { ok: false, error: 'too_long' };
  }

  if (dryRun) {
    console.log('（dry-run，未发布）');
    return { ok: true, dryRun: true };
  }

  if (!force && alreadyPosted(dateKey, lang)) {
    console.log('（今日该语言已发过，跳过。加 --force 可强制重发）');
    return { ok: true, skipped: true };
  }

  const res = await postTweet(text, creds);
  if (res.status >= 200 && res.status < 300) {
    const id = res.json?.data?.id;
    console.log(`✓ 已发布，tweet id: ${id}`);
    appendLog({
      date: dateKey,
      lang,
      ok: true,
      tweetId: id,
      text,
      url: `https://x.com/i/status/${id}`,
      at: new Date().toISOString(),
    });
    return { ok: true, tweetId: id, url: `https://x.com/i/status/${id}` };
  }

  const errMsg = res.json ? JSON.stringify(res.json) : res.raw.slice(0, 500);
  console.error(`✗ 发布失败 HTTP ${res.status}: ${errMsg}`);
  appendLog({
    date: dateKey,
    lang,
    ok: false,
    status: res.status,
    error: errMsg,
    at: new Date().toISOString(),
  });
  return { ok: false, error: errMsg, status: res.status };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dateKey = args.date || todayKey();
  const dryRun = !!args['dry-run'];

  /* --verify */
  if (args.verify) {
    const creds = readCreds();
    const res = await verifyCredentials(creds);
    if (res.status === 200) {
      const u = res.json?.data;
      console.log(`✓ 凭证可用：@${u?.username} (${u?.name}) id=${u?.id}`);
      return;
    }
    console.error(`✗ 凭证校验失败 HTTP ${res.status}`);
    console.error(res.json ? JSON.stringify(res.json, null, 2) : res.raw);
    process.exitCode = 1;
    return;
  }

  /* --plan daily */
  if (args.plan === 'daily') {
    const plan = JSON.parse(fs.readFileSync(PLAN_PATH, 'utf8'));
    const theme = pickTheme(plan, dateKey);
    const langs = args.only ? [args.only] : ['zh', 'en'];

    console.log(`日期 ${dateKey} · 主题「${theme.id}」${theme.label || ''}`);

    const creds = dryRun ? null : readCreds();
    const results = [];

    for (const lang of langs) {
      const { text } = buildPost(theme, lang, dateKey);
      results.push({ lang, ...(await sendOne({ text, lang, dateKey, dryRun, force: !!args.force, creds })) });
      // 英文条隔 2 分钟发，避免同秒连发的风控与时间线折叠
      if (langs.length > 1 && !dryRun) await new Promise((r) => setTimeout(r, 120000));
    }

    const failed = results.filter((r) => !r.ok);
    if (failed.length) {
      console.error(`\n${failed.length} 条失败。`);
      process.exitCode = 1;
    } else {
      console.log('\n全部完成。');
    }
    return;
  }

  /* --text / --file */
  let text = null;
  if (args.text && typeof args.text === 'string') text = args.text;
  else if (args.file && typeof args.file === 'string') text = fs.readFileSync(args.file, 'utf8').trim();

  if (!text) {
    console.error('用法：');
    console.error('  node scripts/x_poster.mjs --plan daily [--dry-run] [--only zh|en] [--force]');
    console.error('  node scripts/x_poster.mjs --text "文案" [--lang zh] [--dry-run]');
    console.error('  node scripts/x_poster.mjs --file /tmp/post.txt');
    console.error('  node scripts/x_poster.mjs --verify');
    process.exitCode = 2;
    return;
  }

  const creds = dryRun ? null : readCreds();
  await sendOne({
    text,
    lang: args.lang === 'en' ? 'en' : 'zh',
    dateKey,
    dryRun,
    force: !!args.force,
    creds,
  });
}

main().catch((e) => {
  console.error('✗ 异常：' + e.message);
  process.exitCode = 1;
});
