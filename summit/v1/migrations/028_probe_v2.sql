-- Migration 028: Probe Mode v2 — Decomposer / Prober / Scorer pipeline
--
-- Spec:  summit/v1/notes/specs/probe_scoring_report_spec.md
-- Plan:  summit/v1/notes/plans/probe_scoring_report_plan.md
-- Origin: Taylor 2026-06-10.
--
-- Additive. Replaces the old probe-chat triage→report→taste flow at cutover
-- (old lib/probe-chat.js stays routed-to until probe-v2 is green).
--
-- Key decisions encoded here:
--   * Firewall = TWO SEPARATE report columns (probe_student_report /
--     probe_prof_report). Each endpoint selects ONLY its own column.
--   * Time limit DEFERRED — no active_ms column. Session ends via end_probe
--     or the finish button only.
--   * Courses/enrollment = OPTION (b) STUB. probe_materials + probe_enrollments
--     are standalone stub tables for the first build; pre-pilot they fold into
--     migration 016's courses/enrollments. Marked STUB so they don't ossify.
--
-- Apply via Supabase Dashboard SQL Editor (MCP is read-only).

-- ============================================================
-- 1. sessions: probe-v2 columns (additive, mirrors migration 019's probe_report)
-- ============================================================
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_student_report jsonb,   -- FIREWALL: learner-only
  ADD COLUMN IF NOT EXISTS probe_prof_report    jsonb,   -- FIREWALL: prof-only
  ADD COLUMN IF NOT EXISTS probe_completion     text,    -- 'complete' | 'incomplete'
  ADD COLUMN IF NOT EXISTS probe_scored_at      timestamptz,
  ADD COLUMN IF NOT EXISTS probe_scoring_started_at timestamptz,  -- scoring-claim LEASE stamp
  ADD COLUMN IF NOT EXISTS probe_end_id         text,    -- idempotency key for scoring
  ADD COLUMN IF NOT EXISTS material_id          uuid;    -- FK → probe_materials (stub)

ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_probe_completion_check;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_probe_completion_check
  CHECK (probe_completion IS NULL OR probe_completion IN ('complete', 'incomplete'));

-- ============================================================
-- 2. probe_materials — Decomposer payload (STUB for option (b))
--    probe_payload holds the principle hierarchy + seeds + ANSWER KEY + rubric
--    + depth target. SERVER-ONLY — never selected into a client response.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.probe_materials (
  material_id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id  uuid REFERENCES auth.users(id),   -- the professor
  course_id      text,                              -- STUB; FK to courses pre-pilot
  title          text,
  probe_payload  jsonb,                             -- SERVER-ONLY (answer key lives here)
  payload_status text NOT NULL DEFAULT 'decomposing'
    CHECK (payload_status IN ('decomposing', 'ready', 'published')),
  published_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- 3. probe_enrollments — STUB enrollment gate (option (b))
--    Pre-pilot this is replaced by migration 016's enrollments table.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.probe_enrollments (
  user_id   uuid NOT NULL REFERENCES auth.users(id),
  course_id text NOT NULL,
  PRIMARY KEY (user_id, course_id)
);

-- ============================================================
-- 4. free_full_session_claims — one free full Summit session per user, ever
-- ============================================================
CREATE TABLE IF NOT EXISTS public.free_full_session_claims (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id),
  claimed_at timestamptz NOT NULL DEFAULT now(),
  session_id text,
  status     text NOT NULL DEFAULT 'claimed'
);

-- ============================================================
-- 5. atomic_claim_free_session — returns TRUE iff this call won the claim.
--    Mirrors the atomic_decrement_credit SECURITY DEFINER pattern.
-- ============================================================
CREATE OR REPLACE FUNCTION public.atomic_claim_free_session(p_user_id uuid, p_session_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  claimed_rows int;
BEGIN
  INSERT INTO public.free_full_session_claims (user_id, session_id)
  VALUES (p_user_id, p_session_id)
  ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS claimed_rows = ROW_COUNT;
  RETURN claimed_rows > 0;   -- TRUE = first claim; FALSE = already used
END;
$$;

-- ============================================================
-- 6. atomic_begin_scoring — transition probe_v2_active → probe_v2_scoring
--    EXACTLY ONCE, for the OWNER only. The claim is a LEASE, not a permanent
--    lock, so a scoring run that dies mid-flight (crash/deploy/dropped conn)
--    doesn't wedge the session forever. The WHERE guard does triple duty:
--      * user_id=p_user_id        → ownership: a non-owner flips zero rows →
--        FALSE → no scoring (data-layer backstop behind the endpoint's 404).
--      * phase='probe_v2_active'  → idempotency: end_probe-twice and
--        end_probe∥finish-button resolve to a single Scorer run.
--      * OR a STALE scoring lease  → recovery: a session stuck in 'scoring' for
--        > 1 minute (dead claimant) is re-claimable; the reload/retry re-scores.
--    1-min lease comfortably exceeds the worst-case 3-attempt retry chain (each
--    Scorer attempt is request-timeout-bounded), so a still-running Scorer is
--    not prematurely reclaimed in the normal case. The rare reclaim of a slow
--    retry just runs a 2nd Scorer (pennies, last-write-wins) — no data harm.
--    markResultsDelayed (db helper) sets probe_scoring_started_at stale so a
--    HANDLED failure is re-claimable immediately, without waiting out the lease.
-- ============================================================
CREATE OR REPLACE FUNCTION public.atomic_begin_scoring(p_session_id text, p_user_id uuid, p_end_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  updated_rows int;
BEGIN
  UPDATE public.sessions
  SET phase = 'probe_v2_scoring', probe_end_id = p_end_id, probe_scoring_started_at = now()
  WHERE session_id = p_session_id
    AND user_id    = p_user_id
    AND (
      phase = 'probe_v2_active'
      OR (phase = 'probe_v2_scoring'
          AND (probe_scoring_started_at IS NULL
               OR probe_scoring_started_at < now() - interval '1 minute'))
    );
  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  RETURN updated_rows > 0;   -- TRUE = this call claimed scoring; FALSE = owned+actively-scoring (fresh lease) / not owner
END;
$$;

-- ============================================================
-- 7. Widen sessions_phase_check for the 4 probe-v2 phases
--    (mirror migration 024 — preserves all existing phases)
-- ============================================================
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_phase_check;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_phase_check
  CHECK (phase = ANY (ARRAY[
    -- Full Summit
    'intake'::text,
    'loop'::text,
    'awaiting_close_response'::text,
    'closed'::text,
    -- Probe Mode v1 (lib/probe-chat.js — kept until cutover)
    'probe_intake'::text,
    'probe_triage'::text,
    'probe_report'::text,
    'taste_loop'::text,
    'taste_closed'::text,
    'awaiting_conversion'::text,
    -- Probe Mode v2 (lib/probe-v2.js)
    'probe_v2_active'::text,
    'probe_v2_scoring'::text,
    'probe_v2_report'::text,
    'probe_v2_incomplete'::text
  ]));

-- ============================================================
-- 8. GRANTs — new tables on this project need explicit grants or supabase-js
--    returns 42501 (memory: project_supabase_data_api_grant_change, Oct 2026).
--    Server uses the service_role key.
-- ============================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON public.probe_materials          TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.probe_enrollments        TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.free_full_session_claims TO service_role;
GRANT EXECUTE ON FUNCTION public.atomic_claim_free_session(uuid, text)  TO service_role;
GRANT EXECUTE ON FUNCTION public.atomic_begin_scoring(text, uuid, text) TO service_role;
