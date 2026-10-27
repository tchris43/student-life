# CM-10 · Interview verdict
Tag: **STEER**: you make the ruling and write the test names; it's built with Batch 2b.
SHARE FROM PROTOTYPE: move `verdictOf` and its 8 tests (`prototype/interview/test/verdict.test.js`) out of `prototype/interview/template.html` into `lib/probe/modes/challenge/`, then have `prototype/interview/build.py` inline it, the way `policy.js` works today (`prototype/interview/README.md`, "Shared with v1").
Status: blocked on ruling (decision 6) · Depends: CM-09b · Type: new module (pure)
- Why: the student gets a hire/no-hire verdict built from four areas, weighted 40/25/20/15, with any area under 40 capping it at "Lean no hire".
- Today: prototype only. `verdictOf` ([`template.html:564`](../../../prototype/interview/template.html#L564): ≥80 Strong hire, ≥65 Hire, ≥50 Lean no hire) and its 8 tests in [`prototype/interview/test/verdict.test.js`](../../../prototype/interview/test/verdict.test.js).
- RULING NEEDED: Should "Strong hire" require a floor on every area, and if so what? **Ruling:** no extra floor; weighted 40/25/20/15, one area under 40 caps at Lean no hire (#163; Taylor 2026-10-21).
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>Strong hire requires all areas ≥ 65 (rec) / no floor.</details>
- Tests: Taylor writes. Suggested: start from [`verdict.test.js`](../../../prototype/interview/test/verdict.test.js).
- Files (likely): `lib/probe/modes/challenge/verdict.js` (guess)
- Done when: table tests port and pass.
- Measure: Stryker on `verdict.js`.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-10 (STEER, Batch 2b): summit/v1/docs/challenge-mode-tickets/ring-2-the-review/04-CM-10-interview-verdict.md. It is built with the rest of Batch 2b, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/2b-questions.md (create it if missing).
   At most 3 questions: the RULING NEEDED first if there is one (as a question, no options, don't open "Claude's earlier take"), then interface questions only where the code can't answer. Never a question the code answers. Then "Test names: Taylor writes" and 3 suggested names.
   Stop once every ticket in Batch 2b has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 2: the review, step 4 of 6. Index: docs/challenge-mode-tickets/README.md._
