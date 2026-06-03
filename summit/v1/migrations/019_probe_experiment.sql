-- =====================================================================
-- Migration 019 — Probe experiment infrastructure
-- Date: 2026-06-02
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Foundational data layer for the Probe + taste-first conversion flow
--   (probe_experiments_plan.md step 3, expanded scope folding in steps
--   24 + 25). Three additions:
--
--   1. public.experiment_events — funnel measurement for any cohort-based
--      experiment. Logs the upstream events Stripe doesn't cover (viewed
--      report, clicked CTA, viewed offer, declined). Stripe webhook
--      remains the source of truth for 'paid' — we don't duplicate it
--      here. Funnel analysis JOINs experiment_events ← → stripe payment
--      rows on (user_id, time window).
--
--   2. public.profiles.experiment_cohort — cohort tag for the current
--      user. Populated when a user redeems a cohort-tagged bypass_code
--      (see Concern 3 in probe_taste_first_design.md). Non-null cohort
--      routes the chat handler to the variant flow; null = main flow,
--      untouched.
--
--   3. public.sessions.probe_report — stores the structured Probe report
--      produced after intake for cohort sessions. Read by the frontend
--      for the gap-list render, and by Agent 3 single-gap mode to know
--      which gap to target. JSONB so the schema can evolve with Scott's
--      pedagogy work.
--
-- Why now (Taylor 2026-06-01):
--   Step 3 of probe_experiments_plan.md is the first reviewable batch of
--   the Probe + taste-first build. This migration is the smallest piece
--   that can land without functional change (additive only, no impact on
--   the existing main chat flow). Per the isolation discipline locked in
--   probe_taste_first_design.md, every new addition is grep-able and
--   leaves existing tables/columns/grants alone.
--
-- Backfill strategy:
--   None. experiment_events has no existing rows to fill. profiles.
--   experiment_cohort defaults NULL — every existing user is correctly
--   "not in a cohort." sessions.probe_report defaults NULL — every
--   existing session is correctly "no Probe report."
--
-- Backwards compat:
--   All three additions are nullable / defaultable. Existing /api/chat,
--   /api/me/state, /api/my-sessions, etc. continue to work unchanged —
--   they don't reference the new column/table. Adding a column to
--   profiles and sessions does NOT trigger any GRANT changes (migrations
--   001 + earlier sessions migrations already grant service_role full
--   access to those tables).
--
-- GRANTs:
--   experiment_events: service_role-only SELECT/INSERT, mirroring the
--   other server-side telemetry tables (token_usage, scores). The server
--   is the only writer, and the only reader for funnel analysis.
--   experiment_cohort + probe_report: no GRANT change needed (additive
--   columns on existing tables).
-- =====================================================================


-- =====================================================
-- 1. experiment_events — cohort funnel events
-- =====================================================
CREATE TABLE IF NOT EXISTS public.experiment_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cohort        text NOT NULL,
  event_type    text NOT NULL CHECK (event_type IN (
    'viewed_report',
    'click_close_first_gap',
    'view_offer',
    'click_start',
    'decline',
    'abandoned'
  )),
  session_id    text REFERENCES public.sessions(session_id) ON DELETE SET NULL,
  metadata      jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Per-user funnel reconstruction (what did THIS user do).
CREATE INDEX IF NOT EXISTS idx_experiment_events_user_cohort
  ON public.experiment_events(user_id, cohort);

-- Cohort-wide funnel aggregation (how many of each event type fired in
-- cohort X). Used by funnel analysis queries.
CREATE INDEX IF NOT EXISTS idx_experiment_events_cohort_type
  ON public.experiment_events(cohort, event_type);

ALTER TABLE public.experiment_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.experiment_events TO service_role;


-- =====================================================
-- 2. profiles.experiment_cohort — cohort routing tag
-- =====================================================
-- NULL = not in any cohort, normal main-flow user. Populated by the code
-- redemption flow when a user redeems a cohort-tagged bypass_code (the
-- metadata.cohort field is copied from bypass_codes onto profiles).
-- Single-cohort assumption for now — if a user joins a second cohort
-- later, this overwrites. Acceptable for Experiment 1.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS experiment_cohort text;


-- =====================================================
-- 3. sessions.probe_report — structured Probe report
-- =====================================================
-- JSONB to allow the report schema to evolve with Scott's pedagogy work
-- without future migrations. Currently expected shape (subject to Scott):
--   { gaps: [{ gap_id, location_on_map, evidence_from_transcript }, ...] }
-- No numeric score field — pure gap list per Taylor 2026-06-01 lock.
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_report jsonb;


-- =====================================================
-- POST-MIGRATION VERIFICATION (run separately in SQL editor)
-- =====================================================
-- Each query below is on a single line so you can strip the leading
-- `-- ` and run it directly without breaking line continuation.
--
-- 1. Confirm experiment_events table (expect 1 row):
-- SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = 'experiment_events';
--
-- 2. Confirm indexes (expect 3 rows — pk + 2 named):
-- SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'experiment_events';
--
-- 3. Confirm new columns (expect 2 rows):
-- SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND ((table_name = 'profiles' AND column_name = 'experiment_cohort') OR (table_name = 'sessions' AND column_name = 'probe_report'));
--
-- 4. Confirm GRANTs (expect service_role with SELECT + INSERT):
-- SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'experiment_events';
