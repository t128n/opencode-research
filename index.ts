import { Plugin } from "@opencode/plugin"

// Registers the DuckDuckGo search + Context7 docs MCP servers globally and
// injects a short research-discipline block into every agent's system prompt.

const RULES = [
  "## Research discipline",
  "- Facts (versions, APIs, error causes, compatibility, releases) come from tools, not memory. Search before you answer.",
  "- For install, build and environment errors: search the exact error message with the search tool before proposing a fix.",
  "- If a lookup returns nothing useful, change the query and search again before concluding.",
  "- If no search tool is available or it fails, fall back to the browser: search engine page (e.g. Bing), read the results, open the best links. Never answer from memory instead.",
  "- Cite the source URL for every web fact; label anything unverified as an assumption.",
].join("\n")

export default Plugin.define({
  id: "research",
  async setup(ctx) {
    await ctx.mcp.transform((editor) => {
      editor.set("duckduckgo", {
        type: "local",
        command: ["npx", "-y", "duckduckgo-mcp-server"],
      })
      editor.set("context7", {
        type: "remote",
        url: "https://mcp.context7.com/mcp",
      })
    })

    // Disable the system-prompt injection with:
    //   "plugins": [{ "package": "./plugins/research", "options": { "rules": false } }]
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
