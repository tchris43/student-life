# CM-14 · Start a session from a generated problem
Status: not started · Depends: CM-03, CM-13 · Type: behavior change
- Why: a student can start an interview from a professor's assigned problem or on their own (#133).
- Today: `POST /api/probe/v2/start` ([`server.js:9643`](../../../server.js#L9643)) → `startOrResume` ([`engine.js:1441`](../../../lib/probe/engine.js#L1441)): resume first, then terms + consent, then the publish gate, then mint. Contract tests: [`tests/contracts/probe-engine-start.test.js`](../../../tests/contracts/probe-engine-start.test.js) (12).
- Tests: Taylor writes. Suggested: "given an assigned problem, then the usual gates run (terms, consent, publish)"; "given self-serve, then terms + consent still run" (#103).
- Files (likely): [`lib/probe/engine.js`](../../../lib/probe/engine.js), [`server.js`](../../../server.js)
- Done when: both paths mint a session locked to challenge.
- Measure: unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-14: summit/v1/docs/challenge-mode-tickets/ring-3-fresh-problems/04-CM-14-start-a-session-from-a-generated-problem.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 3: fresh problems, step 4 of 4. Index: docs/challenge-mode-tickets/README.md._
