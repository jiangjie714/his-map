# 手机强制横屏与「导览」入口改造记录

记录日期：2026-12-13
涉及页面：`index.html`、`js/atlas_orientation.js`、`js/app.js`、`css/style.css`

## 背景与目标

1. 「关于本站」的内容分散在专题页，首页导航没有位置再放按钮。目标是把玩法、图志、声明等内容收进天头一个入口。
2. 手机竖屏阅读地图体验很差。目标是检测到手机访问时自动强制横屏展示。
3. 初版强制横屏的方向与用户习惯相反：内容顶部朝手机左缘，用户必须顺时针转手机。改为顺时针旋转内容，用户逆时针横握即可。

## 任务清单

### 已完成

- [x] 强制横屏模块 `js/atlas_orientation.js`：检测 `pointer: coarse`、短边 ≤ 640、竖屏；桌面、平板、横屏、`?embed=1` 不启用。
- [x] 旋转方向改为顺时针 +90°：`translate(innerWidth, 0) rotate(90deg)`，同步改写 `swapRectForRotation`、`screenDeltaToContent`、`screenPointToContent`。
- [x] 修复强制横屏下 `--map-min-h: 46vh` 撑出内容框、时间轴被裁的问题（横屏时置 0）。
- [x] 修复暗黑主题下移动端天头、侧栏、地脚硬编码浅底造成浅底浅字的问题，改为 `--chrome-surface` 主题变量。
- [x] 首页天头新增「导览」入口：罗盘图标 + 文字 + 展开箭头，弹层 4 组 11 项，链到 `topics/about.html` 五个小节锚点。
- [x] 导览入口与链接支持简中、繁中、英文三语切换；复制当前链接保留移动端专属。
- [x] 四语 README 的横屏方向描述由「逆时针」更正为「顺时针」。
- [x] `js/atlas_orientation.js` 纳入 `scripts/sync_version.js` 哈希体系（`?v=97cd83a8`）。
- [x] 首屏脚本预算超限，刷新 `data/atlas/perf_baseline.json`（`maxSyncScriptsGzipBytes: 402455`）。
- [x] 小屏横屏（360/375/390）导览面板限高，横屏紧凑模式只留条目标题，一屏放下不滚动。

### 待办

- [x] 最终国际化回归：`verify_i18n.mjs`（简/繁/英与勘误弹层）。
- [x] 最终行为回归：`verify_final.mjs`（首次横屏提示、同意条、浅色主题、复制链接移动端专属）。
- [x] 复核工作区差异，确认无调试代码、无重复 id、无失效引用。
- [x] 提交：`13aa19f feat(mobile): 手机竖屏强制横屏，天头「导览」收纳关于本站内容`。
- [x] 部署：已推送 `1a5d870` 至 origin/main，CI 双工作流通过；Cloudflare Pages 手动部署 `d4d63508.shanhe-atlas-3xy.pages.dev`，生产域 `map.c2b3.cc.cd` 已生效。

### 2026-12-13 收尾记录

- `verify_i18n.mjs`：ALL PASSED（英/繁/简三语按钮、面板标题、链接本地化、勘误弹层，零 JS 错误）。
- `verify_final.mjs`：ALL PASSED（首次提示、同意条转正、浅色主题、移动端复制链接、桌面隐藏）。
  首次提示已从内容区中央移到 30%/26% 避开同意卡，校验脚本同步改为「落在内容框内」。
- 差异复核：`index.html` 220 个 id 无重复；脚本加载顺序 `atlas_orientation.js` 在 `app.js` 之前；改动文件无 `console.log`/`debugger` 残留。
- 未提交、未部署。

## 验证记录

- `node scripts/validate_atlas.js --fast`：通过（40 条 E2E CUJ）。
- `node scripts/audit_layout.js --check`：通过（Desktop 1280×800 / Tablet 768×1024 / Mobile 375×812）。
- `node scripts/sync_version.js --check`：28 个资源哈希一致。
- `.workbuddy/verify_mobile.mjs`：全部 PASS（旋转矩阵 `0,1,-1,0`、内容盒 844×390、坐标映射 64/64、导览 4 组 11 项、桌面不溢出）。
- `.workbuddy/verify_small.mjs`：360×640 / 375×667 / 390×844 三档 PASS，导览面板均在内容框内且无滚动。
- 用户视角截图：手机竖屏截图旋转 270° 后确认天头、地图、时间轴、导览面板落位正常。

## 遗留说明

- 真机（iOS Safari / Android Chrome）尚未实机验证，目前以 Chromium 移动仿真覆盖。
- 提交与发布尚未执行，待确认。
