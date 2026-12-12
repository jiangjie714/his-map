# 发布 `jiangshan-atlas-mcp` 到 npm 与 MCP 目录

本目录是一个**自包含的零依赖 npm 包**，把仓库根目录的 `scripts/mcp_server.js` 发布成
`npx -y jiangshan-atlas-mcp` 一行命令可用。

> 包内 `dist/` 是**构建产物**，已 gitignore。任何时候都不要手工编辑，改仓库根目录的源文件后重新同步。

## 目录结构

```
packages/mcp/
├── package.json          # bin / files / prepack 配置
├── bin/
│   └── jiangshan-atlas-mcp.js   # 入口：require dist/scripts/mcp_server.js 并调用 serveStdio()
├── scripts/
│   └── sync_payload.js   # 把仓库源文件复制进 dist/，重建 js/ scripts/ data/ 相对结构
├── test/
│   └── smoke.js          # 冒烟测试：initialize + tools/list + 两个真实查询
├── README.md             # npm 页面正文
└── dist/                 # 生成的载荷（约 5.8 MB / 23 个文件），不提交
```

## 为什么需要 `dist/`

`mcp_server.js` 通过 `path.resolve(__dirname, '..')` 读取同级的 `js/`、`data/sources/`、
`scripts/sync_version.js`。发布到 npm 后这些路径不在包里，因此 `sync_payload.js`
把全部依赖按原相对路径镜像到 `dist/`，让服务端代码**一行不改**就能运行。

打包清单在 `scripts/sync_payload.js` 的 `FILES` 数组里。**如果仓库的
`CONTROLLER_SCRIPTS` 增加了新脚本，同步脚本会直接报错提示补齐清单**，避免发出缺数据的包。

## 本地验证

```bash
cd packages/mcp
npm run sync              # 生成 dist/
npm test                  # 冒烟：initialize → tools/list → inspect_place → search_atlas
npm run sync -- --check   # 校验 dist/ 与源文件一致
npm pack                  # 产出 jiangshan-atlas-mcp-<version>.tgz
```

`prepack` 钩子会自动执行 `sync`，因此 `npm publish` 前无需手动构建。

## 发布步骤

```bash
cd packages/mcp
npm version patch          # 或 minor/major；会触发 sync + 生成新 tarball
npm publish --access public
```

> 若 `jiangshan-atlas-mcp` 名称被占用，改 `package.json` 的 `name`（例如加作用域
> `@yourname/jiangshan-atlas-mcp`）并同步 `README.md`、`README_ZH.md` 里的 `npx` 示例。

## 提交到 MCP 目录（可选，但能持续带来外链与流量）

1. **MCP Registry（官方）**：按 <https://modelcontextprotocol.io/registry> 说明，
   发布后在 `server.json` 声明 `name`、`packages[].registryType: "npm"` 与包名。
2. **awesome-mcp-servers**：向 <https://github.com/punkpeye/awesome-mcp-servers> 提 PR，
   分类建议放在 `Historical / Geography` 或 `Data & Knowledge`。
3. **客户端插件目录**：
   - Cursor：`~/.cursor/mcp.json` 文档站提 issue/PR 补充示例；
   - Claude Desktop：在 MCP servers 列表提交配置片段；
   - Windsurf / Gemini CLI 同理。
4. 每个目录都要求**真实可运行**，所以务必先用 `npx -y jiangshan-atlas-mcp` 在干净机器验证。

## 维护注意

- `package.json` 的 `version` 目前与站点的 `SERVER_VERSION` 对齐（1.6.0）。站点大版本升级时
  记得同步。
- 数据体积（5.8 MB 解包 / 1.9 MB tarball）主要来自 `js/atlas_snapshots.js` 与 `js/app.js`。
  若未来想做「轻量版」，可考虑按朝代拆分快照，但当前体积仍远低于 npm 的 100 MB 限制。
- License 为 MIT；数据版权归上游贡献者，`README.md` 已注明。
