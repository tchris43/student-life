# CM-17b · Professor report goes through the mode
Tag: **STEER**: you make the ruling and write the test names; it's built with Batch 6a.
Status: **done** (1df4ef9) · Depends: CM-17a · Type: behavior change (Gap-Finder unchanged)
- Why: a professor sees interview results in their class report, not an empty Gap-Finder row.
- Today: the class report ([`server.js:10976`](../../../server.js#L10976)) and completion strip ([`server.js:10723`](../../../server.js#L10723)) call Gap-Finder's shapers directly through the [`lib/probe-v2.js`](../../../lib/probe-v2.js) facade, skipping the registry.
- Interface: Taylor writes `profSection(stored)`.
- Tests: Taylor writes. Suggested: "given a class with interview sessions, then each student's row shows the interview section"; "given a Gap-Finder class, then the report is unchanged".
- Files (likely): [`server.js`](../../../server.js), [`lib/probe-v2.js`](../../../lib/probe-v2.js), [`lib/probe/modes/gapfinder/report.js`](../../../lib/probe/modes/gapfinder/report.js)
- Done when: no route reaches [`gapfinder/report.js`](../../../lib/probe/modes/gapfinder/report.js) except through the registry.
- Measure: pilot suite.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-17b (STEER, Batch 6a): summit/v1/docs/challenge-mode-tickets/ring-6-professors-and-projects/02-CM-17b-professor-report-goes-through-the-mode.md. It is built with the rest of Batch 6a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/6a-questions.md (create it if missing).
   At most 3 questions: the RULING NEEDED first if there is one (as a question, no options, don't open "Claude's earlier take"), then interface questions only where the code can't answer. Never a question the code answers. Then "Test names: Taylor writes" and 3 suggested names.
   Stop once every ticket in Batch 6a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 6: professors and projects, step 2 of 3. Index: docs/challenge-mode-tickets/README.md._
