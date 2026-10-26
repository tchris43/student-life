# CM-15b · Speak: the writer phrases the chosen action
Status: not started · Depends: CM-15a · Type: new module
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
Work ticket CM-15b: summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/08-CM-15b-speak-the-writer-phrases-the-chosen-action.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
2. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
3. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 8 of 11. Index: docs/challenge-mode-tickets/README.md._
