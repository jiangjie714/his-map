# X (Twitter) 每日发帖

山河志每天 9:00（北京时间）自动在 X 发两条介绍：一条中文、一条英文，间隔 2 分钟。

## 一次性配置（只需做一次）

### 1. 拿到 4 个凭证

登录 [console.x.com](https://console.x.com) → 你的 App → **Keys and tokens**：

| 需要 | 位置 |
| :-- | :-- |
| API Key / API Key Secret | App 的 Keys and tokens 页（Consumer Keys） |
| Access Token / Access Token Secret | 同页下方，**生成时必须选 Read and Write 权限**，否则只能读不能发 |

> 若之前生成过 Access Token 但只有 Read 权限，需要先 **Regenerate** 一次并重新选 Read and Write。

### 2. 写入凭证文件

```bash
cat > ~/.x-credentials.json <<'EOF'
{
  "apiKey": "你的API Key",
  "apiSecret": "你的API Key Secret",
  "accessToken": "你的Access Token",
  "accessTokenSecret": "你的Access Token Secret"
}
EOF
chmod 600 ~/.x-credentials.json
```

也可以用环境变量（优先级高于文件）：`X_API_KEY` / `X_API_SECRET` / `X_ACCESS_TOKEN` / `X_ACCESS_TOKEN_SECRET`。

### 3. 验证

```bash
node scripts/x_poster.mjs --verify
```

成功会打印 `✓ 凭证可用：@你的用户名`。

## 日常使用

```bash
# 今日正式发布（中英两条，间隔 2 分钟）
node scripts/x_poster.mjs --plan daily

# 只看文案不发布
node scripts/x_poster.mjs --plan daily --dry-run

# 只发中文条 / 只发英文条
node scripts/x_poster.mjs --plan daily --only zh

# 补发某一天 / 强制重发（默认当天已发过会跳过）
node scripts/x_poster.mjs --plan daily --date 2026-12-20 --force

# 手动发一条自定义文案
node scripts/x_poster.mjs --text "自定义内容 https://map.c2b3.cc.cd/"
```

## 内容轮播

8 个主题按日循环，每个主题下有多条变体随机轮换，避免重复感：

| # | 主题 | 切入点 |
| :-- | :-- | :-- |
| 1 | 时间轴疆域 | 拖动时间轴看疆域分合 |
| 2 | 点城读史 | 一座城 2400 年的沿革 |
| 3 | 人物纪事 | 苏轼、张骞、李杜同行 |
| 4 | 答题小试 | 古地名舆图寻址挑战 |
| 5 | MCP 与 Agent | 零坐标双参数协议 |
| 6 | 技术实现 | 纯静态、VLQ 编码、手机旋转 |
| 7 | 嵌入与复用 | iframe 嵌入、GPL-3.0、CHGIS 例外 |
| 8 | 专题图志 | 静态专题页与事件线 |

改文案 → 编辑 `scripts/x_content_plan.json`。每条变体的 `deep` 字段是深链参数，`text` 里的 `{URL}` 会被替换成完整链接。

## 成本

X API 按条计费：**带链接的推文 $0.20/条**，不带链接 $0.015/条。
每天 2 条都带链接 ≈ **$0.40/天，约 $12/月**。

想降成本就把 `x_content_plan.json` 里某些变体的 `deep` 留空并去掉正文中的 `{URL}`，该条就按无链接计费。

## 排错

| 现象 | 原因 | 处理 |
| :-- | :-- | :-- |
| `缺少凭证` | `~/.x-credentials.json` 不存在或字段不全 | 按上面第 2 步写入 |
| HTTP 401 | 凭证错误或已被重置 | 重新生成四个凭证 |
| HTTP 403 | App 权限不是 Read and Write | 改权限后 Regenerate Access Token |
| `超长：N > 280` | 文案超限 | 精简 `x_content_plan.json` 对应变体 |
| 账号无余额 | 预付费 credits 用尽 | 在 Developer Console 充值 |

## 文件

| 路径 | 说明 |
| :-- | :-- |
| `scripts/x_poster.mjs` | 发帖器，零依赖，Node 内置模块即可 |
| `scripts/x_content_plan.json` | 文案库与轮播配置 |
| `.x-post-log.jsonl` | 发帖记录（date / lang / tweetId / 失败原因），已 gitignore |
| `~/.x-credentials.json` | 凭证，仓库外，已 gitignore |
