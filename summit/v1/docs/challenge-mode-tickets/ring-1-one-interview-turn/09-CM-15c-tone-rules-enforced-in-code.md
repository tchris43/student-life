# CM-15c · Tone rules enforced in code
Tag: **DELEGATE**: Claude builds it with tests as the gate; you read a summary. Built with Batch 1a. It adds the tone check to the skeleton's writer (CM-15d). Any "Taylor writes" below is now a suggestion; Claude picks the names and lists them on the question sheet for your veto.
SHARE FROM PROTOTYPE: move `lineProblem` and its rewrite-once rule out of `prototype/interview/template.html` into `lib/probe/modes/challenge/`, then have `prototype/interview/build.py` inline it, the way `policy.js` works today (`prototype/interview/README.md`, "Shared with v1").
Status: built, uncommitted (rulings #159 #161) · Depends: CM-15b · Type: new module (pure check + one rewrite)
- Why: the interviewer never says grading words or repeats itself (P7), checked by code rather than hoped for.
- Today: prototype only. `lineProblem` ([`template.html:486`](../../../prototype/interview/template.html#L486)) flags a draft, and `writeLine` ([`:493`](../../../prototype/interview/template.html#L493)) rewrites it once.
- Tests: Taylor writes. Suggested: "given a line containing a grading word, then one rewrite runs"; "given a repeated sentence from the last two turns, then one rewrite runs"; "given the rewrite also fails, then it is sent and logged".
- Files (likely): `lib/probe/modes/challenge/tone.js` (guess)
- Done when: table tests pass.
- Measure: Stryker on `tone.js`; rewrite rate in the eval.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-15c (DELEGATE, Batch 1a): summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/09-CM-15c-tone-rules-enforced-in-code.md. It is built with the rest of Batch 1a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/1a-questions.md (create it if missing).
   Only questions the code can't answer (zero is fine, at most 3). Then "Test names: Claude writes" and the names you plan, so I can veto any.
   Stop once every ticket in Batch 1a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit (this ticket gets a short summary, not a line-by-line) and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 1: one interview turn, step 9 of 11. Index: docs/challenge-mode-tickets/README.md._
