# CM-17c · Student review for challenge
Status: not started · Depends: CM-09b, CM-10, CM-16 · Type: new module
- Why: the candidate sees the verdict, "did well" / "work on", and the move-by-move review (Scott's design, play-test "Keep").
- Today: the student result is `studentReportView` ([`modes/gapfinder/student-view.js:108`](../../../lib/probe/modes/gapfinder/student-view.js#L108)), an allowlist that never passes `prof_report`, called from [`engine.js:604`](../../../lib/probe/engine.js#L604). The interview review exists only in the prototype.
- Interface: Taylor writes `studentView(stored)`.
- Tests: Taylor writes. Suggested: "prof prose never reaches the student" (answer firewall allowlist).
- Files (likely): `lib/probe/modes/challenge/student-view.js` (guess), `public/challenge.html`
- Done when: the review renders from stored data with no model call.
- Measure: browser suite.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-17c: summit/v1/docs/challenge-mode-tickets/ring-4-the-student-screen/02-CM-17c-student-review-for-challenge.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 4: the student screen, step 2 of 3. Index: docs/challenge-mode-tickets/README.md._
