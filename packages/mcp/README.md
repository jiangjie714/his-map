# jiangshan-atlas-mcp

Zero-dependency [Model Context Protocol](https://modelcontextprotocol.io) server for
**[江山时序 / Jiangshan Historical Atlas](https://deanchen.me/jiangshan-map/)** — a 2,400-year
historical geography atlas of China (403 BCE – 2026 CE).

It answers questions like *"where was 黄州 in 1082, who ruled, and what happened there?"*
with structured data and a shareable deep link, so LLM agents never have to guess coordinates.

## Quick start

```bash
npx -y jiangshan-atlas-mcp
```

Add it to your MCP client config (Claude Desktop, Cursor, Windsurf, Gemini CLI, …):

```json
{
  "mcpServers": {
    "jiangshan-atlas": {
      "command": "npx",
      "args": ["-y", "jiangshan-atlas-mcp"]
    }
  }
}
```

## Tools

| Tool | Description |
| :--- | :--- |
| `inspect_place({ year, place, lang? })` | Reigning monarch & era, controlling polity, macro-region (dao/lu/province), prefecture (jun/zhou/fu), modern province/city, 2,400-year place lore, and a deep-link URL. Supports multi-stop routes (`"剑外,巴峡,巫峡,襄阳,洛阳"`) and converging routes. |
| `inspect_person({ person, stop?, lang? })` | Spatio-temporal chronicle of a historical figure or monarch, with deep-link URL. |
| `search_atlas({ query, limit?, lang? })` | Search cities, passes, landmarks, figures, era names and chronicled events across all dynasties. |

`year` accepts integers or strings; negative values are BCE (there is no year 0).
`lang` accepts `zh` (default), `en`, or `zh-Hant`.

## Example

```jsonc
// inspect_place({ "year": 1082, "place": "黄州" })
{
  "year": 1082,
  "era": "北宋神宗·元丰五年",
  "dynasty": { "key": "beisong", "title": "北宋", "seat": "东京开封府", "span": [960, 1127] },
  "place": "黄州",
  // … polity, prefecture, modern location, lore, url
}
```

## Notes

- **Zero runtime dependencies** — pure Node.js ≥ 18, stdio transport.
- **Read-only** — the server never writes files or makes network calls.
- **Offline** — all map, lore and chronology data ships inside the package (~5.8 MB unpacked).

## License

MIT. Historical geography data © the Jiangshan Atlas project contributors.
