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
2. **[TAYLOR] Create a Supabase project `summit-staging`.** Check your plan's free-project
   limit first. You already run several projects.
3. **[CLAUDE] Copy the SCHEMA only, never the data.** Dump production's schema (tables,
   functions, triggers, grants, RLS policies) and apply it to staging. No real student
   rows cross over: FERPA and the consent rulings apply. Replaying all 112 migration
   files in order is the fallback, but some assume state that only production has.
4. **[CLAUDE] Verify staging matches production:** a table/column/function diff, plus
   the `handle_new_auth_user` trigger and the grants (see
   `project_supabase_data_api_grant_change`).
5. **[TAYLOR] Supabase Auth settings on staging:** site URL and redirect URLs set to the
   staging web address. I'll list the exact values once Render gives you the URL.
6. **[TAYLOR] Create a second Render web service** from the same repo, `summit-staging`.
   Which branch it deploys depends on step 1.
7. **[TAYLOR + CLAUDE] Staging environment variables.** Copy production's, then change
   these. Claude writes the exact list; you paste it in.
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
