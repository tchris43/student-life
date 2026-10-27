# CM-16 · Student page
Tag: **STEER**: you make the ruling and write the test names; it's built with Batch 4a.
Status: blocked on ruling (decision 10) · Depends: CM-14, CM-15d · Type: new module (page)
- Why: the candidate sees the problem beside the chat with an editor, and none of play-test 1's clutter (U1 stage chips, U2 hint button, U4 badges removed; U5 easy return to summary).
- Today: every probe renders on [`public/probe.html`](../../../public/probe.html) (start screen, chat, scoring wait, report). The interview screen exists only in the prototype artifact ([`template.html`](../../../prototype/interview/template.html), published at the URL in [`prototype/interview/README.md`](../../../prototype/interview/README.md)).
- RULING NEEDED: Separate student page, or a mode of `probe.html`? **Ruling:**
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>separate `challenge.html` (rec) / a mode of `probe.html`.</details>
- Tests: Taylor writes. Suggested: browser spec at a short viewport, wheel-scrolled (layout rule); "editor contents are sent with every message" (U3).
- Files (likely): `public/challenge.html` (guess), `tests/browser/challenge.spec.js` (guess)
- Also carries (moved from CM-15d, 2026-10-27):
  - **The engine says hello** (#157): the greeting shows when the session starts, before the student types.
  - **Duplicate sends are ignored** (#156, #158): the page stamps each message with an id; the engine claims it before running the turn, the way grading claims `endId`. Touches every mode's turn, so Gap-Finder too. Un-TODO the duplicate-send test in `tests/unit/challenge-skeleton.test.js`.
- Done when: browser spec green; one manual click-through.
- Measure: page weight; browser suite time.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-16 (STEER, Batch 4a): summit/v1/docs/challenge-mode-tickets/ring-4-the-student-screen/01-CM-16-student-page.md. It is built with the rest of Batch 4a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/4a-questions.md (create it if missing).
   At most 3 questions: the RULING NEEDED first if there is one (as a question, no options, don't open "Claude's earlier take"), then interface questions only where the code can't answer. Never a question the code answers. Then "Test names: Taylor writes" and 3 suggested names.
   Stop once every ticket in Batch 4a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 4: the student screen, step 1 of 3. Index: docs/challenge-mode-tickets/README.md._
