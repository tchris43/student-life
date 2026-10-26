# CM-04 · The registry picks the mode from the session
Status: **code landed (8277c7d), not done** — open: material key ruling (rec `probe_config.pedagogy`), failed-config-read → base Prober test, pilot suite run · Depends: CM-03 · Type: behavior change (no visible change: one mode)
- Why: grading, the student result and the transcript label stop assuming Gap-Finder.
- Today: `modeFor()` ignores its argument and returns Gap-Finder ([`modes/index.js:40`](../../../lib/probe/modes/index.js#L40)). Grading is bound once at boot ([`wiring.js:58`](../../../lib/probe/wiring.js#L58), validator [`:63`](../../../lib/probe/wiring.js#L63), `runScorer` [`:100`](../../../lib/probe/wiring.js#L100)); the student result hard-codes it ([`engine.js:604`](../../../lib/probe/engine.js#L604)).
- RULING NEEDED: Where should a material say which mode it is, and what should the existing `mode` key keep meaning? **Ruling:** (open — note: the mode is now read off `sessions.pedagogy` (#141); this key is only read at mint)
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>material key name: `probe_config.pedagogy` (rec) / reuse `mode`.</details>
- Interface: Taylor writes `modeFor(...)`'s new input.
- Tests: Taylor writes. Suggested: "given a challenge session, when scoring runs, then the challenge grade is called"; "given a failed config read, then the base Prober runs, never the browser's value" (refactor-plan follow-up; today the browser's value wins on a failed read, [`engine.js:1027`](../../../lib/probe/engine.js#L1027)).
- Files (likely): [`lib/probe/modes/index.js`](../../../lib/probe/modes/index.js), [`lib/probe/wiring.js`](../../../lib/probe/wiring.js), [`lib/probe/engine.js`](../../../lib/probe/engine.js)
- Done when: `grep modeFor(null)` finds nothing outside tests; pilot suite unchanged.
- Measure: pilot suite counts; unit + gate counts.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-04: summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/02-CM-04-the-registry-picks-the-mode-from-the-session.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open the ticket's "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, and what you'd pick if different), then I make the final call.
2. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
3. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
4. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 2 of 11. Index: docs/challenge-mode-tickets/README.md._
