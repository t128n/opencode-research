# opencode-research

OpenCode plugin that gives every agent a research discipline and the tools to act on it.

- Registers two MCP servers globally:
  - `duckduckgo` — web search, no API key (`npx duckduckgo-mcp-server`)
  - `context7` — library/API docs (`https://mcp.context7.com/mcp`)
- Injects a short research-discipline block into every agent's system prompt:
  search before answering, verify before reporting, cite sources, and fall back
  to a search-engine page in the browser when the search tool fails.
- Ships a `research` agent (`agents/research.md`) with the same discipline as its
  full system prompt. The plugin API can modify but not create agents, so the
  markdown file is installed separately.

## Requirements

- OpenCode v2 (tested with 2.3.0)
- Node/npx for the DuckDuckGo MCP server

## Install

Global plugin + global agent:

```sh
git clone https://github.com/t128n/opencode-research ~/.config/opencode/plugins/research
cp ~/.config/opencode/plugins/research/agents/research.md ~/.config/opencode/agents/research.md
opencode service restart
```

Per-project alternative: clone anywhere and reference it in `opencode.jsonc`:

```jsonc
{
  "plugins": ["/path/to/opencode-research"]
}
```

Verify: `opencode mcp list` does not show plugin-registered servers — check the
server log instead (`~/.local/share/opencode/log/`) for
`mcp connected server=duckduckgo` and `server=context7`.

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

- #1 DuckDuckGo search is unreliable (anti-bot wall); browser fallback carries the load
- #2 Investigations use more tool calls than comparable agents
- #3 Agent file must be installed separately (plugin API cannot create agents)
- #4 Not yet published to npm (`opencode plugin add` shape is ready)
