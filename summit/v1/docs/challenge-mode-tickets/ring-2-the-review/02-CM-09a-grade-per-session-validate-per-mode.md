# CM-09a · Grade per session, validate per mode
Status: not started · Depends: CM-04, CM-08 · Type: behavior change (Gap-Finder unchanged)
- Why: a challenge session is graded by the challenge grader, not Gap-Finder's schema.
- Today: the validator is compiled once at boot from Gap-Finder's `gradeSchema` ([`wiring.js:63`](../../../lib/probe/wiring.js#L63)), which requires `principle_gaps`. A different shape fails 3 times and the session sits at "results delayed" ([`engine.js:173`](../../../lib/probe/engine.js#L173) `runScoringTrigger`).
- Tests: Taylor writes. Suggested: "given a challenge session, when grade returns the challenge shape, then it validates and persists"; "given a Gap-Finder session, then scoring is byte-identical".
- Carried from CM-06b: the turn's editor contents and signal reach the mode but are NOT saved with the turn ([`engine.js:1080`](../../../lib/probe/engine.js#L1080) persists `messages` only). The grader cannot grade code it never sees, so decide here whether they're saved and where.
- Files (likely): [`lib/probe/wiring.js`](../../../lib/probe/wiring.js), [`lib/probe/engine.js`](../../../lib/probe/engine.js)
- Done when: validator chosen per session; pilot suite unchanged.
- Measure: pilot suite; unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-09a: summit/v1/docs/challenge-mode-tickets/ring-2-the-review/02-CM-09a-grade-per-session-validate-per-mode.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 2: the review, step 2 of 6. Index: docs/challenge-mode-tickets/README.md._
