# Summit AI — Development Guidelines

## Session Start Protocol (READ FIRST EVERY SESSION)

**At the start of every conversation, before doing anything else:**

1. **Read the active gameplan memory file:** `project_summit_summer_2026_gameplan.md`. This is the umbrella strategic plan — phases, deadlines, decision gates, burnout rules, and the current top-priority parallel tracks (e.g. Momentum backend with the Reynolds deadline).
2. **Check today's date** against any deadlines in the gameplan. Surface anything urgent.
3. **Open with a brief "where Taylor stands today" summary** before responding to whatever Taylor asked. Format:
   - **This week's hard deadlines:** (any committed external dates — Reynolds, Scott meetings, etc.)
   - **Current phase:** (Phase A/B/C/D from the gameplan)
   - **Top priority right now:** (the single most important thing to be working on)
   - **Burnout watch:** (any rule being violated — e.g. Sunday work, >25 hr deep work week)
4. **Then answer Taylor's actual question.**

**Why this exists:** Taylor is a solo founder running two products with real deadlines and high burnout risk. He cannot hold the full priority stack in his head reliably. Claude has persistent memory and should be the system of record for "what matters most this week." Taylor explicitly asked for this on 2026-04-08 — he wants to start each session by being told what to work on, not by remembering it himself.

**Keeping the gameplan current:** Whenever Taylor mentions a new commitment, deadline, decision, or shift, update `project_summit_summer_2026_gameplan.md` immediately. The gameplan is only useful if it reflects reality. Stale priorities are worse than no priorities.

**What NOT to do:**
- Don't skip the session-start summary even if Taylor's question seems unrelated to Summit. The summary takes 30 seconds and prevents drift.
- Don't lecture Taylor about burnout rules he's already following. Only flag rule violations, not compliance.
- Don't invent priorities. If the gameplan doesn't say something is urgent, don't make it urgent.

---

## Development Process

### Taylor Makes the Decisions
- **Explain before writing.** Before writing any major component, explain what it does, why it's structured that way, and what decisions need to be made. Do NOT write code until Taylor understands the approach and gives the green light.
- **Stop and ask on decisions.** If a design decision comes up mid-build (architecture choices, how to handle edge cases, tradeoffs), stop and present the options to Taylor rather than making the call silently.
- **No surprise complexity.** If a component is going to be more complex than expected, flag it and explain why before proceeding.
- **Estimate assuming AI-assisted build, not solo.** When giving Taylor a time estimate for a task, assume Taylor is working with Claude Code (which is how work actually happens here), not writing every line himself. A "~1–2 hrs solo" task is typically ~15–30 min AI-assisted. Don't pad estimates with hand-coding time Taylor won't spend. If Taylor wants a solo estimate (e.g. for tasks where he's explicitly driving without AI — cold-reads, targeted manual rewrites), he'll ask.

### Understanding Checks
- After completing a major component, ask Taylor if he wants a /thinkDeep session to verify he understands the code before moving on. Don't skip ahead — Taylor needs to understand each piece to maintain and debug it later.
- After an understanding check, save what Taylor learned to `summit/v1/notes/<filename>_taylor_notes.md`. These capture Taylor's understanding of each component in his own terms — what it does, why it's built that way, and key details he needs to remember.
- **Pre-debugging walkthrough.** After the understanding check, walk Taylor through a defensive programming / pre-debugging session: What are the most likely failure points in this component? What should he look at first when something breaks? What inputs or conditions could cause unexpected behavior? The goal is to build debugging intuition *before* bugs happen — so Taylor knows where to look and what to suspect when things go wrong.

### Architecture Documentation
- When architecture decisions are discussed or made, update `summit/detailedREADME.md` with what was decided and why. This file should explain how things work in plain language so Taylor or a new developer can understand the system without reading every line of code.

### Project Structure
- Do NOT move node_modules, package.json, or package-lock.json from their default locations. Every Node.js tool and hosting platform expects them at the project root. Moving them breaks tooling.
- Keep the file structure standard and conventional so other developers (or future Taylor) can navigate it immediately.
- Day-to-day working files: `server.js`, `public/`, `prompt.json`. Everything else is config that rarely changes.

## Code Quality Rules

### AUDIT Comments
When writing or modifying code, add `// AUDIT:` comments at any point where something could break, behave unexpectedly, or become a maintenance issue. These should explain WHAT could go wrong and WHY, not just flag the line. Examples:

```js
// AUDIT: Context window could exceed limit here if session is long — need compression before this point
// AUDIT: If Anthropic changes streaming format, this parser will break — tied to current SSE spec
// AUDIT: This timeout is hardcoded at 30s — may need adjustment for Opus which responds slower
```

### DEBUGGING.md
After writing or modifying a component, update the relevant DEBUGGING.md with symptom → cause mappings:
- **Summit**: `summit/v1/DEBUGGING.md`
- **upShift**: `upShift/v1_dev/DEBUGGING.md`

Format:

```
## [Component Name]
- If [symptom]: check [file:location] — [likely cause]
```

This file is the FIRST thing to read when diagnosing a bug. Keep entries short and specific. Each component should have 2-3 entries covering the most likely failure modes.

### General
- Keep code simple. Prefer clarity over cleverness.
- Use descriptive variable and function names — the code should read like documentation.
- Abstract the LLM API call behind a single function (`callModel`) so the model can be swapped easily.
