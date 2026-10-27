# CM-18 · Seed a project from the findings
Tag: **OWN**: you design it and hand-write the core piece. Run on its own, after Batch 6a.
You hand-write: the ownership check (the session belongs to the student asking, before anything is seeded) and the body of the test "seeding twice does nothing".
Skill: authorization and idempotency.
Status: blocked on ruling (decision 11) · Depends: CM-08, CM-17c · Type: behavior change
- Why: an interview's misses become a Summit project, and only the misses (meeting action item).
- Today: `POST /api/projects/seed-from-probe` ([`server.js:7587`](../../../server.js#L7587)) picks the session by id or the newest with a report, whatever mode ([`db.js:6165`](../../../db.js#L6165)), then `carryProbeIntoSeededProject` ([`lib/seed-carry.js:26`](../../../lib/seed-carry.js#L26)) writes the student report + gap classes as a "Probe diagnostic findings" note. Tests: [`tests/unit/seed-from-probe-api.test.js`](../../../tests/unit/seed-from-probe-api.test.js).
- RULING NEEDED: Should success.html's "newest session" pick include interviews? **Ruling:**
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>interviews seed only with an explicit session id (rec) / included in success.html's most-recent pick.</details>
- Tests: Taylor writes. Suggested: "given findings, then only missed and shown-with-help items reach the project" (#136); "given lane=fluency, then it routes to Fluency" (#135); "given no session id, then an interview is never picked".
- Files (likely): [`server.js`](../../../server.js), [`lib/seed-carry.js`](../../../lib/seed-carry.js), [`db.js`](../../../db.js)
- Done when: a seeded project's diagnostic note carries the interview's items.
- Measure: unit + gate.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-18 (OWN: I design it and hand-write the core piece): summit/v1/docs/challenge-mode-tickets/ring-6-professors-and-projects/03-CM-18-seed-a-project-from-the-findings.md. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, what you'd pick if different). I make the final call; log it in the rulings table.
2. I sketch the design first. Don't propose one. Ask me questions about my sketch and critique it in A Philosophy of Software Design terms (what's hidden, what leaks, what a caller must know). Stop after each round until I say it's settled.
3. I write the test names. You write the test bodies, except any named under "You hand-write:", run them, and show each fails for the right reason.
4. I hand-write the piece named under "You hand-write:". Don't write it, not even as a suggestion. When I'm debugging, give hints (where to look, what to print, which assumption to check), never the fix.
5. You write the plumbing around it, run `npm run test:affected`, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 6: professors and projects, step 3 of 3. Index: docs/challenge-mode-tickets/README.md._
