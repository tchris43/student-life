# CM-10 · Interview verdict
Status: blocked on ruling (decision 6) · Depends: CM-09b · Type: new module (pure)
- Why: the student gets a hire/no-hire verdict built from four areas, weighted 40/25/20/15, with any area under 40 capping it at "Lean no hire".
- Today: prototype only. `verdictOf` ([`template.html:564`](../../../prototype/interview/template.html#L564): ≥80 Strong hire, ≥65 Hire, ≥50 Lean no hire) and its 8 tests in [`prototype/interview/test/verdict.test.js`](../../../prototype/interview/test/verdict.test.js).
- RULING NEEDED: Should "Strong hire" require a floor on every area, and if so what? **Ruling:**
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>Strong hire requires all areas ≥ 65 (rec) / no floor.</details>
- Tests: Taylor writes. Suggested: start from [`verdict.test.js`](../../../prototype/interview/test/verdict.test.js).
- Files (likely): `lib/probe/modes/challenge/verdict.js` (guess)
- Done when: table tests port and pass.
- Measure: Stryker on `verdict.js`.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-10: summit/v1/docs/challenge-mode-tickets/ring-2-the-review/04-CM-10-interview-verdict.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open the ticket's "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, and what you'd pick if different), then I make the final call.
2. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
3. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
4. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 2: the review, step 4 of 6. Index: docs/challenge-mode-tickets/README.md._
