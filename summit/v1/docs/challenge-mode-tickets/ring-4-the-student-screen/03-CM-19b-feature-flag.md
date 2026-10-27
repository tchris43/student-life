# CM-19b · Feature flag
Tag: **DELEGATE**: Claude builds it with tests as the gate; you read a summary. Built with Batch 4a. Any "Taylor writes" below is now a suggestion; Claude picks the names and lists them on the question sheet for your veto.
Status: **done** (2d206c4, 876bcf4) · Depends: CM-14 · Type: behavior change
- Why: nobody sees challenge mode until it is switched on.
- Today: flags are read with `isFlagOn` ([`lib/feature-flags.js:41`](../../../lib/feature-flags.js#L41)); there is no challenge flag.
- Tests: Taylor writes. Suggested: "given the flag off, then challenge start returns 404 and nothing renders"; "given the flag on, then a session starts".
- Files (likely): [`lib/feature-flags.js`](../../../lib/feature-flags.js), start route, `public/challenge.html` (guess)
- Done when: flag defaults off on staging and prod.
- Measure: unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-19b (DELEGATE, Batch 4a): summit/v1/docs/challenge-mode-tickets/ring-4-the-student-screen/03-CM-19b-feature-flag.md. It is built with the rest of Batch 4a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/4a-questions.md (create it if missing).
   Only questions the code can't answer (zero is fine, at most 3). Then "Test names: Claude writes" and the names you plan, so I can veto any.
   Stop once every ticket in Batch 4a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit (this ticket gets a short summary, not a line-by-line) and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 4: the student screen, step 3 of 3. Index: docs/challenge-mode-tickets/README.md._
