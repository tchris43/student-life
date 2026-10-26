# CM-19b · Feature flag
Status: not started · Depends: CM-14 · Type: behavior change
- Why: nobody sees challenge mode until it is switched on.
- Today: flags are read with `isFlagOn` ([`lib/feature-flags.js:41`](../../../lib/feature-flags.js#L41)); there is no challenge flag.
- Tests: Taylor writes. Suggested: "given the flag off, then challenge start returns 404 and nothing renders"; "given the flag on, then a session starts".
- Files (likely): [`lib/feature-flags.js`](../../../lib/feature-flags.js), start route, `public/challenge.html` (guess)
- Done when: flag defaults off on staging and prod.
- Measure: unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-19b: summit/v1/docs/challenge-mode-tickets/ring-4-the-student-screen/03-CM-19b-feature-flag.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 4: the student screen, step 3 of 3. Index: docs/challenge-mode-tickets/README.md._
