# CM-17a · Lift the privacy floors out of Gap-Finder's report
Tag: **STEER**: you make the ruling and write the test names; it's built with Batch 6a.
Status: **done** (1df4ef9) · Depends: CM-08 · Type: pure move
- Why: every mode's class report keeps the 5-student and 2-student minimums without copying them (rule 7).
- Today: the floors live inside Gap-Finder's shaper ([`modes/gapfinder/report.js:22`](../../../lib/probe/modes/gapfinder/report.js#L22), `shapeProfReport` [`:327`](../../../lib/probe/modes/gapfinder/report.js#L327)), and its header asks for them to be lifted before a second mode arrives.
- Tests: existing [`tests/contracts/probe-mode-gapfinder.test.js`](../../../tests/contracts/probe-mode-gapfinder.test.js) pins them; no new names.
- Files (likely): [`lib/probe/modes/gapfinder/report.js`](../../../lib/probe/modes/gapfinder/report.js), `lib/class-report.js` (guess)
- Done when: contract tests green with no edits.
- Measure: line counts.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-17a (STEER, Batch 6a): summit/v1/docs/challenge-mode-tickets/ring-6-professors-and-projects/01-CM-17a-lift-the-privacy-floors-out-of-gap-finder-s-repo.md. It is built with the rest of Batch 6a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/6a-questions.md (create it if missing).
   At most 3 questions: the RULING NEEDED first if there is one (as a question, no options, don't open "Claude's earlier take"), then interface questions only where the code can't answer. Never a question the code answers. Then "Test names: Taylor writes" and 3 suggested names.
   Stop once every ticket in Batch 6a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 6: professors and projects, step 1 of 3. Index: docs/challenge-mode-tickets/README.md._
