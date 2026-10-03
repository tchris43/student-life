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
| *(nothing)* | Starts its own server on port 3089 (`PILOT_PORT`), mock AI, fake sign-in, **no database**. Only flows that need no probe can run. |
| `PILOT_DB_URL` + `PILOT_DB_SERVICE_KEY` + `PILOT_DB_ANON_KEY` | Same local server, mock AI, but on that Supabase project (use **staging**). Real sign-in → also needs `PILOT_EMAIL_TEMPLATE`. |
| `PILOT_BASE_URL=https://summit-staging-qgb7.onrender.com` | Runs against a deployed site. Real AI. Needs `PILOT_EMAIL_TEMPLATE`. |
| `PILOT_EMAIL_TEMPLATE=you+pilot-{tag}@gmail.com` | How new accounts are named when sign-in is real. |
| `PILOT_ACCESS_CODE` | Beta access code — makes the "subscribed" student. |
| `PILOT_PROBE_URL` / `PILOT_PROBE_TITLE` | Reuse a probe published by hand instead of publishing one. |
| `ANTHROPIC_API_KEY` | For the simulated student and referee (ai / measure tiers). |

Production is refused by host and by sign-in project.

## Files
- `code/` deterministic flows · `ai/` model-judged flows · `constraints/` measurements
- `helpers/world.js` how a person signs up, publishes a probe, takes one
- `helpers/fake-auth.js` stand-in for Supabase sign-in on the local server (keeps tests off production)
- `helpers/sim-student.js` the paid simulated student + referee
