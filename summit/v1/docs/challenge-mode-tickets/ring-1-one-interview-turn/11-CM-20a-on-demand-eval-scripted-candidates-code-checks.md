# CM-20a · On-demand eval: scripted candidates + code checks
Status: not started · Depends: CM-15d · Type: new module (script, outside the gate)
- Why: Taylor can see whether a change made the interviewer better or worse without playing it himself, before any page exists.
- Today: prototype only, `runChecks` ([`template.html:902`](../../../prototype/interview/template.html#L902)): 4 scripted candidates (strong, silent, commits-fast, stuck) and code checks S1–S6 / R1–R5 that read the decision log, run in the page on Taylor's Claude plan.
- Tests: Taylor writes the persona list and code checks. Suggested: port the four personas and S1–S6, R1–R5.
- Files (likely): `experiments/challenge/eval.js` (guess)
- Done when: runs only behind an explicit env var; excluded from the gate; writes a results file. Uses a fixed hand-written problem until ring 3 exists.
- Measure: code-check pass rate, cost per run, Jev-vs-Claude decision agreement.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-20a: summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/11-CM-20a-on-demand-eval-scripted-candidates-code-checks.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 11 of 11. Index: docs/challenge-mode-tickets/README.md._
