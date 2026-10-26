# CM-03 · Lock the mode on the session at creation
Status: **done** (4f70489) · Depends: — · Type: behavior change
- Why: a student who starts a Gap-Finder probe can never finish it as an interview because a professor changed a setting.
- Today: a session row stores `disclosed_mode` (locked at mint) but no mode. See [`db.js:6946`](../../../db.js#L6946) `mintProbeV2Session`. Each turn re-reads the material's config ([`engine.js:1027`](../../../lib/probe/engine.js#L1027)), and two paths mint sessions: [`engine.js:1441`](../../../lib/probe/engine.js#L1441) `startOrResume` and [`server.js:2401`](../../../server.js#L2401) (the in-chat hand-off).
- RULING NEEDED: lock at creation (rec) / read live each turn. **Ruling:** lock at creation (#141, Taylor 2026-10-26). Third door found: the intake hand-off, `convertSessionToProbeV2`; it stamps too.
- Interface: Taylor writes (what `mintProbeV2Session` takes and stores).
- Tests: Taylor writes. Suggested: "given a session minted as gapfinder, when the material's mode changes, then the session still reads gapfinder" (refactor-plan follow-up); "given an existing session with no stored mode, then it reads gapfinder"; "given every mint path, then the mode is stamped" (ruling #103).
- Files (likely): [`db.js`](../../../db.js), [`lib/probe/engine.js`](../../../lib/probe/engine.js), [`server.js:2401`](../../../server.js#L2401), migration `migrations/NNN_session_pedagogy.sql` (guess)
- Done when: column exists on staging + prod, every mint path stamps it, verify test red→green.
- Measure: unit + gate counts and time; [`db.js`](../../../db.js) line count.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-03: summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/01-CM-03-lock-the-mode-on-the-session-at-creation.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Restate the ticket's RULING NEEDED as a short report (situation, cause, decision, recommendation), then stop for my ruling.
2. Propose 2-3 options for the interface in A Philosophy of Software Design terms, then stop. I write the interface and the test names.
3. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
4. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 1 of 11. Index: docs/challenge-mode-tickets/README.md._
