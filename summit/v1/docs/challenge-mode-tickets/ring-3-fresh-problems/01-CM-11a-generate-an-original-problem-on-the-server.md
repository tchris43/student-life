# CM-11a · Generate an original problem on the server
Status: not started · Depends: CM-07 (gateway pattern) · Type: new module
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
Work ticket CM-11a: summit/v1/docs/challenge-mode-tickets/ring-3-fresh-problems/01-CM-11a-generate-an-original-problem-on-the-server.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 3: fresh problems, step 1 of 4. Index: docs/challenge-mode-tickets/README.md._
