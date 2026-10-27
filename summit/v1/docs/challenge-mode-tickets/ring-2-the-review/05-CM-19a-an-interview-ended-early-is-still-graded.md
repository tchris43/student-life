# CM-19a · An interview ended early is still graded
Tag: **STEER**: you make the ruling and write the test names; it's built with Batch 2a.
Status: blocked on ruling (decision 12) · Depends: CM-15d · Type: behavior change
- Why: a candidate who ends the interview after a few exchanges still gets a review.
- Today: any probe with ≤ 5 exchanges is marked incomplete and never graded ([`engine.js:45`](../../../lib/probe/engine.js#L45) `MIN_EXCHANGES_TO_SCORE`, checked at the top of `runScoringTrigger` [`:173`](../../../lib/probe/engine.js#L173)).
- RULING NEEDED: Is an interview that ends early still graded, and is there a minimum? **Ruling:** graded if the student sent at least 3 messages; fewer is incomplete. The minimum comes from the mode (#163).
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>per-mode minimum, early end still graded (rec, from Taylor's step 1 answer) / keep ≤ 5 exchanges = incomplete.</details>
- Tests: Taylor writes. Suggested: "given 4 exchanges and End, then the interview is graded"; "given a Gap-Finder probe with 4 exchanges, then it is still incomplete".
- Files (likely): [`lib/probe/engine.js`](../../../lib/probe/engine.js), the mode interface (a per-mode minimum)
- Done when: the minimum comes from the mode; Gap-Finder unchanged.
- Measure: unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-19a (STEER, Batch 2a): summit/v1/docs/challenge-mode-tickets/ring-2-the-review/05-CM-19a-an-interview-ended-early-is-still-graded.md. It is built with the rest of Batch 2a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/2a-questions.md (create it if missing).
   At most 3 questions: the RULING NEEDED first if there is one (as a question, no options, don't open "Claude's earlier take"), then interface questions only where the code can't answer. Never a question the code answers. Then "Test names: Taylor writes" and 3 suggested names.
   Stop once every ticket in Batch 2a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 2: the review, step 5 of 6. Index: docs/challenge-mode-tickets/README.md._
