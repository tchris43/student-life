# CM-22 · Staging
Status: not started · Depends: rings 0–4 · Type: deploy
- Why: the whole path works on a real server before any student touches it.
- Today: `main` deploys to staging; `production` deploys to prod (CLAUDE.md "Staging first"). Staging has schema but no data. Slices 1–2 are committed but not pushed.
- Files: migrations to staging + prod; `TYPESAFE_API_KEY` on Render (both); flag on staging only.
- Done when: Taylor completes one interview on staging start to finish, and the staging checklist (#367) is ticked.
- Measure: one full interview's turn latency, generation time, grading time, total cost.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-22: summit/v1/docs/challenge-mode-tickets/ring-5-staging-and-first-student/01-CM-22-staging.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Check every prerequisite in the ticket and report which are met, with evidence.
2. List what is left for me to do by hand, one line each. Change nothing.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 5: staging and first student, step 1 of 2. Index: docs/challenge-mode-tickets/README.md._
