#!/usr/bin/env bash
# Probe search engines and install/update the research agent file.
# Usage: probe-engines.sh [engine ...] [force]
#   engine  a host like bing.com, duckduckgo.com, priv.au or a full URL
#   force   overwrite the agent file even if it exists
#
# Per engine the probe tries, in order:
#   1. SearXNG-style JSON API  (results > 0 = scriptable; empty = soft block)
#   2. HTML results page       (fetchable = scriptable via webfetch)
#   3. classify failure         (bot-walled / rate-limited / unreachable)
# and writes the verdict per engine into the research agent's prompt.

UA="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
QUERY="opencode+research"
AGENTS_DIR="$HOME/.config/opencode/agents"
FILE="$AGENTS_DIR/research.md"
BOT_WALL='anomaly|captcha|challenge|unusual traffic|are you a (robot|human)|making sure you.{0,3}re not a bot|just a moment|attention required'

force=0
engines=()
for arg in "$@"; do
  case "$arg" in
    force | --force) force=1 ;;
    *)
      e=$(printf '%s' "$arg" | sed -E 's#^https?://##; s#/+$##')
      [ -n "$e" ] && engines+=("$e")
      ;;
  esac
done

fetch() { curl -sL --max-time 12 -A "$UA" -H "Accept: text/html,application/json;q=0.9,*/*;q=0.8" "$1"; }
status_of() { curl -sL -o /dev/null -w "%{http_code}" --max-time 12 -A "$UA" "$1"; }

lines=()
report=()
for engine in "${engines[@]}"; do
  base="https://$engine"

  # 1) SearXNG-style JSON API
  json_body=$(fetch "$base/search?q=$QUERY&format=json")
  json_status=$(status_of "$base/search?q=$QUERY&format=json")
  json_n=$(printf '%s' "$json_body" | python3 -c 'import sys,json
try:
    d = json.load(sys.stdin)
    r = d.get("results", [])
    print(len(r) if isinstance(r, list) else 0)
except Exception:
    print(-1)' 2>/dev/null)

  if [ "${json_status:-0}" = "200" ] && [ "${json_n:--1}" -gt 0 ] 2>/dev/null; then
    lines+=("- $engine: JSON API works keyless - prefer webfetch on \`$base/search?q=<query>&format=json\`")
    report+=("- $engine: JSON API works keyless (webfetch)")
    continue
  fi

  # 2) HTML results page
  html_body=$(fetch "$base/search?q=$QUERY")
  html_status=$(status_of "$base/search?q=$QUERY")
  html_urls=$(printf '%s' "$html_body" | grep -oE 'https?://' | wc -l | tr -d ' ')
  if [ "${html_status:-0}" = "200" ] && [ "${html_urls:-0}" -ge 3 ] && ! printf '%s' "$html_body" | head -c 20000 | grep -qiE "$BOT_WALL"; then
    lines+=("- $engine: HTML results page fetchable - use webfetch on \`$base/search?q=<query>\`, or the browser")
    report+=("- $engine: HTML results page fetchable (webfetch)")
    continue
  fi

  # 3) classify the failure
  combined="${json_body:-} ${html_body:-}"
  status="${html_status:-${json_status:-0}}"
  if printf '%s' "$combined" | head -c 20000 | grep -qiE "$BOT_WALL"; then
    lines+=("- $engine: bot-walled for scripts (HTTP $status) - search it with the browser only: \`$base/search?q=<query>\`")
    report+=("- $engine: bot-walled for scripts (HTTP $status) -> browser only")
  elif [ "$status" = "429" ] || printf '%s' "$combined" | grep -qi "too many requests"; then
    lines+=("- $engine: rate-limited (HTTP $status) - search it with the browser only: \`$base/search?q=<query>\`, space queries out")
    report+=("- $engine: rate-limited (HTTP $status) -> browser only")
  else
    lines+=("- $engine: unreachable or unrecognized results page (HTTP $status) - search it with the browser: \`$base/search?q=<query>\`")
    report+=("- $engine: unreachable/unrecognized (HTTP $status) -> browser")
  fi
done

if [ ${#lines[@]} -eq 0 ]; then
  lines+=("- none probed: use a search engine (e.g. \`https://www.bing.com/search?q=<query>\`) via webfetch or the browser")
fi

action="skipped"
if [ ! -f "$FILE" ] || [ "$force" -eq 1 ] || [ ${#engines[@]} -gt 0 ]; then
  mkdir -p "$AGENTS_DIR"
  # Plain quoted heredocs (no command substitution) - bash 3.2-safe
  {
    cat <<'TMPL1'
---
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

TMPL1
    printf '%s\n' "${lines[@]}"
    cat <<'TMPL2'

## Verify before you report

- A claim is verified only when a tool run or a fetched page backs it. Plausible is not verified.
- Never fabricate command output, file contents or API responses. Report the gap instead.
- Before finishing, check every stated requirement against the actual result.

## Execute

- Batch independent tool calls into one turn.
- Read state before you act on it; check prerequisites before dependent steps.
- Keep replies short: what changed, what's verified, what's left.
TMPL2
  } > "$FILE"
  action="wrote"
fi

echo "[setup-research] probe results:"
if [ ${#report[@]} -gt 0 ]; then
  printf '%s\n' "${report[@]}"
else
  echo "- no engines given"
fi
echo "[setup-research] $action $FILE"
[ "$action" = "skipped" ] && echo "[setup-research] re-run with force to overwrite an existing file"
exit 0
