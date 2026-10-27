# Batch 1a — question sheet

CM-15b + CM-15c (CM-15a already done, 11ef683). These swap the real writer and the tone check into
the CM-15d skeleton, so answer this sheet after the skeleton walks. Claude then builds the batch
unattended (README, "How to run a batch"). CM-04's questions moved to `3b-questions.md`.

Write your answer under each **Answer:**. A one-line answer plus one sentence of why is enough.

---

## CM-15b · Speak: the writer phrases the chosen action (STEER)

**Is "Today" still accurate?** One line is stale. The prototype **does** now have instructions for
`correctSlip` and `answerQuestion` (`SLIP_FIX` at `prototype/interview/template.html:419`, and the
prefix in `actionInstruction` at `:422`). The line numbers have also moved: `WRITER` is at `:441`
and `writeLine` at `:469`.

1. **Prompt wording (mandatory stop):** should the writer prompt (`template.html:418-454`: `NO_LEAD`,
   `SLIP_FIX`, `WRITER`, and one instruction per action) move into v1 word for word, the way
   decide.js's Jev questions did? Or do you want to change any of it first? Either way you approve
   the exact text before any eval runs.
   **Answer:** Port word for word minus the name; text approved 2026-10-27 (`1a-writer-prompt.md`). Writer keeps the answer key (#159).

2. The prototype sends the writer the **candidate's name** ("Greet them by name"). The writer is
   Claude, not Jev, so #152 doesn't cover it. Should v1's writer get the student's first name,
   or open without a name?
   **Answer:** No name (#159).

3. With CM-15c, a draft can fail the tone check and get rewritten once. Should the student watch
   the first draft stream in live (fast, but the text may visibly change into the rewrite)? Or
   should the line be held back until it passes (no visible change, but a slower first word on
   every turn)?
   **Answer:** Hold until it passes (#159).

**Test names: Taylor writes.** Suggested:
- "given `correctSlip`, then the instruction states the fix before the chosen move" (#137, #140)
- "given advance with `answerQuestion`, then the instruction answers first, then moves on" (#138)
- "given every action type the policy can return, then each has an instruction"

**Your test names:**

---

## CM-15c · Tone rules enforced in code (DELEGATE, share from prototype)

**Is "Today" still accurate?** Yes, but the line numbers moved: `lineProblem` is at `:458` and
`writeLine` at `:469`. The prototype also checks one rule the ticket doesn't list: more than one
question in a line forces a rewrite.

1. **How far back does the repeat check look?** The prototype's comment (`template.html:455`) and
   the ticket both say the last **two** interviewer turns, but the code checks the last **four**
   (`:463`). Which is right?
   **Answer:** 4 turns (#161).

**Test names: Claude writes.** Planned names, veto any:
- "given a line with a grading word mid-interview, then one rewrite runs"
- "given a grading word inside a slip correction or the closing line, then no rewrite"
- "given two questions in one line, then one rewrite runs"
- "given a sentence repeated from a recent interviewer turn, then one rewrite runs"
- "given the rewrite also fails, then the rewrite is sent and the miss is counted"
- parity: "the artifact's inlined copy matches v1's `tone.js`"

**Vetoes:**
