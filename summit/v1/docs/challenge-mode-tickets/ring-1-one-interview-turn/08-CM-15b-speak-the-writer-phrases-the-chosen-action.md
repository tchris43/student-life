# CM-15b · Speak: the writer phrases the chosen action
Tag: **STEER**: you make the ruling and write the test names; it's built with Batch 1a. It swaps the skeleton's fake writer (CM-15d) for the real one.
Status: built, uncommitted (rulings #159 #161) · Depends: CM-15a · Type: new module
- Why: the candidate hears one natural line that does exactly what the policy chose (P6, P7).
- Today: prototype only. The `WRITER` prompt ([`template.html:469`](../../../prototype/interview/template.html#L469)) plus one instruction per action (`actionInstruction`), called by `writeLine` ([`:493`](../../../prototype/interview/template.html#L493)). It has no instruction yet for `correctSlip` or `answerQuestion`.
- Interface: Taylor writes. Writer wording (including `correctSlip` and `answerQuestion`): Taylor approves.
- Tests: Taylor writes. Suggested: "given `correctSlip`, then the instruction allows stating the fix" (#137); "given advance with `answerQuestion`, then the instruction answers, then moves on" (#138).
- Files (likely): `lib/probe/modes/challenge/writer.js` (guess)
- Done when: every action type has an instruction; stream works through the gateway.
- Measure: writer latency and cost per turn.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-15b (STEER, Batch 1a): summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/08-CM-15b-speak-the-writer-phrases-the-chosen-action.md. It is built with the rest of Batch 1a, not alone. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the batch's ticket files.
1. One line: is the ticket's "Today" still accurate?
2. Add this ticket's section to summit/v1/docs/challenge-mode-tickets/batches/1a-questions.md (create it if missing).
   At most 3 questions: the RULING NEEDED first if there is one (as a question, no options, don't open "Claude's earlier take"), then interface questions only where the code can't answer. Never a question the code answers. Then "Test names: Taylor writes" and 3 suggested names.
   Stop once every ticket in Batch 1a has its section. I answer the sheet in one sitting; log each ruling in the rulings table (shared-todos) with the generalized rule.
3. Build the whole batch unattended, per README step (c). Stop only for something that needs a ruling.
4. Then README step (d): one walkthrough of every commit and a 3-question quiz. Set each ticket's Status to done with the commit hash, in the ticket and the index.
```

_Ring 1: one interview turn, step 8 of 11. Index: docs/challenge-mode-tickets/README.md._
