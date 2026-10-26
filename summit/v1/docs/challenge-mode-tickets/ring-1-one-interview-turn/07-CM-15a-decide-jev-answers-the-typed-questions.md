# CM-15a · Decide: Jev answers the typed questions
Status: **done** (11ef683) · Depends: CM-06b, CM-07 · Type: new module
- Why: the interviewer's judgment (committed, stuck, mid-thought, question, slip) is typed and logged, not buried in a prompt (P1–P4 root cause).
- Today: prototype only, `decide` ([`template.html:396`](../../../prototype/interview/template.html#L396)) asks `jevAsk` ([`:361`](../../../prototype/interview/template.html#L361)). In the codebase, Gap-Finder's only judgment is a Haiku classifier that runs after the reply ([`gapfinder/index.js:195`](../../../lib/probe/modes/gapfinder/index.js#L195)), one turn late.
- Interface: Taylor writes. Question wording (including the new `slip`): Taylor approves.
- Tests: Taylor writes. Suggested: "given Jev's answers, then they map onto chooseAction's input"; "given a missing answer, then it reads as unknown, never as 0".
- Files (likely): `lib/probe/modes/challenge/decide.js` (guess)
- Done when: decision fixtures from exported prototype logs pass.
- Measure: decide latency per turn.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-15a: summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/07-CM-15a-decide-jev-answers-the-typed-questions.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 7 of 11. Index: docs/challenge-mode-tickets/README.md._
