# CM-19a · An interview ended early is still graded
Status: blocked on ruling (decision 12) · Depends: CM-15d · Type: behavior change
- Why: a candidate who ends the interview after a few exchanges still gets a review.
- Today: any probe with ≤ 5 exchanges is marked incomplete and never graded ([`engine.js:45`](../../../lib/probe/engine.js#L45) `MIN_EXCHANGES_TO_SCORE`, checked at the top of `runScoringTrigger` [`:173`](../../../lib/probe/engine.js#L173)).
- RULING NEEDED: Is an interview that ends early still graded, and is there a minimum? **Ruling:**
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>per-mode minimum, early end still graded (rec, from Taylor's step 1 answer) / keep ≤ 5 exchanges = incomplete.</details>
- Tests: Taylor writes. Suggested: "given 4 exchanges and End, then the interview is graded"; "given a Gap-Finder probe with 4 exchanges, then it is still incomplete".
- Files (likely): [`lib/probe/engine.js`](../../../lib/probe/engine.js), the mode interface (a per-mode minimum)
- Done when: the minimum comes from the mode; Gap-Finder unchanged.
- Measure: unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-19a: summit/v1/docs/challenge-mode-tickets/ring-2-the-review/05-CM-19a-an-interview-ended-early-is-still-graded.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open the ticket's "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, and what you'd pick if different), then I make the final call.
2. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
3. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
4. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 2: the review, step 5 of 6. Index: docs/challenge-mode-tickets/README.md._
