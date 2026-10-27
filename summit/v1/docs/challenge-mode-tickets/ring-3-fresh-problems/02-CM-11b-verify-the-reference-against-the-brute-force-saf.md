# CM-11b · Verify the reference against the brute force, safely
Tag: **OWN**: you design it and hand-write the core piece. Run on its own, between Batch 3a and Batch 3b.
You hand-write: the sandbox runner: the function that runs generated Python with time and memory limits, no network or filesystem, and kills it at the limit; plus the body of the test "given code that opens a file or socket, then it fails".
Skill: running untrusted code safely.
Status: blocked on ruling (decision 7) · Depends: CM-11a · Type: new module
- Why: a student never sees a problem whose answer key is wrong.
- Today: prototype only, `verifyProblem` ([`template.html:296`](../../../prototype/interview/template.html#L296)) runs Python in the browser with Skulpt ([`:248`](../../../prototype/interview/template.html#L248)). The server runs no user or generated code anywhere.
- RULING NEEDED: How should generated Python be run safely on the server? **Ruling:**
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>how to run generated Python. Options: (A) subprocess with time/memory limits, no network/filesystem (rec: simplest, real CPython); (B) Pyodide in Node (no OS access, slower, heavier); (C) a hosted sandbox service (another vendor, another data flow).</details>
- Tests: Taylor writes. Suggested: "given a reference that disagrees on one edge case, then the problem is rejected"; "given code that loops forever, then it is killed at the limit"; "given code that opens a file or socket, then it fails".
- Files (likely): `lib/python-sandbox.js` (guess)
- Done when: 8–12 edge cases + 30 random inputs run; a failing problem triggers a retry.
- Measure: verification wall time; pass rate over 20 generations.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-11b (OWN: I design it and hand-write the core piece): summit/v1/docs/challenge-mode-tickets/ring-3-fresh-problems/02-CM-11b-verify-the-reference-against-the-brute-force-saf.md. Read summit/v1/docs/challenge-mode-tickets/README.md ("How to run a batch"), then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then the ticket and every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, what you'd pick if different). I make the final call; log it in the rulings table.
2. I sketch the design first. Don't propose one. Ask me questions about my sketch and critique it in A Philosophy of Software Design terms (what's hidden, what leaks, what a caller must know). Stop after each round until I say it's settled.
3. I write the test names. You write the test bodies, except any named under "You hand-write:", run them, and show each fails for the right reason.
4. I hand-write the piece named under "You hand-write:". Don't write it, not even as a suggestion. When I'm debugging, give hints (where to look, what to print, which assumption to check), never the fix.
5. You write the plumbing around it, run `npm run test:affected`, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 3: fresh problems, step 2 of 4. Index: docs/challenge-mode-tickets/README.md._
