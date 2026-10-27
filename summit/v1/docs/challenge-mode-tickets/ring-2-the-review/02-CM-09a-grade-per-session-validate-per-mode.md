# CM-09a · Grade per session, validate per mode
Tag: **STEER**: you make the ruling and write the test names; it's built with Batch 2a.
Status: **done** (already in wiring.js validatorFor (found 2026-10-27)) · Depends: CM-04, CM-08 · Type: behavior change (Gap-Finder unchanged)
- Why: a challenge session is graded by the challenge grader, not Gap-Finder's schema.
- Today: the validator is compiled once at boot from Gap-Finder's `gradeSchema` ([`wiring.js:63`](../../../lib/probe/wiring.js#L63)), which requires `principle_gaps`. A different shape fails 3 times and the session sits at "results delayed" ([`engine.js:173`](../../../lib/probe/engine.js#L173) `runScoringTrigger`).
- Tests: Taylor writes. Suggested: "given a challenge session, when grade returns the challenge shape, then it validates and persists"; "given a Gap-Finder session, then scoring is byte-identical".
- Carried from CM-06b: the turn's editor contents and signal reach the mode but are NOT saved with the turn ([`engine.js:1080`](../../../lib/probe/engine.js#L1080) persists `messages` only). The grader cannot grade code it never sees, so decide here whether they're saved and where.
- Files (likely): [`lib/probe/wiring.js`](../../../lib/probe/wiring.js), [`lib/probe/engine.js`](../../../lib/probe/engine.js)
- Done when: validator chosen per session; pilot suite unchanged.
- Measure: pilot suite; unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-09a (STEER, Batch 2a): summit/v1/docs/challenge-mode-tickets/ring-2-the-review/02-CM-09a-grade-per-session-validate-per-mode.md. It is built with the rest of Batch 2a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/2a-questions.md (create it if missing).
   At most 3 questions: the RULING NEEDED first if there is one (as a question, no options, don't open "Claude's earlier take"), then interface questions only where the code can't answer. Never a question the code answers. Then "Test names: Taylor writes" and 3 suggested names.
   Stop once every ticket in Batch 2a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 2: the review, step 2 of 6. Index: docs/challenge-mode-tickets/README.md._
