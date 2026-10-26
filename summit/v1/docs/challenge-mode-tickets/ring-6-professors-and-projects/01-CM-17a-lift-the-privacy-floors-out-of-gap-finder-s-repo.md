# CM-17a · Lift the privacy floors out of Gap-Finder's report
Status: not started · Depends: CM-08 · Type: pure move
- Why: every mode's class report keeps the 5-student and 2-student minimums without copying them (rule 7).
- Today: the floors live inside Gap-Finder's shaper ([`modes/gapfinder/report.js:22`](../../../lib/probe/modes/gapfinder/report.js#L22), `shapeProfReport` [`:327`](../../../lib/probe/modes/gapfinder/report.js#L327)), and its header asks for them to be lifted before a second mode arrives.
- Tests: existing [`tests/contracts/probe-mode-gapfinder.test.js`](../../../tests/contracts/probe-mode-gapfinder.test.js) pins them; no new names.
- Files (likely): [`lib/probe/modes/gapfinder/report.js`](../../../lib/probe/modes/gapfinder/report.js), `lib/class-report.js` (guess)
- Done when: contract tests green with no edits.
- Measure: line counts.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-17a: summit/v1/docs/challenge-mode-tickets/ring-6-professors-and-projects/01-CM-17a-lift-the-privacy-floors-out-of-gap-finder-s-repo.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. List the existing tests that pin this border, run them, and report the counts.
2. Give me 2-4 questions to think about for the move in A Philosophy of Software Design terms (what should end up hidden, what could leak). No options, no recommendation. Stop. I propose the move; you critique it, then I make the final call.
3. After I decide: ask me to predict which files change, make the move with no test edits, and list red flags with line references.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 6: professors and projects, step 1 of 3. Index: docs/challenge-mode-tickets/README.md._
