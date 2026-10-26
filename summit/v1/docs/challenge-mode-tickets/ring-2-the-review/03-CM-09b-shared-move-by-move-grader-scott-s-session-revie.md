# CM-09b · Shared move-by-move grader (Scott's Session Review)
Status: blocked on ruling (decision 5) · Depends: CM-09a · Type: new module
- Why: every mode gets the same review (key moments, misconception gate, "you got this"), and modes supply only their answer key (G4).
- Today: Gap-Finder grades with one Scorer call ([`modes/gapfinder/grading.js`](../../../lib/probe/modes/gapfinder/grading.js), `runScorer`). Scott's move review exists only in prototypes: [`prototype/session-review/summit-feedback.html`](../../../prototype/session-review/summit-feedback.html) and the interview's `scoreInterview` ([`template.html:566`](../../../prototype/interview/template.html#L566)).
- RULING NEEDED: When does Scott's move-by-move grader come in, and does challenge share it or start with its own grade()? **Ruling:**
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>port now as the shared grader (rec) / challenge-only grade first.</details>
- Interface: Taylor writes. Prompt wording: Taylor approves before any eval run.
- Tests: Taylor writes. Suggested: "a wrong claim is never green" (prototype review rule); "a key moment needs the misconception gate to pass".
- Files (likely): `lib/move-review.js` (guess)
- Done when: returns the evidence record + prose for a recorded transcript.
- Measure: grader cost and wall time per session; score consistency across 3 runs of one transcript.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-09b: summit/v1/docs/challenge-mode-tickets/ring-2-the-review/03-CM-09b-shared-move-by-move-grader-scott-s-session-revie.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open the ticket's "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, and what you'd pick if different), then I make the final call.
2. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
3. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
4. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 2: the review, step 3 of 6. Index: docs/challenge-mode-tickets/README.md._
