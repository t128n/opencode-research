import { Plugin } from "@opencode/plugin"
import { homedir } from "node:os"
import { join } from "node:path"
import { mkdirSync, writeFileSync } from "node:fs"

// Research plugin for OpenCode v2:
// - registers the Context7 docs MCP server
// - installs the /setup-research command (a plain OpenCode markdown command,
//   see commands/setup-research.md) into ~/.config/opencode/commands/.
//   The command probes search engines (scripts/probe-engines.sh) and installs
//   the research agent file; the plugin re-writes the command file on every
//   load so it stays in sync with this repo.
//
// No other dependencies: no search backend, no Docker, no uv/npx.

const SETUP_COMMAND = `---
description: Probe search engines and install the research agent file
---

\`/setup-research\` report (the script probed the engines and installed ~/.config/opencode/agents/research.md):

!\`bash "$HOME/.config/opencode/plugins/research/scripts/probe-engines.sh" $ARGUMENTS\`

If the report says the file already exists and was skipped, tell the user to re-run with "force". Otherwise confirm the probed engines and their verdicts in one or two lines.
`

export default Plugin.define({
  id: "research",
  async setup(ctx) {
    await ctx.mcp.transform((editor) => {
      editor.set("context7", {
        type: "remote",
        url: "https://mcp.context7.com/mcp",
      })
    })

    // Keep /setup-research in sync (command files reload automatically on save)
    const dir = join(homedir(), ".config", "opencode", "commands")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "setup-research.md"), SETUP_COMMAND)
  },
})
