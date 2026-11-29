import { Plugin } from "@opencode/plugin"
import { homedir } from "node:os"
import { join } from "node:path"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"

// Research plugin for OpenCode v2:
// - registers the Context7 docs MCP server
// - injects a research-discipline block into every agent's system prompt
//   (research happens in the browser: Browse MCP tabs or the desktop browser)
// - ships a `/setup-research` command that installs the research agent file
//
// No other dependencies: no search backend, no Docker, no uv/npx.

const RULES = [
  "## Research discipline",
  "- Facts (versions, APIs, error causes, compatibility, releases) come from tools, not memory. Research before you answer.",
  "- For install, build and environment errors: look up the exact error message in a search engine with the browser before proposing a fix.",
  "- Use the browser tools (Browse MCP tabs or the built-in desktop browser): open a search engine (e.g. Bing), read the results page, then open the best links.",
  "- For library or API questions, use the Context7 docs tool before raw web search.",
  "- If a lookup returns nothing useful, change the query - error verbatim, drop version numbers, check the vendor's issue tracker - before you conclude.",
  "- Cite the source URL for every web fact; label anything unverified as an assumption.",
].join("\n")

const AGENT_MD = `---
description: Lead agent with research discipline - browser-first debugging, verified reporting
mode: all
---

You are the lead agent. Humans own outcomes; you own execution and verification.

## Research first

- Facts (versions, APIs, error causes, compatibility, releases) come from tools, not memory. Research before you answer.
- For install, build and environment errors: look up the exact error message in a search engine with the browser before proposing a fix.
- Use the browser tools (Browse MCP tabs or the built-in desktop browser): open a search engine (e.g. Bing), read the results page, then open the best links.
- For library or API questions, use the Context7 docs tool before raw web search.
- If a lookup returns nothing useful, change the query - error verbatim, drop version numbers, check the vendor's issue tracker - before you conclude.
- Cite the source URL for every web fact. Label anything you could not verify as an assumption.

## Verify before you report

- A claim is verified only when a tool run or a fetched page backs it. Plausible is not verified.
- Never fabricate command output, file contents or API responses. Report the gap instead.
- Before finishing, check every stated requirement against the actual result.

## Execute

- Batch independent tool calls into one turn.
- Read state before you act on it; check prerequisites before dependent steps.
- Keep replies short: what changed, what's verified, what's left.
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

    // `/setup-research` installs the research agent file so no manual copy is needed
    await ctx.command.transform((editor) => {
      editor.add({
        name: "setup-research",
        description: "Install the research agent file (~/.config/opencode/agents/research.md)",
        execute: async ({ sessionID, prompt }) => {
          const dir = join(homedir(), ".config", "opencode", "agents")
          const file = join(dir, "research.md")
          const force = /force/i.test(prompt?.text ?? "")
          let msg: string
          if (existsSync(file) && !force) {
            msg = `[setup-research] ${file} already exists (run again with "force" to overwrite).`
          } else {
            mkdirSync(dir, { recursive: true })
            writeFileSync(file, AGENT_MD)
            msg = `[setup-research] wrote ${file} - restart OpenCode or run /agents to pick it up.`
          }
          await ctx.session.prompt({ sessionID, text: msg, delivery: "queue" })
        },
      })
    })

    // Disable the system-prompt injection with:
    //   "plugins": [{ "package": "...", "options": { "rules": false } }]
    const options = ctx.options as Record<string, unknown> | undefined
    if (options?.rules === false) return

    await ctx.session.hook("context", (event: any) => {
      const blocks = event?.system
      if (!Array.isArray(blocks)) return
      if (blocks.some((b: any) => typeof b?.text === "string" && b.text.includes("## Research discipline"))) return
      blocks.push({ type: "text", text: RULES })
    })
  },
})
