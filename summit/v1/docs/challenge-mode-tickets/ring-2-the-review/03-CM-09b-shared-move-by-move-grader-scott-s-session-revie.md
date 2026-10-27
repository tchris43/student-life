# CM-09b · Shared move-by-move grader (Scott's Session Review)
Tag: **OWN**: you design it and hand-write the core piece. Run on its own, between Batch 2a and Batch 2b.
You hand-write: the shared grader's exported signature and the per-mode answer-key contract it takes (what a mode must supply, what it gets back), plus the body of the test "a wrong claim is never green".
Skill: shared-module interface design.
Status: blocked on ruling (decision 5) · Depends: CM-09a · Type: new module
- Why: every mode gets the same review (key moments, misconception gate, "you got this"), and modes supply only their answer key (G4).
- Today: Gap-Finder grades with one Scorer call ([`modes/gapfinder/grading.js`](../../../lib/probe/modes/gapfinder/grading.js), `runScorer`). Scott's move review exists only in prototypes: [`prototype/session-review/summit-feedback.html`](../../../prototype/session-review/summit-feedback.html) and the interview's `scoreInterview` ([`template.html:566`](../../../prototype/interview/template.html#L566)).
- RULING NEEDED: When does Scott's move-by-move grader come in, and does challenge share it or start with its own grade()? **Ruling:** challenge uses Scott's move-by-move review from day one (#163; playtest 1).
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>port now as the shared grader (rec) / challenge-only grade first.</details>
- Interface: Taylor writes. Prompt wording: Taylor approves before any eval run.
- Tests: Taylor writes. Suggested: "a wrong claim is never green" (prototype review rule); "a key moment needs the misconception gate to pass".
- Files (likely): `lib/move-review.js` (guess)
- Done when: returns the evidence record + prose for a recorded transcript.
- Measure: grader cost and wall time per session; score consistency across 3 runs of one transcript.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-09b (OWN: I design it and hand-write the core piece): summit/v1/docs/challenge-mode-tickets/ring-2-the-review/03-CM-09b-shared-move-by-move-grader-scott-s-session-revie.md. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, what you'd pick if different). I make the final call; log it in the rulings table.
2. I sketch the design first. Don't propose one. Ask me questions about my sketch and critique it in A Philosophy of Software Design terms (what's hidden, what leaks, what a caller must know). Stop after each round until I say it's settled.
3. I write the test names. You write the test bodies, except any named under "You hand-write:", run them, and show each fails for the right reason.
4. I hand-write the piece named under "You hand-write:". Don't write it, not even as a suggestion. When I'm debugging, give hints (where to look, what to print, which assumption to check), never the fix.
5. You write the plumbing around it, run `npm run test:affected`, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 2: the review, step 3 of 6. Index: docs/challenge-mode-tickets/README.md._
