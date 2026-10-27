# CM-20a · On-demand eval: scripted candidates + code checks
Tag: **DELEGATE**: Claude builds it with tests as the gate; you read a summary. Built with Batch 1b. Any "Taylor writes" below is now a suggestion; Claude picks the names and lists them on the question sheet for your veto.
SHARE FROM PROTOTYPE: move the code checks S1–S6 and R1–R5 from `runChecks` (pure functions over the decision log; the runner script itself stays in `experiments/`) out of `prototype/interview/template.html` into `lib/probe/modes/challenge/`, then have `prototype/interview/build.py` inline it, the way `policy.js` works today (`prototype/interview/README.md`, "Shared with v1").
Status: built, uncommitted, never run live (rulings #162; personas word for word, on demand only, S4/S6 moved to CM-20b, Sonnet persona [ASSUMED]) · Depends: CM-15d · Type: new module (script, outside the gate)
- Why: Taylor can see whether a change made the interviewer better or worse without playing it himself, before any page exists.
- Today: prototype only, `runChecks` ([`template.html:902`](../../../prototype/interview/template.html#L902)): 4 scripted candidates (strong, silent, commits-fast, stuck) and code checks S1–S6 / R1–R5 that read the decision log, run in the page on Taylor's Claude plan.
- Tests: Taylor writes the persona list and code checks. Suggested: port the four personas and S1–S6, R1–R5.
- Files (likely): `experiments/challenge/eval.js` (guess)
- Done when: runs only behind an explicit env var; excluded from the gate; writes a results file. Uses a fixed hand-written problem until ring 3 exists.
- Measure: code-check pass rate, cost per run, Jev-vs-Claude decision agreement.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-20a (DELEGATE, Batch 1b): summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/11-CM-20a-on-demand-eval-scripted-candidates-code-checks.md. It is built with the rest of Batch 1b, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/1b-questions.md (create it if missing).
   Only questions the code can't answer (zero is fine, at most 3). Then "Test names: Claude writes" and the names you plan, so I can veto any.
   Stop once every ticket in Batch 1b has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit (this ticket gets a short summary, not a line-by-line) and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 1: one interview turn, step 11 of 11. Index: docs/challenge-mode-tickets/README.md._
