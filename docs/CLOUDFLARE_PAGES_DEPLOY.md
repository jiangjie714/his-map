# Migrating to Cloudflare Pages

本文件说明如何把江山时序部署到 Cloudflare Pages 并获得比 GitHub Pages 更好的缓存与压缩表现。**这是可选迁移指南**——仓库默认仍面向 GitHub Pages / `deanchen.me/jiangshan-map`，不改任何东西也能正常发布。

## 为什么要迁

实测当前站点只有 gzip（无 Brotli），缓存 `max-age=600`，首屏同步脚本 gzip 后约 353 KB，懒加载包约 1.6 MB。Cloudflare 默认对文本资源自动启用 **Brotli + HTTP/3**，配合下面 `_headers` 的 immutable 缓存，重复访问可省掉绝大部分静态资源往返。

收益主要来自两点，不需要改业务代码：

1. **Brotli**：Cloudflare 边缘自动压缩，无需配置。
2. **immutable 缓存**：全站 JS/CSS 已经带 `?v=<内容哈希>`（`scripts/sync_version.js` 维护），内容变化必然产生新 URL，可以安全地缓存一年。

## 前置条件与授权提醒（务必先读）

本项目上游是 `DeanChensj/jiangshan-map`。README 要求第三方部署：

- 在网站和 README 写明这是第三方部署 / 非官方镜像，不是官方站点；
- 不得自称「江山时序」官方站，也不要借它收费。

`index.html` 里的 `atlas-wrapper-guard` 会检测 `OFFICIAL_ORIGIN`，第三方域名会自动弹出镜像提示。**这套合规机制请不要删除或绕过**。如果你打算做的是官方站的迁移（持有 `deanchen.me`），则由你自行决定是否调整该常量。

## 部署方式

### 方式 A：Cloudflare Pages 直接连 GitHub（推荐）

1. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**，选中你的 fork。
2. Build 设置：
   - Framework preset: **None**
   - Build command: `node scripts/build_seo_topics.js`
   - Build output directory: `.`（仓库根即站点根）
   - Node version: `20`
3. 环境变量（可选，仅当换域名时需要；官方域名不要设）：
   - `NODE_VERSION = 20`
   - `JIANGSHAN_BASE_URL = https://<你的域名>/<子路径>`
4. 自定义域名：绑定你的域名，并确认 `sitemap.xml` 里的 URL 与新域名一致。

> Build command 必须运行 `build_seo_topics.js`：它生成 `topics/*.html` 并更新 `sitemap.xml`。这些文件被 `.gitignore` 忽略，不进仓库，CI 里也是在部署阶段生成的。

### 方式 B：保留 GitHub Pages，只把 Cloudflare 放在前面做 CDN

Cloudflare DNS 里把 `deanchen.me` 接入并开启代理（橙云）即可。`_headers` 可改由 **Page Rule / Transform Rule / Worker** 实现（见文末「等价规则」）。这种方式不动现有工作流，风险最低。

### 方式 C：本地 staging 验证

```bash
node scripts/build_seo_topics.js
python3 -m http.server 8000
# 打开 http://localhost:8000/ 和 http://localhost:8000/topics/embed.html
```

## 换域名时必须重生成的产物

域名硬编码分散在几处，已经统一成可配置项 `JIANGSHAN_BASE_URL`，但**有几个地方仍需手工确认**：

| 位置 | 是否自动跟随环境变量 | 说明 |
| --- | --- | --- |
| `scripts/topics/config.js` → `BASE_URL` | ✅ | canonical / OG / hreflang / sitemap / embed 代码 |
| `scripts/push_search_engines.js` → `HOST` / `BASE_URL` | ✅ | IndexNow / 百度推送 |
| `scripts/build_og_images.py` → `OG_URL_HOST` | ✅ | OG 卡片底部印刷的网址 |
| `index.html` 的 canonical / og:url / JSON-LD | ❌ | 主页面静态 head，需手动替换域名 |
| `index.html` 的 `OFFICIAL_ORIGIN` 守卫 | ❌ | 授权合规声明，按上文提醒处理 |

换域名的完整步骤：

```bash
export JIANGSHAN_BASE_URL='https://your-domain.example/map'
node scripts/build_seo_topics.js          # 重生成 317 个专题页 + sitemap
python3 scripts/build_og_images.py         # 重生成卡片上的网址文字
# 手工替换 index.html 中的域名后，再跑一遍版本同步：
node scripts/sync_version.js
```

⚠️ `index.html` 里的静态域名出现在约 20 处（canonical、hreflang、og:url、JSON-LD 的 `@id`/`url`/`target`、镜像提示文案）。如果这是你的正式站而非镜像，请用编辑器全局替换 `https://deanchen.me/jiangshan-map` → 新域名，并核对 `atlas-wrapper-guard` 的 `OFFICIAL_ORIGIN`。

## `_headers` 规则说明

仓库根目录的 `_headers` 已写好，关键设计：

- **不为防 iframe 嵌入而设置 `X-Frame-Options` 或 `frame-ancestors 'none'`**。项目鼓励第三方通过 `?embed=1` 嵌入，加这类头会让所有已发布的嵌入失效。
- `pages.dev` 预览域名带 `X-Robots-Tag: noindex, nofollow`，避免预览站和正式站互相竞争。
- HTML / sitemap / robots 用 `max-age=0, must-revalidate`，保证发布后立刻可见。
- `/js/*`、`/css/*`、`/topics/assets/*` 用 `max-age=31536000, immutable`。
- 图片 / 音频没有内容哈希，用有界 TTL（7 天），避免替换后用户长期拿到旧图。
- `/geojson/*` 额外给 `Access-Control-Allow-Origin: *`，供外部工具读取；用 `! Cache-Control` detach 后再设值，避免多条规则拼接出冲突的 `max-age`。

Cloudflare 会自动对文本资源做 Brotli，不需要在 `_headers` 里声明。

### GitHub Pages 用户

GitHub Pages 不认识 `_headers`，它会被当成普通静态文件Serve，不影响现有部署。

## 迁移后验证清单

```bash
# 1. 缓存头是否正确（把域名换成你的）
curl -sI https://your-domain/js/app.js?v=dc41e8fe | grep -iE 'cache-control|content-encoding|server'
# 期望: Cache-Control: public, max-age=31536000, immutable

curl -sI https://your-domain/ | grep -i cache-control
# 期望: Cache-Control: public, max-age=0, must-revalidate

# 2. Brotli 是否生效
curl -sI -H 'Accept-Encoding: br' https://your-domain/ | grep -i content-encoding
# 期望: content-encoding: br

# 3. 嵌入未被安全头破坏
curl -sI https://your-domain/?embed=1 | grep -iE 'x-frame-options|content-security-policy'
# 期望: 无输出（出现任何一条都说明嵌入会被浏览器拦截）

# 4. OG 图与专题页一一对应
python3 scripts/build_og_images.py --check

# 5. 搜索引擎推送（先 dry-run）
node scripts/push_search_engines.js --dry-run
```

最后到 [PageSpeed Insights](https://pagespeed.web.dev/) 跑一次，对比迁移前的 LCP / TTI。如果 LCP 仍偏高，下一步是拆分 `atlas_snapshots.js`（约 895 KB gzip），但那个包被 MCP / skills / 拓扑校验广泛引用，需要先做兼容性设计。

## 等价规则（方式 B 用）

如果没有用 Pages 的 `_headers`，请在 Cloudflare 的 Transform Rules / Worker 里实现同样的头：

```
路径 /js/*, /css/*, /topics/assets/*  →  Cache-Control: public, max-age=31536000, immutable
路径 /assets/*                        →  Cache-Control: public, max-age=604800
路径 /, /topics/*, /sitemap.xml       →  Cache-Control: public, max-age=0, must-revalidate
任意路径                              →  X-Content-Type-Options: nosniff
任意路径                              →  Referrer-Policy: strict-origin-when-cross-origin
不要设置                              →  X-Frame-Options / frame-ancestors（会破坏 ?embed=1）
```
