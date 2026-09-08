-- Migration 101 — make a failed or hung carve say what happened to it
--
-- IN ONE LINE: record WHERE a carve is and WHY its last attempt failed, so the
-- next failure diagnoses itself instead of being reconstructed from guesses.
--
-- WHY (measured in production 2026-09-04, project 650df0e5)
-- A learner's carve failed, retried, and hung. What the row could say afterwards:
--
--   decompose_status = 'failed'   decompose_reason = 'process_lost'
--
-- and 'process_lost' is not an observation. It is what the stale-'running'
-- reaper SYNTHESIZES fifteen minutes after a row stops moving — it means "this
-- row went quiet", not "the process died". The two real questions were both
-- unanswerable from the database:
--
--   1. WHY DID ATTEMPT 1 FAIL? It completed a full 296-second, $0.445 Opus call
--      and was rejected. The reason existed in memory and was thrown away:
--      runProjectDecomposeWithRetry passes suppressFailedStatus while attempts
--      remain (correctly — AC3 says the learner must not see a retry button
--      mid-retry), and that suppression drops the REASON along with the status.
--      So an attempt that fails and is retried leaves no trace at all.
--
--   2. WHERE DID ATTEMPT 2 STOP? It wrote 'running', spent an attempt, and was
--      never heard from again. No token_usage row was written — but that only
--      proves the call never COMPLETED, since the usage row is written after
--      finalMessage() resolves. "Never reached Anthropic" and "reached Anthropic
--      and hung mid-stream" are the same picture from here, and they call for
--      opposite fixes.
--
-- ============================================================
-- projects.decompose_diag — the run's own account of itself
-- ============================================================
--
-- WHY A SEPARATE COLUMN rather than richer values in decompose_reason: that
-- column is load-bearing product state. bucketForReason() sorts every value in
-- it into transient / actionable / internal, and that sort decides whether a
-- learner is auto-retried, handed a retry button, or told the problem is ours
-- (lib/decompose-runner.js:138). An unenumerated value there falls to 'internal'
-- and takes the retry button away. Diagnostics must not be able to do that, so
-- they live somewhere that nothing routes on.
--
-- Written fire-and-forget, never read by the learner-facing state machine except
-- for one field (`hb`, below). Nothing here may ever gate a carve.
--
-- SHAPE (documented here because it is JSON and therefore unenforced):
--   {
--     "run_started_at":  iso8601,   -- when this RUN (all attempts) began
--     "attempt":         int,       -- 1-based WITHIN THIS RUN. NOT decompose_attempts,
--                                   -- which is a LIFETIME counter: after two learner
--                                   -- retries the diag reads 1 while the column reads 7.
--                                   -- run_started_at is what ties a diag to its run.
--     "phase":           text,      -- precheck|source|context|model|validate|
--                                   -- triage|store|backoff|done
--     "phase_started_at": iso8601,
--     "chunk":           {"index": int, "total": int} | null,
--     "last_attempt_reason": text | null,  -- ANSWERS QUESTION 1
--     "timings_ms":      {"<phase>": int, ...},  -- cumulative per phase
--     "hb":              int        -- heartbeats written by this run
--   }
--
-- `hb` IS THE ONE FIELD WITH TEETH, and it answers question 2. A live carve
-- rewrites this row every 30 seconds, which refreshes decompose_updated_at and
-- proves the process still exists. That is what lets deriveDecomposeState stop
-- waiting fifteen minutes: a row that has EVER heartbeat (hb >= 1) is known to
-- come from a process that would still be heartbeating if it were alive, so it
-- can be called dead in ~2 minutes instead of 15. A row with no `hb` — every row
-- written before this migration deployed, and any written by an older instance
-- mid-rollout — keeps the old 15-minute window. The short window is therefore
-- opt-in BY EVIDENCE rather than by a version flag, and a mixed deploy cannot
-- false-reap a healthy carve.
--
-- AUDIT: hb is a COUNT, not a timestamp, on purpose. The timestamp that matters
-- is decompose_updated_at, which the heartbeat already refreshes and which the
-- staleness check already reads; a second clock here could disagree with it.
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS decompose_diag jsonb;

COMMENT ON COLUMN public.projects.decompose_diag IS
  'Diagnostics for the headless carve: phase, per-phase timings, the reason the '
  'previous attempt failed, and a heartbeat counter. Migration 101. Written '
  'fire-and-forget by lib/decompose-runner.js. Nothing routes on it except the '
  'hb field, which shortens process-loss detection for rows known to heartbeat. '
  'NOT learner-facing and never a gate.';
