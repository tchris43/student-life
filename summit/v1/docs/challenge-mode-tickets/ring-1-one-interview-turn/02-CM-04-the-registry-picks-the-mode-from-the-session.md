# CM-04 · The registry picks the mode from the session
Tag: **STEER**: you make the ruling and write the test names; it's built with Batch 3b (moved from ring 1: the skeleton doesn't need a material to say it's an interview).
Status: **code landed (8277c7d), not done** — open: material key ruling (rec `probe_config.pedagogy`), failed-config-read → base Prober test, pilot suite run · Depends: CM-03 · Type: behavior change (no visible change: one mode)
- Why: grading, the student result and the transcript label stop assuming Gap-Finder.
- Today: `modeFor()` ignores its argument and returns Gap-Finder ([`modes/index.js:40`](../../../lib/probe/modes/index.js#L40)). Grading is bound once at boot ([`wiring.js:58`](../../../lib/probe/wiring.js#L58), validator [`:63`](../../../lib/probe/wiring.js#L63), `runScorer` [`:100`](../../../lib/probe/wiring.js#L100)); the student result hard-codes it ([`engine.js:604`](../../../lib/probe/engine.js#L604)).
- RULING NEEDED: Where should a material say which mode it is, and what should the existing `mode` key keep meaning? **Ruling:** (open — note: the mode is now read off `sessions.pedagogy` (#141); this key is only read at mint)
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>material key name: `probe_config.pedagogy` (rec) / reuse `mode`.</details>
- Interface: Taylor writes `modeFor(...)`'s new input.
- Tests: Taylor writes. Suggested: "given a challenge session, when scoring runs, then the challenge grade is called"; "given a failed config read, then the base Prober runs, never the browser's value" (refactor-plan follow-up; today the browser's value wins on a failed read, [`engine.js:1027`](../../../lib/probe/engine.js#L1027)).
- Files (likely): [`lib/probe/modes/index.js`](../../../lib/probe/modes/index.js), [`lib/probe/wiring.js`](../../../lib/probe/wiring.js), [`lib/probe/engine.js`](../../../lib/probe/engine.js)
- Done when: `grep modeFor(null)` finds nothing outside tests; pilot suite unchanged.
- Measure: pilot suite counts; unit + gate counts.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-04 (STEER, Batch 3b): summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/02-CM-04-the-registry-picks-the-mode-from-the-session.md. It is built with the rest of Batch 3b, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/3b-questions.md (create it if missing).
   At most 3 questions: the RULING NEEDED first if there is one (as a question, no options, don't open "Claude's earlier take"), then interface questions only where the code can't answer. Never a question the code answers. Then "Test names: Taylor writes" and 3 suggested names.
   Stop once every ticket in Batch 3b has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 1: one interview turn, step 2 of 11. Index: docs/challenge-mode-tickets/README.md._
