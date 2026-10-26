# CM-16 · Student page
Status: blocked on ruling (decision 10) · Depends: CM-14, CM-15d · Type: new module (page)
- Why: the candidate sees the problem beside the chat with an editor, and none of play-test 1's clutter (U1 stage chips, U2 hint button, U4 badges removed; U5 easy return to summary).
- Today: every probe renders on [`public/probe.html`](../../../public/probe.html) (start screen, chat, scoring wait, report). The interview screen exists only in the prototype artifact ([`template.html`](../../../prototype/interview/template.html), published at the URL in [`prototype/interview/README.md`](../../../prototype/interview/README.md)).
- RULING NEEDED: Separate student page, or a mode of `probe.html`? **Ruling:**
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>separate `challenge.html` (rec) / a mode of `probe.html`.</details>
- Tests: Taylor writes. Suggested: browser spec at a short viewport, wheel-scrolled (layout rule); "editor contents are sent with every message" (U3).
- Files (likely): `public/challenge.html` (guess), `tests/browser/challenge.spec.js` (guess)
- Done when: browser spec green; one manual click-through.
- Measure: page weight; browser suite time.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-16: summit/v1/docs/challenge-mode-tickets/ring-4-the-student-screen/01-CM-16-student-page.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open the ticket's "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, and what you'd pick if different), then I make the final call.
2. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
3. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
4. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 4: the student screen, step 1 of 3. Index: docs/challenge-mode-tickets/README.md._
