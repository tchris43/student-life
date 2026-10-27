# CM-22 · Staging
Tag: **DELEGATE**: Claude builds it with tests as the gate; you read a summary. Built with Batch 5a. Any "Taylor writes" below is now a suggestion; Claude picks the names and lists them on the question sheet for your veto.
Status: not started · Depends: rings 0–4 · Type: deploy
- Why: the whole path works on a real server before any student touches it.
- Today: `main` deploys to staging; `production` deploys to prod (CLAUDE.md "Staging first"). Staging has schema but no data. Slices 1–2 are committed but not pushed.
- Files: migrations to staging + prod; `TYPESAFE_API_KEY` on Render (both); flag on staging only.
- Done when: Taylor completes one interview on staging start to finish, and the staging checklist (#367) is ticked.
- Measure: one full interview's turn latency, generation time, grading time, total cost.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-22 (DELEGATE, Batch 5a): summit/v1/docs/challenge-mode-tickets/ring-5-staging-and-first-student/01-CM-22-staging.md. It is built with the rest of Batch 5a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/5a-questions.md (create it if missing).
   Only questions the code can't answer (zero is fine, at most 3). Then "Test names: Claude writes" and the names you plan, so I can veto any.
   Stop once every ticket in Batch 5a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit (this ticket gets a short summary, not a line-by-line) and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 5: staging and first student, step 1 of 2. Index: docs/challenge-mode-tickets/README.md._
