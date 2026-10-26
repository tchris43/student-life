# CM-06b · The engine passes structured input to the mode
Status: done (7b483b4) · Depends: CM-06a · Type: behavior change (Gap-Finder ignores the new fields)
- Why: the editor contents and the buttons reach the mode (play-test U3, G2).
- Today: `runTurn` reads only `messages`, `sessionId` and `probeMode` from the body ([`engine.js:974`](../../../lib/probe/engine.js#L974)); the hand-off from `/api/chat` is [`server.js:2290`](../../../server.js#L2290). Any other field is dropped.
- Ruled 2026-10-26 (rulings #149–#151):
  - Typed text stays in `history` only; the new input carries what history can't: `{ editor, signal }` (#149).
  - Each mode exports `parseInput(body)`; the engine calls it before the stream opens, so a bad value is a 400, and the mode still never sees the request (#150).
  - Modes name their own signals, except `end`, which the engine fixes and acts on (#151, applying #135/#136).
  - Saving editor/signal with the turn is out of scope here → carried to CM-09a.
- Tests: Taylor writes. Suggested: "given a body with editor text, when a turn runs, then the mode receives it" (U3); "given signal=end, then the mode receives the signal, not a typed word".
- Files (likely): [`lib/probe/engine.js`](../../../lib/probe/engine.js), [`server.js`](../../../server.js)
- Done when: the field reaches the mode; Gap-Finder's output unchanged.
- Measure: unit + gate counts.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-06b: summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/05-CM-06b-the-engine-passes-structured-input-to-the-mode.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 5 of 11. Index: docs/challenge-mode-tickets/README.md._
