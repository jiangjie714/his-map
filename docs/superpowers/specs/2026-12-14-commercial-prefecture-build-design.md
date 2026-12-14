# 商用版剔除 CHGIS 郡州府图层 — 设计说明

日期：2026-12-14
状态：已实现并验证（2026-12-14）。用户于 m00328「开始执行吧」确认实施；默认非商用版行为不变，商用版由 `node scripts/build_commercial.js` 构建、`--check` 校验（237 快照、prefecture 层为空、CHGIS grep=0、28 项哈希资源全部解析、5 个测试套件通过）。

## 意图与原因

站点 `map.c2b3.cc.cd` 已挂载 Adsterra 广告（含收入），属于商业使用。项目唯一点缀 GPL-3.0 的例外是 `prefectures`（郡/州/府）几何层：它源自 CHGIS V6 + Hartwell，授权为「仅限学术非商业、不得再分发」，**不适用 GPL-3.0**。因此当前公开站点同时踩中两条红线：商用 + 将受限制数据通过网络分发。

目标：让**商用站点**彻底不含 CHGIS 几何字节，同时保留政体轮廓、手绘 regions、地名/沿革/行迹/quiz 等全部合规能力；并保留一份完整的非商用版本用于科普。

## 目标 / 非目标 / 反目标

- 目标 G1：商用部署物（`js/*.js`、`js/snapshots/*.js`、`data/atlas/*.geojson`）中不存在 CHGIS 郡级几何字节，grep `CHGIS` 为 0。
- 目标 G2：政体、一级政区（regions）、地名、人物行迹、quiz、搜索、API 在商用版正常工作。
- 目标 G3：非商用完整版仍可构建（默认行为不变），保留全量图层。
- 非目标 N1：不重写前端交互逻辑（app.js 渲染、搜索、基因谱系均对空列表天然兜底）。
- 非目标 N2：不改造 `export_geojson.js`（它已默认排除郡级）。
- 反目标 A1：绝不用「运行时隐藏 / 前端开关」代替构建期剔除——只要字节在产物里，仍属网络分发，不合规。

## 约束与证据

1. CHGIS V6 EULA（Harvard Dataverse API，一手证据）：第 3 条仅限非商业学术/教育，商用需 Management Committee 单独协议；第 5 条禁止整体纳入公开作品、禁止任何形式商用/重新打包、禁止互联网分发。
2. 数据可分离性（已核实）：全库 prefectures 独立 feature 3401 个，polities 2367 个（与 pref 重叠 **0**），regions 1149 个（与 pref 重叠 **82**）。剔除规则可精确定义，不误伤 GPL 图层。
3. 编码结构（已读 `scripts/build_atlas.js`）：`encodeBundle(doc,{keys,isBoot})` 消费 `doc.features`/`doc.snapshots`；每个 snapshot 的 `polities`/`prefectures`/`regions` 是 feature 索引列表；bundle 内嵌 `LICENSE_NOTICE` 常量（含 CHGIS 字样），由 `bundlePrefix` 注入。
4. 前端兜底（已读 `js/app.js`）：`_renderPrefecturesLayer` 对空/undefined 的 `prefectures` 走清空分支；夏商周等 7 个快照本就无该层，先例有效。
5. 叙事文本里的 `prefecture` 字样（`i18n_dict.js` 214 处、`lore_detail.js` 79 处）是事件/地名叙述，非几何，保留合规。
6. 当前 git 工作树脏（`.gitignore`、`docs/X_AUTOPOST.md`、`scripts/x_*` 未提交），实施时不触碰这些文件。

## 方案（已选：构建期剔除 + 双版本）

采用方式：**给 `scripts/build_atlas.js` 增加 `--commercial` 模式**，生成一套不含郡级几何的产物；默认模式不变（保留完整版）。

否决的方式：
- 运行时 CSS/开关隐藏 —— 违反反目标 A1（字节仍被分发）。
- 直接改源数据删除 —— 破坏非商用完整版与 GPL 来源完整性。
- 申请 CHGIS 商业授权（路径 C）—— 逐案谈判、周期成本不可控，作为并行中长期选项，不作为本次上线前置。

## 决定要做的事（How）

### 1. `scripts/build_atlas.js`
- 新增 `const COMMERCIAL = ARGS.includes('--commercial')`（在 main/args 解析处）。
- 新增函数 `stripPrefectures(doc)`（纯函数，不改入参）：
  - 收集被任意 snapshot 的 `prefectures` 列表引用的 feature 索引集合 `prefOnly`；
  - 从中减去被任意 `polities` 或 `regions` 列表引用的索引（保留 82 个共享 feature 及全部政体 feature）；
  - 返回新文档：`features` 过滤掉 `prefOnly`；每个 snapshot 若为对象则删除 `prefectures` 键与 `prefRef` 键；`regions` 保持。
  - 注意：过滤 features 后必须**重映射索引**（旧索引 -> 新索引），并同步改写所有 snapshot 列表中的引用编号，否则 bundle 解码会错位。
- `encodeBundle` 在 COMMERCIAL 下使用被 strip 的文档；因此 `r`（ring）、`f`（feature）、`d`（snapshot）三张表均不含郡级几何。
- `LICENSE_NOTICE` 在 COMMERCIAL 下用不含 CHGIS 的版本（保留 GPL 与「示意性边界」声明）。
- `--check` 在 COMMERCIAL 模式下比对商业产物（可选增强；最低限度保证默认 `--check` 不受影响）。
- `--help` 增加 `--commercial` 说明。

### 2. 生成商业产物（两套并存）
- 默认（非商用完整版）：`node scripts/build_atlas.js` 仍写 `js/atlas_snapshots.js`、`js/atlas_boot.js`、`js/snapshots/*.js` —— 不变。
- 商用版：COMMERCIAL 模式把产物写到**独立目录**，不覆盖完整版，例如 `dist/commercial/js/{atlas_snapshots.js,atlas_boot.js,snapshots/*.js}`。部署商用站时以该目录的 js 替换站点 js（或部署脚本拷贝覆盖）。
- 具体输出目录在实施时确定并写回本文档；原则：不覆盖源、不覆盖完整版产物。

### 3. 商用版数据文件
- 商用部署物中包含 `data/atlas/*.geojson` 时应排除含郡级 feature 的文件或剔除其中的 prefecture feature。实际部署：Cloudflare Pages 以仓库根为输出目录，源 `.geojson` 会被一并发布，故需在商用构建/部署流程中移除或屏蔽这些数据（例如部署脚本删除 `data/atlas` 中的郡级 feature 或整个目录）。实施时确定并写回。

### 4. 测试与基线
- `scripts/tests/suite_api_search.js` 的 `PREFECTURE_FREE_SNAPS` 在商用测试中从 7 个扩展为全部快照（或测试对空列表跳过）。
- `data/atlas/prefecture_baseline.json` 仅非商用版使用，商用版校验跳过。

### 5. 文档
- `data/atlas/README.md` 与 `README.md` 增补一句商用版构建方式（不改动授权事实陈述）。

## 留给实施者的判断（builder 可自行决定，已标注为我的选择）

- 输出目录命名：`dist/commercial/`（我的选择，避免覆盖完整版）。
- 索引重映射实现：两遍法（先建 old->new 映射，再改写引用）。
- 是否在 `--check` 中加商业校验：加一个轻量 grep 断言（bundle 内无 `CHGIS` 字样）即可。

## 验证（实施后必跑）

1. `node scripts/build_atlas.js --check` —— 默认完整版仍一致。
2. 商用产物生成后：`grep -c CHGIS dist/commercial/js/*.js` → 0。
3. 商用产物解码自检：Node 环境加载 bundle，抽查若干快照 `prefectures` 为空、polities/regions 数量完整。
4. 浏览器（ego-browser）切换若干朝代：无郡级边界，政体/地名/行迹/quiz/搜索正常。
5. `scripts/tests/` 全套通过；对空郡级无回归。
6. `git status` 确认未触碰用户已有的脏文件。
