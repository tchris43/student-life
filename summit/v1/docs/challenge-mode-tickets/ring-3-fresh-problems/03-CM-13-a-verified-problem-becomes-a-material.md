# CM-13 · A verified problem becomes a material
Status: blocked on ruling (decision 8) · Depends: CM-11b · Type: behavior change
- Why: one problem is one material (G5), so the problem bank and Reynolds's "probe on a challenge problem" need no new table.
- Today: a material is created by a professor ([`db.js:7472`](../../../db.js#L7472), `ownerUserId` required) and needs a published payload with a principle list before anyone can start it ([`engine.js:1441`](../../../lib/probe/engine.js#L1441), the publish gate). The owner gets a fresh attempt every time (ruling #87, same function).
- RULING NEEDED: Who owns a self-serve problem's material, given ruling #87? **Ruling:**
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>self-serve material owner: a system owner with the student recorded (rec) / the student (then #87 means every start is fresh and the report is never routed back).</details>
- Interface: Taylor writes `makeMaterial(source)`.
- Tests: Taylor writes. Suggested: "given a self-serve problem, when the student returns, then their own report comes back" (#87 collision); "given a problem, then the answer key is sealed from the turn and visible to grade".
- Files (likely): [`db.js`](../../../db.js), `lib/probe/modes/challenge/index.js` (guess)
- Done when: a verified problem is a published material row.
- Measure: unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-13: summit/v1/docs/challenge-mode-tickets/ring-3-fresh-problems/03-CM-13-a-verified-problem-becomes-a-material.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open the ticket's "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, and what you'd pick if different), then I make the final call.
2. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
3. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
4. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 3: fresh problems, step 3 of 4. Index: docs/challenge-mode-tickets/README.md._
