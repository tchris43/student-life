# CM-17b · Professor report goes through the mode
Status: not started · Depends: CM-17a · Type: behavior change (Gap-Finder unchanged)
- Why: a professor sees interview results in their class report, not an empty Gap-Finder row.
- Today: the class report ([`server.js:10976`](../../../server.js#L10976)) and completion strip ([`server.js:10723`](../../../server.js#L10723)) call Gap-Finder's shapers directly through the [`lib/probe-v2.js`](../../../lib/probe-v2.js) facade, skipping the registry.
- Interface: Taylor writes `profSection(stored)`.
- Tests: Taylor writes. Suggested: "given a class with interview sessions, then each student's row shows the interview section"; "given a Gap-Finder class, then the report is unchanged".
- Files (likely): [`server.js`](../../../server.js), [`lib/probe-v2.js`](../../../lib/probe-v2.js), [`lib/probe/modes/gapfinder/report.js`](../../../lib/probe/modes/gapfinder/report.js)
- Done when: no route reaches [`gapfinder/report.js`](../../../lib/probe/modes/gapfinder/report.js) except through the registry.
- Measure: pilot suite.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-17b: summit/v1/docs/challenge-mode-tickets/ring-6-professors-and-projects/02-CM-17b-professor-report-goes-through-the-mode.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 6: professors and projects, step 2 of 3. Index: docs/challenge-mode-tickets/README.md._
