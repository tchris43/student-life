# CM-06a · Gap-Finder owns its turn: move the body into the mode
Status: done (2580e03) · Depends: CM-05 · Type: pure move
- Why: the engine stops knowing what a Gap-Finder turn looks like, so a second kind of turn can sit beside it (Ruling A).
- Today: `runTurn` ([`engine.js:974`](../../../lib/probe/engine.js#L974), ~400 lines) builds the prompt, messages and counter note by calling ~10 small mode hooks ([`:1027–1116`](../../../lib/probe/engine.js#L1027-L1116)), streams, retries, persists, then updates the counter after the reply ([`:1269`](../../../lib/probe/engine.js#L1269)). The hooks are listed at [`modes/gapfinder/index.js:20-39`](../../../lib/probe/modes/gapfinder/index.js#L20-L39).
- Interface: **Taylor writes** `takeTurn` (design doc's revised interface: `{ input: {text, editor, signal}, history, state, sealedMaterial } → { stream, state, decision, ended }`). Open in the interface: does the mode return a stream, or get a write function?
- Files (likely): [`lib/probe/engine.js`](../../../lib/probe/engine.js), [`lib/probe/modes/gapfinder/index.js`](../../../lib/probe/modes/gapfinder/index.js), [`lib/probe/modes/gapfinder/turn.js`](../../../lib/probe/modes/gapfinder/turn.js)
- Done when: CM-05 tests and the pilot suite are green with no test edits.
- Measure: line count of [`engine.js`](../../../lib/probe/engine.js) before/after; pilot suite.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-06a: summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/04-CM-06a-gap-finder-owns-its-turn-move-the-body-into-the.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. List the existing tests that pin this border, run them, and report the counts.
2. Give me 2-4 questions to think about for the move in A Philosophy of Software Design terms (what should end up hidden, what could leak). No options, no recommendation. Stop. I propose the move; you critique it, then I make the final call.
3. After I decide: ask me to predict which files change, make the move with no test edits, and list red flags with line references.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 4 of 11. Index: docs/challenge-mode-tickets/README.md._
