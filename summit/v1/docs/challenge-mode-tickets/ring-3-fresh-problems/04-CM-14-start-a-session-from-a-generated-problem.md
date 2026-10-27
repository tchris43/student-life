# CM-14 · Start a session from a generated problem
Tag: **STEER**: you make the ruling and write the test names; it's built with Batch 3b.
Status: **done** (2d206c4) · Depends: CM-03, CM-13 · Type: behavior change
- Why: a student can start an interview from a professor's assigned problem or on their own (#133).
- Today: `POST /api/probe/v2/start` ([`server.js:9643`](../../../server.js#L9643)) → `startOrResume` ([`engine.js:1441`](../../../lib/probe/engine.js#L1441)): resume first, then terms + consent, then the publish gate, then mint. Contract tests: [`tests/contracts/probe-engine-start.test.js`](../../../tests/contracts/probe-engine-start.test.js) (12).
- Tests: Taylor writes. Suggested: "given an assigned problem, then the usual gates run (terms, consent, publish)"; "given self-serve, then terms + consent still run" (#103).
- Files (likely): [`lib/probe/engine.js`](../../../lib/probe/engine.js), [`server.js`](../../../server.js)
- Done when: both paths mint a session locked to challenge.
- Measure: unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-14 (STEER, Batch 3b): summit/v1/docs/challenge-mode-tickets/ring-3-fresh-problems/04-CM-14-start-a-session-from-a-generated-problem.md. It is built with the rest of Batch 3b, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/3b-questions.md (create it if missing).
   At most 3 questions: the RULING NEEDED first if there is one (as a question, no options, don't open "Claude's earlier take"), then interface questions only where the code can't answer. Never a question the code answers. Then "Test names: Taylor writes" and 3 suggested names.
   Stop once every ticket in Batch 3b has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 3: fresh problems, step 4 of 4. Index: docs/challenge-mode-tickets/README.md._
