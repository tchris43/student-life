# CM-08 · Store the evidence record
Status: blocked on ruling (decision 4) · Depends: CM-03 · Type: behavior change
- Why: the report, class view and project seeder read one record whatever mode produced it (#136).
- Today: scoring saves six fixed fields ([`engine.js:330`](../../../lib/probe/engine.js#L330) → [`db.js:6407`](../../../db.js#L6407) `persistProbeReports`): student, prof, principleGaps, lectureScore, headline, gapClasses. Anything else a mode returns is dropped. Everything is keyed by principle id.
- RULING NEEDED: Where should the evidence record be stored? **Ruling:**
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>jsonb columns on `sessions` (rec) / a new reports table.</details>
- Interface: the record shape is ruled (#135/#136); Taylor writes the persist function's signature.
- Tests: Taylor writes. Suggested: "given an evidence record with status missed, then it is stored and read back unchanged"; "given a status outside the four, then it is rejected".
- Files (likely): migration (guess), [`db.js`](../../../db.js), [`lib/probe/engine.js`](../../../lib/probe/engine.js)
- Done when: migration on staging + prod; GRANTs added (Supabase 42501 trap).
- Measure: [`db.js`](../../../db.js) line count; unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-08: summit/v1/docs/challenge-mode-tickets/ring-2-the-review/01-CM-08-store-the-evidence-record.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open the ticket's "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, and what you'd pick if different), then I make the final call.
2. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
3. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
4. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 2: the review, step 1 of 6. Index: docs/challenge-mode-tickets/README.md._
