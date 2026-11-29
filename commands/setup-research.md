---
description: Probe search engines and install the research agent file
---

`/setup-research` report (the script probed the engines and installed ~/.config/opencode/agents/research.md):

!`bash "$HOME/.config/opencode/plugins/research/scripts/probe-engines.sh" $ARGUMENTS`

If the report says the file already exists and was skipped, tell the user to re-run with "force". Otherwise confirm the probed engines and their verdicts in one or two lines.
