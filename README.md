# opencode-research

OpenCode plugin that gives every agent a research discipline and the tools to act on it.

- Registers the `context7` MCP server — library/API docs (`https://mcp.context7.com/mcp`)
- Ships a `research` agent (`agents/research.md`) whose full system prompt is the
  research discipline: research in the browser before answering (Browse MCP tabs
  or the built-in desktop browser), cite sources, verify before reporting.
  Other agents are untouched. The plugin API can modify but not create agents,
  so the `/setup-research` command writes the file for you.

No other dependencies — no search backend, no Docker, no uv/npx.

## Requirements

- OpenCode v2 (tested with 2.3.0)
- For browser research: the [Browse](https://opencode.ai/product/browse) MCP
  (Chrome extension + `browse install`) or OpenCode Desktop's built-in browser

## Install

```sh
git clone https://github.com/t128n/opencode-research ~/.config/opencode/plugins/research
opencode service restart
```

Then run `/setup-research` once in any session — it probes search engines and
writes the research agent to `~/.config/opencode/agents/research.md`. That's it.

The plugin installs `/setup-research` as a plain OpenCode command
(`~/.config/opencode/commands/setup-research.md`) and keeps it in sync on every
load. It accepts engine hosts, probes each one (JSON API → HTML page → bot-wall
check) via `scripts/probe-engines.sh`, and bakes the verified recipe per engine
into the agent prompt:

```sh
/setup-research bing.com duckduckgo.com search.example.com
/setup-research bing.com duckduckgo.com force   # overwrite an existing file
```

Per-project alternative: clone anywhere and reference it in `opencode.jsonc`:

```jsonc
{
  "plugins": ["/path/to/opencode-research"]
}
```

Verify: `opencode mcp list` does not show plugin-registered servers — check the
server log instead (`~/.local/share/opencode/log/`) for
`mcp connected server=context7`.

## How research works

1. Look up the exact error message / question in a search engine (e.g. Bing) via the browser
2. Read the results page, open the best links
3. Library/API questions go through Context7 first
4. Cite the source URL for every web fact; never answer from memory

## Known issues

Tracked on GitHub: https://github.com/t128n/opencode-research/issues
