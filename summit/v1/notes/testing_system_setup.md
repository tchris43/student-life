# Setting up the testing system: staging, scenarios, Scott (2026-09-28)

Owner tags: **[TAYLOR]** is dashboard clicks only you can do. **[CLAUDE]** is repo and
config work. **[SCOTT]** is Scott's.

---

## Phase 1: Staging (a safe copy of Summit with production settings)

Why it exists: the gate runs with a fake model and Sentry off. The 2026-09-22 outage
could only be seen with production settings. Staging is where those settings get
exercised before real users hit them.

1. ~~Rule the open decision~~ **RULED 2026-09-28 (#66): staging gates production.** Staging
   auto-deploys `main`; production deploys from a `production` branch, promoted only after a
   staging smoke test passes.
2. ~~Create the Supabase project~~ **DONE 2026-09-29.** Project ref
   `omtuezwefqknkeucvdta`, us-west-2 (same region as prod), in the "Summit" org, now on
   Pro. Dashboard name is `Student_life` until renamed. Pooler host is `aws-0-us-west-2`
   (prod is `aws-1`).
3. ~~Copy the schema~~ **DONE 2026-09-29.** `pg_dump --schema-only --schema=public` of
   prod, loaded with `psql -1` (all-or-nothing). No data crossed. Two adjustments: the
   `on_auth_user_created` trigger on `auth.users` was added by hand (a public-only dump
   skips it), and the `research_readonly` role was created NOLOGIN first, matching prod.
   Dropped: `ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin` (not allowed to postgres;
   staging already has identical defaults). The migration files can NOT rebuild the
   schema: base tables like `sessions`/`messages` were never in them.
4. ~~Verify~~ **DONE 2026-09-29.** Identical counts: 42 tables, 3 views, 18 functions,
   117 indexes, 133 constraints, 1263 grants, RLS on all 42, both triggers; column
   fingerprint (name, type, default, nullability) md5-matches prod. 0 data rows.
   AUDIT: any future migration must now be applied to BOTH projects, or staging drifts.
5. **[TAYLOR] Supabase Auth settings on staging:** site URL and redirect URLs set to the
   staging web address. I'll list the exact values once Render gives you the URL.
6. ~~Create the Render service~~ **DONE 2026-09-29.** `summit-staging`, free instance,
   deploys `main`, https://summit-staging-qgb7.onrender.com. `/api/health` reports
   `db: ok`. Free tier sleeps after 15 min idle and has 512 MB, so a large-PDF memory
   failure on staging may be the machine, not a bug.
   **NOT YET GATING:** production (`summit`) still deploys `main` directly. Staging only
   gates production once production is switched to a `production` branch (ruling #66).
7. ~~Environment variables~~ **DONE 2026-09-29, except Stripe.** Applied with
   `scripts/staging-env-sync.js --from summit --apply` (rules in `notes/staging_env.md`).
   Stripe test-mode keys, prices and webhook are still unset, so checkout does not work on
   staging yet. Original intent, kept for reference:
   - `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` → the staging project
   - Stripe → **test-mode** keys, and a test webhook pointing at the staging URL
   - `ADMIN_PASSWORD` / `OPS_PASSWORD` → different from production
   - Sentry → the same project with `environment=staging`, so staging errors are
     tagged and never mixed in with pilot alerts
   - Resend → a test sender, or emails switched off, so no real inbox gets staging mail
   - `ANTHROPIC_API_KEY` → a separate key if you want staging spend tracked on its own
     (it costs real money either way)
8. **[CLAUDE] Seed test accounts:** one professor and two students, written into a
   seed file in the repo, never pasted into chat.
9. **[TAYLOR] Smoke test:** one real probe on staging, from upload to report. If it
   works, staging is live.

## Phase 2: Scenarios become tests

10. **[CLAUDE] Turn PB1–PB12 into Playwright tests,** each named by its ID
    ("PB4: refresh mid-scan keeps history"). They run in the gate against the local
    server.
11. **[CLAUDE] Let the same tests also run against staging** (a `BASE_URL` switch;
    today `playwright.config` is hard-wired to localhost).
12. **[CLAUDE] Add a coverage check:** a script that lists every scenario ID in
    `tests/behavior/*.md` that has no test yet.
13. **[TAYLOR] See it:** `npx playwright show-report` gives the green/red list.

## Phase 3: Scott

14. **[CLAUDE] Write the testing plan.** Paste into a new conversation: *"Do the task
    in summit/v1/notes/testing_plan_brief.md."*
15. **[CLAUDE] Onboard Scott:** his staging login, where scenario files live, how to
    write one (PB1–PB12 are the examples), and how to report a failed manual run
    (the in-product bug report, with the scenario ID in it).
16. **[SCOTT] Write scenarios** for the next station, and run the manual pass on staging.

## Phase 4: The weekly rhythm

- **Taylor:** one `/refactor` border per week.
- **Scott:** scenarios for the next station, plus a manual pass on staging after each
  landing.
- **Claude:** turns scenarios into tests, runs the gate, and keeps the coverage check
  honest.
- The scenario ID is the thread: scenario → test → manual result → bug.

---

## The decision (step 1): RULED, staging gates production (#66)

**Does staging gate production?**

- **Yes (recommended):** staging deploys `main` automatically. Production deploys from
  a `production` branch that only moves after a staging smoke test passes. Pushing to
  `main` no longer ships to users by itself.
- **No:** both deploy `main`. Staging is only a place for manual testing, and it
  catches nothing before users do.
