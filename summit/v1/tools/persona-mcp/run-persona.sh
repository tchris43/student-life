#!/usr/bin/env bash
# Run one persona once against staging.
#   bash tools/persona-mcp/run-persona.sh vague-answer-seeker
#   PERSONA_MODE=challenge bash tools/persona-mcp/run-persona.sh challenge-good-student
#     (challenge.html instead of the Gap-Finder probe; picks its own problem, paid)
#
# The persona agent runs on Taylor's Claude plan (`claude -p`, no ANTHROPIC_API_KEY).
# Summit's own tutor + scorer run on staging, on Summit's API key — that part is paid.
# Output: persona-runs/<stamp>-<persona>/  (NOT test-results/: Playwright wipes that
# folder on every run, which deleted earlier persona transcripts)
#   agent-log.jsonl   the agent's full stream (every tool call and its reasoning text)
#   tool-calls.jsonl  every tool call the MCP server served: args, result, ms
#   transcript.json   the probe conversation as the student's screen showed it
#   report.md         the persona's own "what looked broken" write-up
#   transcript.md     the readable version: conversation + where each tool call happened
set -euo pipefail

PERSONA="${1:?usage: run-persona.sh <persona-name>}"
HERE="$(cd "$(dirname "$0")" && pwd)"
V1="$(cd "$HERE/../.." && pwd)"
PROMPT_FILE="$HERE/personas/$PERSONA.md"
[ -f "$PROMPT_FILE" ] || { echo "no persona at $PROMPT_FILE" >&2; exit 1; }

OUT="$V1/persona-runs/$(date +%Y%m%d-%H%M%S)-$PERSONA"
mkdir -p "$OUT"
win() { if command -v cygpath >/dev/null; then cygpath -w "$1"; else echo "$1"; fi; }

cat > "$OUT/mcp.json" <<JSON
{ "mcpServers": { "summit-persona": {
  "command": "node",
  "args": [$(node -e 'console.log(JSON.stringify(process.argv[1]))' "$(win "$HERE/server.js")")],
  "env": {
    "PERSONA_LOG_DIR": $(node -e 'console.log(JSON.stringify(process.argv[1]))' "$(win "$OUT")"),
    "PERSONA_MATERIAL_ID": "${PERSONA_MATERIAL_ID:-}",
    "PERSONA_MODE": "${PERSONA_MODE:-}"
  }
} } }
JSON

# Run from an empty folder OUTSIDE the repo so the persona doesn't load the repo's
# CLAUDE.md files. AUDIT: ~/.claude/CLAUDE.md still loads (it can't be skipped without
# --bare, and --bare forces API-key billing); the persona prompt overrides its role.
WORK="$(mktemp -d)"
cd "$WORK"
unset ANTHROPIC_API_KEY

claude -p "Begin. Take the probe now." \
  --system-prompt "$(cat "$PROMPT_FILE")" \
  --tools "" \
  --strict-mcp-config --mcp-config "$(win "$OUT/mcp.json")" \
  --allowedTools "mcp__summit-persona__start_probe,mcp__summit-persona__answer,mcp__summit-persona__finish_probe,mcp__summit-persona__refresh_page,mcp__summit-persona__get_result" \
  --max-turns 90 \
  --no-session-persistence \
  --output-format stream-json --verbose \
  > "$OUT/agent-log.jsonl"

node -e '
const fs = require("fs");
const lines = fs.readFileSync(process.argv[1], "utf8").trim().split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const end = lines.reverse().find((l) => l.type === "result");
fs.writeFileSync(process.argv[2], (end && end.result) || "(the persona wrote no final report)");
' "$OUT/agent-log.jsonl" "$OUT/report.md"

node "$HERE/render-transcript.js" "$OUT" >/dev/null

echo "$OUT"
