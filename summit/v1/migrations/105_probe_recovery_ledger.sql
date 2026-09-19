-- ============================================================
-- 105 — a recovery ceiling that survives a restart
-- ============================================================
-- IN ONE LINE: two columns and one atomic claim function, so the cap on how many
-- times a stranded scan may be re-scored stops resetting every time the process
-- boots.
--
-- WHY
--
-- MAX_RECOVERY_ATTEMPTS (lib/probe-v2.js) has always lived in a Map in the web
-- process. That was the right call while the only thing that re-fired scoring was
-- the learner's own /result poll: a poll only happens while a process is up, so a
-- per-process counter and a per-poll-session counter were the same counter.
--
-- The stranded-scoring BOOT SWEEP (2026-09-15) broke that equivalence. It runs at
-- boot, and a crash-looping service boots repeatedly — each time with an empty Map
-- and a fresh budget. A session whose Scorer fails deterministically (a payload the
-- validator always rejects, an over-length transcript) would then be re-scored twice
-- per boot, forever, at three Sonnet calls a go. That is the one spend path the
-- in-process ceiling cannot bound, and it is a path the poll never had.
--
-- WHAT THIS IS NOT. It does not replace the in-process ledger and it never widens
-- anything. The sweep must pass BOTH ceilings; this one only ever refuses more. A
-- read failure therefore degrades to exactly the pre-105 behaviour rather than
-- blocking a learner's rescue — see db.claimProbeRecoverySlot.
--
-- DARK ON ARRIVAL. Nothing reads these columns unless
-- STRANDED_SCORING_PERSISTED_CEILING is on. Applying this migration alone changes
-- no behaviour whatsoever.
--
-- WHY A FUNCTION AND NOT A READ-THEN-WRITE. Same reason as atomic_begin_scoring
-- (028): two web processes overlap during a Render deploy, and a read-modify-write
-- across that boundary would hand both of them the same slot. The guard lives in
-- the WHERE clause so the row count IS the answer.
-- ============================================================

-- ============================================================
-- 1. Columns. Same { attempts, lastAt } SHAPE as the in-memory ledger, so the two
--    guards can be read side by side.
--
--    THEY DO NOT COUNT THE SAME POPULATION, and the shared shape should not be
--    allowed to suggest otherwise. The in-memory Map counts /result-poll re-fires
--    AND sweep re-fires; this column counts SWEEP re-fires only, because the poll
--    path is deliberately untouched (adding a DB round-trip to a 2.5s poll is not
--    free, and the poll never had the restart exposure this exists to close). A
--    session the learner's own tab recovered twice therefore shows 0 here.
--
--    AUDIT: NOTHING RESETS THIS. Not a successful score, not a fresh strand months
--    later — so with the flag on the cap is a per-session LIFETIME cap on sweep
--    recoveries, which is a stronger claim than "the ceiling survives a restart" and
--    reverses the rationale recorded at lib/probe-v2.js:75. That is a live fork for
--    Taylor (2026-09-18), which is part of why this ships dark.
--    NOT NULL DEFAULT 0 so every pre-existing session starts with a full budget —
--    a backfill here would silently strand whoever is mid-recovery at deploy time.
-- ============================================================
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_recovery_attempts integer NOT NULL DEFAULT 0;

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_recovery_last_at timestamptz;

COMMENT ON COLUMN public.sessions.probe_recovery_attempts IS
  'How many times the stranded-scoring SWEEP has re-fired this session, across restarts. NOT a count of all recoveries — the /result poll path re-fires without touching this, so a session its own learner recovered reads 0. Bounded by MAX_RECOVERY_ATTEMPTS (lib/probe-v2.js). Read only when STRANDED_SCORING_PERSISTED_CEILING is on.';
COMMENT ON COLUMN public.sessions.probe_recovery_last_at IS
  'When the last recovery slot was claimed. Enforces the STALE_SCORING_MS minimum spacing for sessions that never write a lease stamp (no_payload, thin-session).';

-- ============================================================
-- 2. The atomic claim. Returns TRUE exactly once per slot.
--
--    The two guards are the same two the in-memory _claimRecoverySlot applies, in
--    the same order:
--      * attempts < p_max_attempts        → the cap
--      * last_at is null OR older than    → the minimum spacing, which is what
--        p_spacing_ms                       covers the sessions that never write a
--                                           lease stamp and so have no other clock
--
--    The caps are PARAMETERS, not literals. The constants live in lib/probe-v2.js
--    and a second copy here would drift the day one of them is tuned — and drift
--    silently, because both numbers would still look plausible.
-- ============================================================
CREATE OR REPLACE FUNCTION public.atomic_claim_recovery_slot(
  p_session_id text,
  p_max_attempts integer,
  p_spacing_ms integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  updated_rows int;
BEGIN
  UPDATE public.sessions
  SET probe_recovery_attempts = probe_recovery_attempts + 1,
      probe_recovery_last_at  = now()
  WHERE session_id = p_session_id
    AND probe_recovery_attempts < p_max_attempts
    AND (
      probe_recovery_last_at IS NULL
      OR probe_recovery_last_at < now() - make_interval(secs => p_spacing_ms / 1000.0)
    );
  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  RETURN updated_rows > 0;   -- TRUE = this caller owns the slot; FALSE = capped, too soon, or no such session
END;
$$;

-- ============================================================
-- 3. GRANTs. New callable surfaces on this project need them explicitly or
--    supabase-js returns 42501 (memory: project_supabase_data_api_grant_change).
--    The two COLUMNS need none — a column added to public.sessions inherits the
--    table's existing grants.
-- ============================================================
GRANT EXECUTE ON FUNCTION public.atomic_claim_recovery_slot(text, integer, integer) TO service_role;

-- ============================================================
-- 4. NOTE for whoever next touches the research views.
--    public.consenting_sessions (077) is `SELECT s.*` over this table. Postgres
--    froze its column list when it was created, so these two columns are NOT
--    visible to research_readonly today — but the next migration that re-runs that
--    CREATE OR REPLACE will append them silently. They are operational counters
--    with no learner content, so this is a note rather than a blocker; it is written
--    down because "a view widened itself" is not a thing anyone goes looking for.
-- ============================================================
