# CM-11a · Generate an original problem on the server
Tag: **DELEGATE**: Claude builds it with tests as the gate; you read a summary. Built with Batch 3a. Any "Taylor writes" below is now a suggestion; Claude picks the names and lists them on the question sheet for your veto.
Status: **done** (2d206c4) · Depends: CM-07 (gateway pattern) · Type: new module
- Why: every candidate gets a fresh, original problem with a reference solution, a brute force and an input generator.
- Today: prototype only, `generateProblem` ([`template.html:316`](../../../prototype/interview/template.html#L316)), run in the browser on Taylor's Claude plan. A probe's material today comes only from a professor's upload and the carve ([`db.js:7472`](../../../db.js#L7472) `createProbeMaterial`).
- Interface: Taylor writes. Prompt wording: Taylor approves (never copied from the prototype; behavior moves through tests).
- Tests: Taylor writes. Suggested: "given a generation, then it has statement, reference, brute force and generator"; "given a malformed generation, then it retries, up to 3".
- Files (likely): `lib/probe/modes/challenge/generate.js` (guess)
- Done when: generator returns the full shape against a mocked model.
- Measure: generation wall time (play-test U6: about a minute) and cost.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-11a (DELEGATE, Batch 3a): summit/v1/docs/challenge-mode-tickets/ring-3-fresh-problems/01-CM-11a-generate-an-original-problem-on-the-server.md. It is built with the rest of Batch 3a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/3a-questions.md (create it if missing).
   Only questions the code can't answer (zero is fine, at most 3). Then "Test names: Claude writes" and the names you plan, so I can veto any.
   Stop once every ticket in Batch 3a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit (this ticket gets a short summary, not a line-by-line) and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 3: fresh problems, step 1 of 4. Index: docs/challenge-mode-tickets/README.md._
