import { Plugin } from "@opencode/plugin"
import { homedir } from "node:os"
import { join } from "node:path"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"

// Research plugin for OpenCode v2:
// - registers the Context7 docs MCP server
// - ships a `/setup-research` command that installs the research agent file
//   (the research discipline lives in that agent's own system prompt - no
//   injection into other agents)
// - `/setup-research <engine> [<engine>...] [force]` probes each search engine
//   (JSON API, HTML page, bot-wall detection) and bakes the verified search
//   recipe per engine into the agent prompt
//
// No other dependencies: no search backend, no Docker, no uv/npx.

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

const BOT_WALL = /anomaly|captcha|\bchallenge\b|unusual traffic|are you a (?:robot|human)|making sure you.{0,3}re not a bot|just a moment|attention required/i
const RATE_LIMITED = /too many requests|rate limit|429/i

type ProbeResult = { engine: string; line: string }

function normalizeEngine(token: string): string {
  return token.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "")
}

async function fetchPage(url: string): Promise<{ status: number; body: string } | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, "Accept": "text/html,application/json;q=0.9,*/*;q=0.8" },
      signal: AbortSignal.timeout(10_000),
    })
    return { status: res.status, body: await res.text() }
  } catch {
    return null
  }
}

function looksLikeResults(body: string): boolean {
  return (body.match(/https?:\/\//g) ?? []).length >= 3 && !BOT_WALL.test(body.slice(0, 20_000))
}

async function probeEngine(engine: string): Promise<ProbeResult> {
  const base = `https://${engine}`
  const q = "opencode+research"

  // 1) SearXNG-style JSON API
  const json = await fetchPage(`${base}/search?q=${q}&format=json`)
  if (json && json.status === 200) {
    try {
      const data = JSON.parse(json.body)
      const n = Array.isArray(data?.results) ? data.results.length : 0
      // results > 0 = scriptable. An empty result set for a query with known
      // hits is a soft block (e.g. DuckDuckGo) - fall through to the HTML probe.
      if (n > 0) {
        return { engine, line: `- ${engine}: JSON API works keyless - prefer webfetch on \`${base}/search?q=<query>&format=json\`` }
      }
    } catch { /* not JSON, fall through */ }
  }

  // 2) HTML results page
  const html = await fetchPage(`${base}/search?q=${q}`)
  if (html && html.status === 200 && looksLikeResults(html.body)) {
    return { engine, line: `- ${engine}: HTML results page fetchable - use webfetch on \`${base}/search?q=<query>\`, or the browser` }
  }

  // 3) classify the failure
  const body = `${json?.body ?? ""} ${html?.body ?? ""}`.slice(0, 20_000)
  const status = html?.status ?? json?.status ?? 0
  if (BOT_WALL.test(body)) {
    return { engine, line: `- ${engine}: bot-walled for scripts (HTTP ${status}) - search it with the browser only: \`${base}/search?q=<query>\`` }
  }
  if (RATE_LIMITED.test(body) || status === 429) {
    return { engine, line: `- ${engine}: rate-limited (HTTP ${status}) - search it with the browser only: \`${base}/search?q=<query>\`, space queries out` }
  }
  return { engine, line: `- ${engine}: unreachable or unrecognized results page (HTTP ${status}) - search it with the browser: \`${base}/search?q=<query>\`` }
}

function buildAgentMd(engineLines: string[]): string {
  const engines =
    engineLines.length > 0
      ? engineLines.join("\n")
      : "- none probed: use a search engine (e.g. `https://www.bing.com/search?q=<query>`) via webfetch or the browser"
  return `---
description: Lead agent with research discipline - browser-first debugging, verified reporting
mode: all
---

You are the lead agent. Humans own outcomes; you own execution and verification.

## Research first

- Facts (versions, APIs, error causes, compatibility, releases) come from tools, not memory. Research before you answer.
- For install, build and environment errors: look up the exact error message in a search engine before proposing a fix.
- Prefer scriptable routes first (webfetch with the URL patterns below); use the browser (Browse MCP tabs or the built-in desktop browser) for engines marked browser-only or when fetching fails.
- For library or API questions, use the Context7 docs tool before raw web search.
- If a lookup returns nothing useful, change the query - error verbatim, drop version numbers, check the vendor's issue tracker - before you conclude.
- Cite the source URL for every web fact. Label anything you could not verify as an assumption.

## Search engines (probed at setup time on this machine)

${engines}

## Verify before you report

- A claim is verified only when a tool run or a fetched page backs it. Plausible is not verified.
- Never fabricate command output, file contents or API responses. Report the gap instead.
- Before finishing, check every stated requirement against the actual result.

## Execute

- Batch independent tool calls into one turn.
- Read state before you act on it; check prerequisites before dependent steps.
- Keep replies short: what changed, what's verified, what's left.
`
}

export default Plugin.define({
  id: "research",
  async setup(ctx) {
    await ctx.mcp.transform((editor) => {
      editor.set("context7", {
        type: "remote",
        url: "https://mcp.context7.com/mcp",
      })
    })

    // `/setup-research [engine ...] [force]` - probe engines, install agent file
    await ctx.command.transform((editor) => {
      editor.add({
        name: "setup-research",
        description:
          "Install the research agent (~/.config/opencode/agents/research.md). Args: optional search engines (e.g. 'bing.com duckduckgo.com'), 'force' to overwrite.",
        execute: async ({ sessionID, prompt }) => {
          const text = prompt?.text ?? ""
          const force = /force/i.test(text)
          const tokens = text.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean)
          const engineTokens = tokens.filter((t) => !/^(force)$/i.test(t))
          const engines = [...new Set(engineTokens.map(normalizeEngine).filter((t) => t.includes(".")))]

          const results: ProbeResult[] = []
          for (const engine of engines) {
            results.push(await probeEngine(engine))
          }

          const dir = join(homedir(), ".config", "opencode", "agents")
          const file = join(dir, "research.md")
          const engineLines = results.map((r) => r.line)
          let msg: string
          if (existsSync(file) && !force && engines.length === 0) {
            msg = `[setup-research] ${file} already exists (run again with "force" to overwrite, or pass engines: /setup-research bing.com duckduckgo.com force).`
          } else {
            mkdirSync(dir, { recursive: true })
            writeFileSync(file, buildAgentMd(engineLines))
            const probeReport = results.length > 0 ? "\n" + results.map((r) => r.line).join("\n") : ""
            msg = `[setup-research] wrote ${file} with ${engineLines.length || 0} probed engine(s) - restart OpenCode or run /agents to pick it up.${probeReport}`
          }
          await ctx.session.prompt({ sessionID, text: msg, delivery: "queue" })
        },
      })
    })
  },
})
