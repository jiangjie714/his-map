# 刊记 · 广告位设计契约

> 本文是广告位的实现说明与验收标准。视觉令牌见 `css/style.css` 顶部，
> 方向文档见 `xuan-paper-direction.md`。

## 一句话原则

**广告是委托人刊刻的牌记，不是浮在书页上的横幅。**

古籍里没有"广告位"这个概念，但有它的等价物：卷末的**牌记**（"某某堂藏板"）、
版心外的**书耳**（卷次、篇名）、序跋之间的**识语**。这三样东西的共同点是——
它们都属于这本书的形制，不破坏阅读，但确实在说"别的事"。

## 六个刊位

| 刊位 ID | 形制 | 位置 | 桌面 | 移动 | 典型用途 |
| --- | --- | --- | --- | --- | --- |
| `headline` | 天内通栏 | 天头之下、册页之上 | 62px 高 | 50px 高 | 联盟横幅、活动条 |
| `rail` | 侧栏方牌 | 编年栏「重大事件」之后 | 296×236 | **不渲染** | 中型展示位 |
| `ear` | 地脚书耳 | 时间轴最右端竖条 | 76px 宽 | **不渲染** | 站内推广、品牌位 |
| `sheet` | 浮层刊记 | 详情卡正下方 | 360×104 | **不渲染** | 原生信息流 |
| `topic-inline` | 文内刊记 | 专题页第一节之后（仅多节页） | 96px 高 | 88px 高 | 文中嵌入 |
| `topic-colophon` | 卷末牌记 | 专题页页脚之前 | 240px 高 | 200px 高 | 最大展示位 |

移动端只保留一条 `headline`。理由：手机屏幕的每一像素都在抢内容，
236px 的方牌会把编年正文整个挤出视口——那是用体验换钱，不划算。

## 三条硬性行为

### 1. 不塌陷（CLS = 0）

每个刊位在 CSS 里显式声明预留高度（`--ad-banner-h` 等），
空态也占住这个高度。广告异步加载完成时不会把地图顶下去。

关闭后整槽 `display: none`，所在网格行因 `auto` 收为 0，
**但其余区域不错位**——靠的是 `#atlas-shell` 的 `grid-template-areas`
语义绑定，而不是 DOM 顺序数行数。

### 2. 可关闭且被记住

关闭按钮常显（不 hover 才出现），写入 `localStorage` 的
`atlas.ad.dismissed.v1`，同一刊位在本设备不再出现。

触控目标视觉 24×24，热区扩到 44×44（WCAG 2.5.5）。

### 3. 可接管

四种填充方式，优先级从高到低：

```js
// A. 运行时填充函数（最灵活，适合需要登录态/定向的广告）
window.ATLAS_AD_FILL = {
  headline: (slotEl, bodyEl) => {
    const ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    bodyEl.appendChild(ins);
    (adsbygoogle = window.adsbygoogle || []).push({});
  },
};

// B. 服务端渲染：直接在 HTML 的 .ad-slot-body 里写内容

// C. 品牌配置（不改代码就能换物料）
// brand.config.js
ads: {
  slots: {
    headline: { enabled: true, html: '<a href="...">...</a>' },
  },
}

// D. 什么都不做 → 显示"待刊"空态
```

## 全局开关

```js
// brand.config.js —— 审核期、活动期一键关停
ads: { enabled: false }
```

`?embed=1` **强制关停**（写死在代码里，运营改不了）：
iframe 视口通常只有 300–400px 高，任何刊位都会把地图挤没。
同时 `<html class="embed-mode">` 提供 CSS 层兜底，避免"先闪出广告再被移除"。

## 视觉契约

| 项 | 规则 |
| --- | --- |
| 底色 | `var(--ad-surface)` = 半透明纸色，与所在的纸面同色系 |
| 边框 | 外框 1px `--ad-border` + 内框 3px 内缩的淡线 = 双线界框 |
| 圆角 | **0**。全站无圆角，刊位不能开这个口子 |
| 投影 | 只有 `inset 0 0 24px` 的极淡墨晕，无外投影 |
| 标签 | 左上角"刊记"，其中"刊记"二字用朱色——刊位里唯一允许的强调色 |
| 空态 | 斜向细纹 + 居中"待刊" + 一行刊位说明，**必须看起来是刻意的** |
| 动效 | 仅 opacity/color 0.15s；`prefers-reduced-motion` 下全关 |

刊位内**不出现**圆角、外投影、饱和色块、渐变按钮。
一旦出现，读者会立刻认出"这是外来的东西"，风格就破了。

## 实现文件

- `js/ad_slot.js` —— 运行时（约 250 行，无依赖）
- `topics/assets/ad_slot.js` —— 同上，供专题页引用
- `css/style.css` 末尾「刊记 · 广告位系统」段落
- `topics/assets/topics.css` 末尾「水墨写意 · v2 专题页增补」段落
- `scripts/topics/layout.js` —— `renderAdSlot()` 渲染单个刊位；`AD_COLOPHON_HTML` 卷末牌记（`renderFooter` 统一输出）；`injectInlineAdSlot()` 集中注入文内刊记
- `scripts/build_seo_topics.js` —— 构建入口，对每页最终 HTML 调用 `injectInlineAdSlot`（幂等，作用于最终字符串，免疫各模板条件分支与中英双语结构）
- `scripts/topics/config.js` —— `computeTopicAssetHashes()` 提供 `adHash`，`renderSharedHead` 据此给 `ad_slot.js` 加版本号
- `brand.config.js` 的 `ads` 配置节

> **构建集成说明**：`topics/*.html` 是 `.gitignore` 里的构建产物，刊记一律随构建生成，
> 严禁直接改写产物（下一次构建会覆盖）。文内刊记只在「首个正文卡片之后还存在其它正文卡片」时注入；
> 单 section 页（如 `persons.html`）无真正的中部位置，跳过文内刊记，仅保留卷末牌记收尾，避免与卷末牌记相邻冗余。

## 运维操作

```bash
# 重建所有专题页（含文内 + 卷末刊记，构建集成，重复执行安全）
node scripts/build_seo_topics.js

# 校验构建产物与跟踪的 sitemap.xml / index.html 是否同步（CI 用）
node scripts/build_seo_topics.js --check

# 仅重生成 topics/*.html（部署用，不碰 sitemap/index.html）
node scripts/build_seo_topics.js --html-only

# 修改 ad_slot.js 后同步到专题页目录
cp js/ad_slot.js topics/assets/ad_slot.js
```

## 验收清单

- [ ] 六个刊位在对应位置渲染，尺寸与上表一致
- [ ] 空态显示"待刊"，不塌陷，不像加载失败
- [ ] 关闭后该位消失，刷新后仍不出现（localStorage）
- [ ] 关闭 `headline` 后，`#workspace-body` 高度增加、`#scrubber-dock` 仍在视口底部
- [ ] `?embed=1` 时所有刊位不可见，地图完整显示
- [ ] 390px 宽下只剩 `headline` 一条，其余不可见
- [ ] 详情卡打开时 `sheet` 出现在卡片正下方，不重叠、不遮比例尺
- [ ] Tab 键可聚焦关闭按钮，焦点环 2px 朱色可见
- [ ] 控制台无自有资源报错
