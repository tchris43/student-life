# CM-20b · On-demand eval: judges and verdict checks
Tag: **DELEGATE**: Claude builds it with tests as the gate; you read a summary. Built with Batch 2b. Any "Taylor writes" below is now a suggestion; Claude picks the names and lists them on the question sheet for your veto.
SHARE FROM PROTOTYPE: move the judge quote-check (a fail must quote an exact interviewer line) and V1–V3 from `runChecks` (the runner script stays in `experiments/`) out of `prototype/interview/template.html` into `lib/probe/modes/challenge/`, then have `prototype/interview/build.py` inline it, the way `policy.js` works today (`prototype/interview/README.md`, "Shared with v1").
Status: **done** (21edfac) · Depends: CM-20a, CM-10 · Type: new module (script, outside the gate)
- Also carries (moved from CM-20a, 2026-10-27): code checks **S4** (every candidate turn is a move in the review) and **S6** (flow-only messages aren't graded as gaps). They read the review, which ring 2 builds. Add them to `lib/probe/modes/challenge/checks.js` and wire them in `experiments/challenge/eval.js`.
- Why: the review's quality is measured too, not only the interviewer's moves.
- Today: prototype only: judges J1–J7 (a fail must quote an exact interviewer line, which code verifies) and verdict-order checks V1–V3, in `runChecks` ([`template.html:902`](../../../prototype/interview/template.html#L902)).
- Tests: Taylor writes. Suggested: port J1–J7 and V1–V3.
- Files (likely): `experiments/challenge/eval.js` (guess)
- Done when: judge results written alongside the code checks.
- Measure: judge pass rate; area-score spread across 3 runs of one candidate (the prototype's open consistency item).

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-20b (DELEGATE, Batch 2b): summit/v1/docs/challenge-mode-tickets/ring-2-the-review/06-CM-20b-on-demand-eval-judges-and-verdict-checks.md. It is built with the rest of Batch 2b, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/2b-questions.md (create it if missing).
   Only questions the code can't answer (zero is fine, at most 3). Then "Test names: Claude writes" and the names you plan, so I can veto any.
   Stop once every ticket in Batch 2b has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit (this ticket gets a short summary, not a line-by-line) and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 2: the review, step 6 of 6. Index: docs/challenge-mode-tickets/README.md._
