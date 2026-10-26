# CM-20b · On-demand eval: judges and verdict checks
Status: not started · Depends: CM-20a, CM-10 · Type: new module (script, outside the gate)
- Why: the review's quality is measured too, not only the interviewer's moves.
- Today: prototype only: judges J1–J7 (a fail must quote an exact interviewer line, which code verifies) and verdict-order checks V1–V3, in `runChecks` ([`template.html:902`](../../../prototype/interview/template.html#L902)).
- Tests: Taylor writes. Suggested: port J1–J7 and V1–V3.
- Files (likely): `experiments/challenge/eval.js` (guess)
- Done when: judge results written alongside the code checks.
- Measure: judge pass rate; area-score spread across 3 runs of one candidate (the prototype's open consistency item).

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-20b: summit/v1/docs/challenge-mode-tickets/ring-2-the-review/06-CM-20b-on-demand-eval-judges-and-verdict-checks.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 2: the review, step 6 of 6. Index: docs/challenge-mode-tickets/README.md._
