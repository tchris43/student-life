# CM-13 · A verified problem becomes a material
Tag: **STEER**: you make the ruling and write the test names; it's built with Batch 3b.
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
Work ticket CM-13 (STEER, Batch 3b): summit/v1/docs/challenge-mode-tickets/ring-3-fresh-problems/03-CM-13-a-verified-problem-becomes-a-material.md. It is built with the rest of Batch 3b, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/3b-questions.md (create it if missing).
   At most 3 questions: the RULING NEEDED first if there is one (as a question, no options, don't open "Claude's earlier take"), then interface questions only where the code can't answer. Never a question the code answers. Then "Test names: Taylor writes" and 3 suggested names.
   Stop once every ticket in Batch 3b has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 3: fresh problems, step 3 of 4. Index: docs/challenge-mode-tickets/README.md._
