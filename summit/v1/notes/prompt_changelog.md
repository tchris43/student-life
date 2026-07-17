# Prompt change log

Append-only log of meaningful edits to Summit's prompts:
- `summit/v1/prompt.json` / `summit/v1/prompt.md` — live-session prompt (Agent 1 / Agent 3)
- `summit/v1/audit-prompt.json` — audit-endpoint prompt
- Future: Agent 2 (synthesis) prompt — pending 3-agent build

**This file IS IP-defining.** Per CLAUDE.md § "IP documentation discipline" (item 7 of "How to own AI-written code efficiently"):
- **Taylor writes** WHAT changed + WHY (creative contribution — the pedagogy reasoning).
- **Claude can scaffold** timestamps + file references + diff summaries. **Cannot paraphrase the rationale.**

**Why this file exists separately from git history:** git shows the diff but not the *why*. Six months from now, you'll grep this file for "why did we change R3" — not `git log -p prompt.json`.

**Why this is higher-leverage than retroactive decision logs:** prompts are where Summit's IP-creation activity actually happens day-to-day. ~30 seconds per entry, written when the change is fresh, beats reconstructing reasoning months later. (Origin: Taylor 2026-05-11 — pushed back on retroactive-log overhead, asked for what's actually novel. Prompts are.)

---

## Format per entry

```
## YYYY-MM-DD — <short title>

**File:** prompt.json / audit-prompt.json / Agent 2 prompt
**Decided by:** Taylor / Scott / pair
**What changed:** <1-2 sentences — Claude can scaffold this from git diff>
**Why:** <Taylor writes. Pedagogy reasoning, what wasn't working, what we expect this to fix.>
**Watch for:** <Optional. What we'd want to see in next pilot session to confirm this works.>
```

---

## Entries (newest first)

## 2026-07-17 — Master-Intake: forbid narrating the hand-off without the tool call

**File:** prompts/agent_master_intake.md (§ SIGNALING INTAKE COMPLETE)
**Decided by:** Taylor (mechanical bug fix; Scott notified)
**What changed:** Added a bullet + strengthened the closing instruction stating the `intake_complete` tool call IS the hand-off and prose is not a substitute — announcing "let me draft the arc" etc. without calling the tool in the same turn strands the learner.
**Why:** Mechanical, not pedagogy. Live design session: the intake said "Let me draft the arc now" as plain text and ended its turn WITHOUT calling `intake_complete`. The server only flips phase → architect on `result.toolDetected` (curriculum-designer.js:386), so with no tool call there was no loader, no architect, dead stop. Prompt now closes the gap.
**Watch for:** Next design run — the intake should end with the six-field summary + reserved closing line AND fire the tool (frontend shows the "Designing your curriculum" loader, architect proposes the arc).

