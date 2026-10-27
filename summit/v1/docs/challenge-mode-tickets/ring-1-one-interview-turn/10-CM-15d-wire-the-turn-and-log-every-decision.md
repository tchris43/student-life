# CM-15d · Wire the turn and log every decision
Tag: **STEER** (was OWN; Taylor chose 2026-10-27 to have Claude write `takeTurn`, the standard AI-assisted way). Run first in ring 1, as the walking skeleton, before Batch 1a.
Skeleton: build it with a FAKE writer (returns a fixed line per action) and a FAKE grade, stamp the test session `challenge` directly (no CM-04), and mock Jev. The skeleton test plays a whole canned interview, hello to close, and must stay green through every later swap (CM-15b real writer, CM-15c tone check, CM-20a personas). "Depends: CM-15a–c" below is met by the fakes.
Was hand-write (now Claude-written): challenge's `takeTurn` body: Jev (`decide`) → `chooseAction` → writer, in that order, and the push of one decision-log row per turn (Jev's answers, action, engine, latency); plus `openingTurn`.
Skill: orchestration and logging.
Status: in progress (skeleton green, uncommitted; open: duplicate-send design, who says hello) · Depends: CM-15a–c · Type: behavior change
- Why: "why didn't it move on?" is answered by reading a log, and the log is the test data (G6).
- Today: prototype only, `step` ([`template.html:506`](../../../prototype/interview/template.html#L506)) runs decide → policy → write and pushes one log row per turn ([`:526`](../../../prototype/interview/template.html#L526): Jev's answers, action, engine, latency) into the artifact's database. The codebase keeps no decision log; Gap-Finder's only per-turn state is `probe_state` (the counter).
- RULING NEEDED: Where should the per-turn decision log live? **Ruling:** deferred to CM-20a, its first reader (Taylor 2026-10-27). In the skeleton the row rides back in `takeTurn`'s return, with no storage. Gaps are found by the review, not per turn (#155).
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>decision log on the session as jsonb (rec) / a new table.</details>
- Interface: Taylor writes challenge's `openingTurn` and `takeTurn`.
- Tests (Taylor 2026-10-27):
  - Skeleton: given the canned 6-turn interview, when it runs to the end, then it ends, a grade is saved, and every turn has one log row.
  - Given Jev is down, when the student sends a turn, then the turn fails loud (#153): no reply, no log row, state unchanged so a retry works.
  - Given the student quits on turn 1, when the interview ends, then it is not scored.
  - Given the same message is sent twice, when the second arrives, then it is ignored: one log row, the stage moves once.
  - Given the interview has ended, when another message arrives, then it is rejected: no new turn, no log row.
- Files (likely): `lib/probe/modes/challenge/index.js` (guess), [`lib/probe/modes/index.js`](../../../lib/probe/modes/index.js)
- Done when: a scripted interview runs end to end against mocks, on a fixed hand-written problem (fresh problems are ring 3).
- Measure: turn wall time (decide + policy + write).

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-15d (OWN: I design it and hand-write the core piece): summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/10-CM-15d-wire-the-turn-and-log-every-decision.md. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, what you'd pick if different). I make the final call; log it in the rulings table.
2. I sketch the design first. Don't propose one. Ask me questions about my sketch and critique it in A Philosophy of Software Design terms (what's hidden, what leaks, what a caller must know). Stop after each round until I say it's settled.
3. I write the test names. You write the test bodies, except any named under "You hand-write:", run them, and show each fails for the right reason.
4. I hand-write the piece named under "You hand-write:". Don't write it, not even as a suggestion. When I'm debugging, give hints (where to look, what to print, which assumption to check), never the fix.
5. You write the plumbing around it, run `npm run test:affected`, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 10 of 11. Index: docs/challenge-mode-tickets/README.md._
