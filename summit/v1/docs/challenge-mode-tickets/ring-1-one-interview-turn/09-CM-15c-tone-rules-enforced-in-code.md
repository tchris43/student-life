# CM-15c · Tone rules enforced in code
Status: not started · Depends: CM-15b · Type: new module (pure check + one rewrite)
- Why: the interviewer never says grading words or repeats itself (P7), checked by code rather than hoped for.
- Today: prototype only. `lineProblem` ([`template.html:486`](../../../prototype/interview/template.html#L486)) flags a draft, and `writeLine` ([`:493`](../../../prototype/interview/template.html#L493)) rewrites it once.
- Tests: Taylor writes. Suggested: "given a line containing a grading word, then one rewrite runs"; "given a repeated sentence from the last two turns, then one rewrite runs"; "given the rewrite also fails, then it is sent and logged".
- Files (likely): `lib/probe/modes/challenge/tone.js` (guess)
- Done when: table tests pass.
- Measure: Stryker on `tone.js`; rewrite rate in the eval.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-15c: summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/09-CM-15c-tone-rules-enforced-in-code.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 9 of 11. Index: docs/challenge-mode-tickets/README.md._
