# CM-17c · Student review for challenge
Tag: **DELEGATE**: Claude builds it with tests as the gate; you read a summary. Built with Batch 4a. Any "Taylor writes" below is now a suggestion; Claude picks the names and lists them on the question sheet for your veto.
Status: **done** (876bcf4) · Depends: CM-09b, CM-10, CM-16 · Type: new module
- Why: the candidate sees the verdict, "did well" / "work on", and the move-by-move review (Scott's design, play-test "Keep").
- Today: the student result is `studentReportView` ([`modes/gapfinder/student-view.js:108`](../../../lib/probe/modes/gapfinder/student-view.js#L108)), an allowlist that never passes `prof_report`, called from [`engine.js:604`](../../../lib/probe/engine.js#L604). The interview review exists only in the prototype.
- Interface: Taylor writes `studentView(stored)`.
- Tests: Taylor writes. Suggested: "prof prose never reaches the student" (answer firewall allowlist).
- Files (likely): `lib/probe/modes/challenge/student-view.js` (guess), `public/challenge.html`
- Done when: the review renders from stored data with no model call.
- Measure: browser suite.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-17c (DELEGATE, Batch 4a): summit/v1/docs/challenge-mode-tickets/ring-4-the-student-screen/02-CM-17c-student-review-for-challenge.md. It is built with the rest of Batch 4a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/4a-questions.md (create it if missing).
   Only questions the code can't answer (zero is fine, at most 3). Then "Test names: Claude writes" and the names you plan, so I can veto any.
   Stop once every ticket in Batch 4a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit (this ticket gets a short summary, not a line-by-line) and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 4: the student screen, step 2 of 3. Index: docs/challenge-mode-tickets/README.md._
