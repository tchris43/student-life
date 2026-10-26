# CM-21 · Mutation score on the policy
Status: **done** (7933e96, 26ebfa6, tests 46a4d42; not pushed) · Depends: CM-02 · Type: measurement
- Why: shows how many wrong versions of the interviewer the tests would actually catch.
- Today: 26 table tests on [`policy.js`](../../../lib/probe/modes/challenge/policy.js), two counter-examples checked by hand (listen limit, wrong-check stages). No Stryker config for it (guess).
- Files (likely): `stryker.conf.json` (guess), scoped to [`lib/probe/modes/challenge/policy.js`](../../../lib/probe/modes/challenge/policy.js)
- Done when: score recorded; surviving mutants listed for Taylor to name tests for.
- Measure: Stryker mutation score ([`CLAUDE.md`](../../../CLAUDE.md) metric).

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-21: summit/v1/docs/challenge-mode-tickets/ring-0-interviewer-brain/03-CM-21-mutation-score-on-the-policy.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Take the measurement in the ticket and write the facts into docs/engineering-log.md.
2. Tell me what it shows in plain words (for Stryker: each surviving mutant as "the tests would not notice if ..."), then stop.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 0: interviewer brain, step 3 of 3. Index: docs/challenge-mode-tickets/README.md._
