# CM-15d · Wire the turn and log every decision
Status: blocked on ruling (decision 9) · Depends: CM-15a–c · Type: behavior change
- Why: "why didn't it move on?" is answered by reading a log, and the log is the test data (G6).
- Today: prototype only, `step` ([`template.html:506`](../../../prototype/interview/template.html#L506)) runs decide → policy → write and pushes one log row per turn ([`:526`](../../../prototype/interview/template.html#L526): Jev's answers, action, engine, latency) into the artifact's database. The codebase keeps no decision log; Gap-Finder's only per-turn state is `probe_state` (the counter).
- RULING NEEDED: Where should the per-turn decision log live? **Ruling:**
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>decision log on the session as jsonb (rec) / a new table.</details>
- Interface: Taylor writes challenge's `openingTurn` and `takeTurn`.
- Tests: Taylor writes. Suggested: "given a turn, then the log row holds Jev's answers, the action, engine and latency"; "given the policy returns close, then `ended` is true and scoring runs".
- Files (likely): `lib/probe/modes/challenge/index.js` (guess), [`lib/probe/modes/index.js`](../../../lib/probe/modes/index.js)
- Done when: a scripted interview runs end to end against mocks, on a fixed hand-written problem (fresh problems are ring 3).
- Measure: turn wall time (decide + policy + write).

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-15d: summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/10-CM-15d-wire-the-turn-and-log-every-decision.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open the ticket's "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, and what you'd pick if different), then I make the final call.
2. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
3. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
4. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 10 of 11. Index: docs/challenge-mode-tickets/README.md._
