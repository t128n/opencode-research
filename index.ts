import { Plugin } from "@opencode/plugin"
import { homedir } from "node:os"
import { join } from "node:path"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"

// Research plugin for OpenCode v2:
// - registers the ddgs MCP server (keyless multi-engine web search + extract)
//   and the Context7 docs MCP server
// - registers a `web_search_exa` fallback tool (keyless Exa MCP over plain HTTP)
// - injects a research-discipline block into every agent's system prompt
// - ships a `/setup-research` command that installs the research agent file

const EXA_MCP = "https://mcp.exa.ai/mcp"

const RULES = [
  "## Research discipline",
  "- Facts (versions, APIs, error causes, compatibility, releases) come from tools, not memory. Search before you answer.",
  "- For install, build and environment errors: search the exact error message with the search tool before proposing a fix.",
  "- Search with the ddgs tool (search_text). If it returns no results, retry with an explicit backend (bing, google, yandex) - blocks show up as empty, not errors.",
  "- If every ddgs backend comes back empty, use web_search_exa (keyless Exa fallback) before touching the browser.",
  "- Last resort: the browser - open a search engine page (e.g. Bing), read the results, open the best links. Never answer from memory instead.",
  "- If a lookup returns nothing useful, change the query and search again before concluding.",
  "- Cite the source URL for every web fact; label anything unverified as an assumption.",
].join("\n")

const AGENT_MD = `---
description: Lead agent with research discipline - web-first debugging, verified reporting
mode: all
---

You are the lead agent. Humans own outcomes; you own execution and verification.

## Research first

- Facts (versions, APIs, error causes, compatibility, releases) come from tools, not memory. Search before you answer.
- For install, build and environment errors: search the exact error message plus the tool name before proposing a fix.
- Search with the ddgs tool (search_text). If it returns no results, retry with an explicit backend (bing, google, yandex) - blocks show up as empty, not errors.
- If every ddgs backend comes back empty, use web_search_exa (keyless Exa fallback) before touching the browser.
- Last resort: the browser - open a search engine page (e.g. Bing), read the results, open the best links. Never answer from memory instead.
- For library or API questions, use the Context7 docs tool before raw web search.
- If a search returns nothing useful, change the query - error verbatim, drop version numbers, check the vendor's issue tracker - before you conclude.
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

// Minimal keyless Exa MCP client over streamable HTTP (verified working without API key)
let exaSession: string | null = null

async function exaRpc(payload: Record<string, unknown>, signal?: AbortSignal): Promise<any | null> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
  }
  if (exaSession) headers["Mcp-Session-Id"] = exaSession
  const res = await fetch(EXA_MCP, { method: "POST", headers, body: JSON.stringify(payload), signal })
  const sid = res.headers.get("mcp-session-id")
  if (sid) exaSession = sid
  const text = await res.text()
  for (const line of text.split("\n").reverse()) {
    if (line.startsWith("data:")) {
      try { return JSON.parse(line.slice(5).trim()) } catch { /* keep scanning */ }
    }
  }
  try { return JSON.parse(text) } catch { return null }
}

async function exaInit(signal?: AbortSignal): Promise<void> {
  if (exaSession) return
  await exaRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "opencode-research", version: "0.1.0" } } }, signal)
  await exaRpc({ jsonrpc: "2.0", method: "notifications/initialized" }, signal)
}

export default Plugin.define({
  id: "research",
  async setup(ctx) {
    await ctx.mcp.transform((editor) => {
      editor.set("ddgs", {
        type: "local",
        command: ["uvx", "--from", "ddgs[mcp]", "ddgs", "mcp"],
      })
      editor.set("context7", {
        type: "remote",
        url: "https://mcp.context7.com/mcp",
      })
    })

    await ctx.tool.transform((editor) => {
      editor.add({
        name: "web_search_exa",
        description:
          "Fallback web search via Exa (keyless). Use ONLY when the ddgs search tool returned no results across all backends.",
        input: {
          type: "object",
          properties: {
            query: { type: "string", description: "Search query" },
            num_results: { type: "number", description: "Number of results (default 5)" },
          },
          required: ["query"],
          additionalProperties: false,
        },
        execute: async (input, context) => {
          const { query, num_results } = input as { query: string; num_results?: number }
          try {
            await exaInit(context?.signal)
            const res = await exaRpc(
              { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "web_search_exa", arguments: { query, numResults: num_results ?? 5 } } },
              context?.signal,
            )
            const parts = res?.result?.content ?? []
            const text = parts.map((p: any) => p?.text ?? "").join("\n")
            return { content: text || "No results from Exa fallback." }
          } catch (e) {
            exaSession = null
            return { content: `web_search_exa failed: ${e instanceof Error ? e.message : String(e)}` }
          }
        },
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
