# CM-08 · Store the evidence record
Tag: **OWN**: you design it and hand-write the core piece. Run on its own, first in ring 2, before Batch 2a.
You hand-write: the evidence record's shape check (rejects any status outside the four, #136) and the one persist function that is its only writer. You name both.
Skill: data modeling and ownership.
Status: blocked on ruling (decision 4) · Depends: CM-03 · Type: behavior change
- Why: the report, class view and project seeder read one record whatever mode produced it (#136).
- Today: scoring saves six fixed fields ([`engine.js:330`](../../../lib/probe/engine.js#L330) → [`db.js:6407`](../../../db.js#L6407) `persistProbeReports`): student, prof, principleGaps, lectureScore, headline, gapClasses. Anything else a mode returns is dropped. Everything is keyed by principle id.
- RULING NEEDED: Where should the evidence record be stored? **Ruling:** a new jsonb `evidence` column on the session (#163).
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>jsonb columns on `sessions` (rec) / a new reports table.</details>
- Interface: the record shape is ruled (#135/#136); Taylor writes the persist function's signature.
- Tests: Taylor writes. Suggested: "given an evidence record with status missed, then it is stored and read back unchanged"; "given a status outside the four, then it is rejected".
- Files (likely): migration (guess), [`db.js`](../../../db.js), [`lib/probe/engine.js`](../../../lib/probe/engine.js)
- Done when: migration on staging + prod; GRANTs added (Supabase 42501 trap).
- Measure: [`db.js`](../../../db.js) line count; unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-08 (OWN: I design it and hand-write the core piece): summit/v1/docs/challenge-mode-tickets/ring-2-the-review/01-CM-08-store-the-evidence-record.md. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, what you'd pick if different). I make the final call; log it in the rulings table.
2. I sketch the design first. Don't propose one. Ask me questions about my sketch and critique it in A Philosophy of Software Design terms (what's hidden, what leaks, what a caller must know). Stop after each round until I say it's settled.
3. I write the test names. You write the test bodies, except any named under "You hand-write:", run them, and show each fails for the right reason.
4. I hand-write the piece named under "You hand-write:". Don't write it, not even as a suggestion. When I'm debugging, give hints (where to look, what to print, which assumption to check), never the fix.
5. You write the plumbing around it, run `npm run test:affected`, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 2: the review, step 1 of 6. Index: docs/challenge-mode-tickets/README.md._
