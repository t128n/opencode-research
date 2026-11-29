# opencode-research

OpenCode plugin that gives every agent a research discipline and the tools to act on it.

- Registers two MCP servers globally:
  - `ddgs` — keyless multi-engine web search + page extraction (`uvx --from "ddgs[mcp]" ddgs mcp`); backends: bing, google, yandex, duckduckgo, mojeek, …
  - `context7` — library/API docs (`https://mcp.context7.com/mcp`)
- Registers a `web_search_exa` custom tool — keyless Exa fallback for when every ddgs backend comes back empty
- Injects a research-discipline block into every agent's system prompt:
  search before answering, retry blocked searches with an explicit backend, verify
  before reporting, cite sources, browser/Bing as last resort.
- Ships a `research` agent (`agents/research.md`) with the same discipline as its
  full system prompt. The plugin API can modify but not create agents, so the
  `/setup-research` command writes the file for you.

## Requirements

- OpenCode v2 (tested with 2.3.0)
- `uv` on PATH for the ddgs MCP server (e.g. `mise use -g uv` or `pip install uv`)

## Install

Global plugin:

```sh
git clone https://github.com/t128n/opencode-research ~/.config/opencode/plugins/research
opencode service restart
```

Then run `/setup-research` once in any session — it writes the research agent to
`~/.config/opencode/agents/research.md` (run `/setup-research force` to update an
existing file).

Per-project alternative: clone anywhere and reference it in `opencode.jsonc`:

```jsonc
{
  "plugins": ["/path/to/opencode-research"]
}
```

Verify: `opencode mcp list` does not show plugin-registered servers — check the
server log instead (`~/.local/share/opencode/log/`) for
`mcp connected server=ddgs` and `server=context7`.

## Search fallback ladder

1. `search_text` (ddgs MCP) — multi-engine metasearch, keyless
2. Empty result → retry with explicit `backend` (`bing`, `google`, `yandex`) — engine blocks show up as empty, not errors
3. Still empty → `web_search_exa` (keyless Exa)
4. Still nothing → browser: search-engine page (e.g. Bing), read results, open the best links

## Options

Disable the system-prompt injection (e.g. when project AGENTS.md already covers
the rules):

```jsonc
{
  "plugins": [
    { "package": "/path/to/opencode-research", "options": { "rules": false } }
  ]
}
```

## Known issues

- #1 Durable search backend decision (Brave key / self-hosted SearXNG) — keyless ladder works today
- #4 Not yet published to npm (`opencode plugin add` shape is ready)
- #5 Defuddle-based `web_extract` tool (CLI verified, needs plugin dependency story)
