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

<append entries here as prompt edits happen>
