# CS111 pilot suite

One test per flow in `notes/specs/cs111_pilot_flows.md`, named with the flow's heading.
Written from that file alone (black-box). **Not in the deploy gate** — the flows describe
what Summit should do, so red is expected. Red = a pilot bug. Skipped with `SETUP:` =
the test could not build its world (the reason says what was missing).

| Command | What runs | Cost |
|---|---|---|
| `npm run test:pilot` | 20 code flows, mock AI | free |
| `npm run test:pilot:ai` | 6 AI-behavior flows, real model + simulated student + referee | paid |
| `npm run test:pilot:measure` | constraints, printed as actual vs target (never fail) | paid |

## Where it runs

Put settings and keys in `summit/v1/.env.pilot` (gitignored). The paid tiers default to
deployed staging; the free tier runs a local mock-AI server, on the staging database
when `PILOT_DB_*` is set. Run the paid AI tier after a prompt change.

| Setting | Effect |
|---|---|
| *(nothing)* | Starts its own server on port 3089 (`PILOT_PORT`), mock AI, fake sign-in, **no database**. **Nothing past signup can run**: signup refuses to finish until the terms acceptance and consent are saved (since 2026-10-05), and with no database both answer 503 — the suite then FAILS loudly with "PILOT SUITE NEEDS A DATABASE" rather than skipping. |
| `PILOT_DB_URL` + `PILOT_DB_SERVICE_KEY` + `PILOT_DB_ANON_KEY` | Same local server, mock AI, but on that Supabase project (use **staging**). Real sign-in → also needs `PILOT_EMAIL_TEMPLATE`. |
| `PILOT_BASE_URL=https://summit-staging-qgb7.onrender.com` | Runs against a deployed site. Real AI. Needs `PILOT_EMAIL_TEMPLATE`. |
| `PILOT_EMAIL_TEMPLATE=you+pilot-{tag}@gmail.com` | How new accounts are named when sign-in is real. |
| `PILOT_ACCESS_CODE` | Beta access code — makes the "subscribed" student. |
| `PILOT_PROBE_URL` / `PILOT_PROBE_TITLE` | Reuse a probe published by hand instead of publishing one. |
| `ANTHROPIC_API_KEY` | For the simulated student and referee (ai / measure tiers). |

**The suite needs a database (`PILOT_DB_*`, staging) for anything past signup.**

Production is refused by host and by sign-in project.

## Files
- `code/` deterministic flows · `ai/` model-judged flows · `constraints/` measurements
- `helpers/world.js` how a person signs up, publishes a probe, takes one
- `helpers/fake-auth.js` stand-in for Supabase sign-in on the local server (keeps tests off production)
- `helpers/sim-student.js` the paid simulated student + referee

## Run time and what a run leaves behind
- A good run at `PILOT_WORKERS=4` is ~5 min. Every setup wait is bounded: clicks 20s, page
  loads 30s, a probe build `PILOT_BUILD_TIMEOUT_MS` (2 min mock / 6 min real, retried once
  under a new title), the whole shared setup 6 min. A stuck build ends as a `SETUP:` skip.
- The shared instructor + probe live in `test-results/pilot-probe-cache.json` (gitignored),
  keyed by server + database + AI. Workers reuse it across runs and across Playwright's
  worker restarts; only one worker builds it (`.lock` file). If it fails, the rest of
  that run skips at once with the same reason (`pilot-probe-failed.json`). Delete the
  cache to start fresh.
- Accounts: 23 new staging accounts a run (16 fresh students, one per student test; five
  for the Reynolds class, two instructors for the tests that publish their own probe),
  plus one instructor the first time the cache is empty.
- Summit's API allows 30 requests a minute per signed-in user (ruling #91; per address
  only when signed out), so the default is 4 workers. If a run still logs
  `[pilot] Summit said busy`, drop to `PILOT_WORKERS=2`; `answer()` waits as long as
  `Retry-After` asks, up to 2 minutes.
- Fixing one flow? Run just it: `npm run test:pilot -- -g "signed-out"` (seconds, not
  the whole suite).
