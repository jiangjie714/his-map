# Adsterra 变现验证清单

> 生成日期：2026-12-14。目标：确认「广告到底有没有在进钱」，并记录本次代码侧修复。

## 一、代码侧审计结论（已自动核验）

| 检查项 | 结果 | 证据 |
| --- | --- | --- |
| 广告总开关 | `ads.enabled: true` | `brand.config.js:111` |
| 三个刊位脚本可达 | 带本站 Referer 请求返回真实 Adsterra 脚本（55–88 KB） | `curl` 实测，脚本按 `map.c2b3.cc.cd` 域名锁定 |
| headline（Native Banner） | 已配置且启用 | `brand.config.js:151` |
| rail（300×250 方牌） | 已配置且启用 | `brand.config.js:174` |
| social（Social Bar） | 已配置且启用 | `brand.config.js:201` |
| sheet（浮层刊记） | **有意留空** | 见下方说明 |
| 同意闸门 | 未同意前不注入任何第三方脚本 | `js/consent.js` + `js/ad_slot.js` |

**关键结论：广告脚本是真实、在线、按域名锁定的；配置层面「在投放」。**

## 二、sheet 为什么是空的（不要填）

`brand.config.js:141-146` 明确写明：Adsterra **一个站点只能有一个 Native Banner**，
同一页面重复放置同一代码会冲突，额外代码需客服开通。sheet 位注释也写明
「联盟无对应尺寸，建议只放站内推广」。

结论：**不要把 headline 的脚本复制进 sheet**。那是假库存，且会触发冲突。
只有当你从 Adsterra 后台拿到第二个原生横幅代码（客服开通后），再填入 `ads.slots.sheet.html`。

## 三、本次修复的代码缺陷（真实 bug）

1. **广告曝光从未被计数**：`ad_slot.js` / `consent.js` 调用 `window.atlasTrack(event, payload)`
   统计 fill/view/dismiss，但**全项目没有定义这个函数**，事件被静默丢弃。
   - 修复：`js/atlas_track.js` 新增 `window.atlasTrack` 桥，把事件映射到 worker 已支持的
     `feat` 类型，命名 `ad.<event>.<slot>`（无需改 worker 表结构）。
   - 测试：`scripts/tests/suite_search_runtime.js` 新增广告漏斗断言，并验证删除桥后测试会失败。

2. **统计 Worker 的来源白名单缺当前域名**：`workers/stats/src/index.js` 只接受
   `deanchen.me`，但当前站点是 `map.c2b3.cc.cd`，埋点 beacon 返回 403。
   - 修复：白名单加入 `map.c2b3.cc.cd` 及其 www/http 变体。
   - 测试：`workers/stats/test.js` 新增对当前域名的断言。

## 四、⚠️ 仍需在 Adsterra 后台确认（我无法访问你的后台）

代码侧能证明「广告位接好了」，**不能证明「钱在进账」**——填充率、eCPM、点击单价、
结算阈值都在 Adsterra 后台。请按下面步骤核对：

1. 登录 Adsterra 发布商后台 → **Dashboard / Statistics**
2. 选时间范围（如最近 7 天），核对：
   - **Impressions（展示）**：应 > 0。若为 0 → 脚本没跑或同意闸门没放行。
   - **Fill Rate（填充率）**：反映广告请求有多少返回了广告。低于预期说明流量质量/ geo 问题。
   - **eCPM**：每千次展示收入，地区差异极大。
   - **Revenue（收入）**：确认累计是否已达结算门槛（Adsterra 通常 $100 起付）。
3. 逐个广告位核对（按 ID）：
   - NativeBanner_1 / ID `32826222`（headline）
   - 300x250_1 / ID `32827716`（rail）
   - SocialBar_1 / ID `32827715`（social）
4. 检查 **Campaigns / Traffic quality**：是否被标记为无效流量（会扣量或不结算）。
5. 检查 **Payments**：绑定收款方式（PayPal / Paxum / Wire / 加密货币等），
   否则收入累积但无法提现。

## 五、⚠️ 统计 Worker 的部署现状（需你决定）

- `brand.config.js` 的 `statsEndpoint` 为空 → 自动派生为 `https://stats.map.c2b3.cc.cd/e`。
- 实测 `stats.map.c2b3.cc.cd` **不解析**（DNS 不通）；
  `stats.deanchen.me` 存在但白名单原本不含当前域名（已修代码，但需重新部署）。
- 后果：我们自己的匿名埋点（含本次新增的广告漏斗）目前**不会真正上报**。
- 选项（二选一）：
  - **A. 给 stats worker 加路由** `stats.map.c2b3.cc.cd` 并用 `wrangler deploy` 重新部署；
  - **B. 在 `brand.config.js` 把 `statsEndpoint` 指向已部署的 `https://stats.deanchen.me/e`**
    （白名单已含当前域名，只需重新部署 worker 让新白名单生效）。
- 无论哪种，Adsterra 自己的收入统计**不依赖**这个 worker，它的后台数据是独立的。

## 六、验证命令

```bash
node scripts/validate_atlas.js           # 全站校验（含新增广告漏斗测试）
node scripts/build_commercial.js --check  # 商用版校验
node workers/stats/test.js               # 统计 Worker 校验
```

三项当前均通过（2026-12-14）。
