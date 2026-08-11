-- =====================================================================
-- Migration 075 — projects decompose status (the gate's memory)
-- Date: 2026-08-11
-- Author: Taylor (ruling) / Claude (SQL drafting)
-- =====================================================================
-- Purpose (shared-todo #263):
--   Since #256 (commit 30cffb7) the Master-Decomposer runs in the BACKGROUND when a
--   source lands on a project. It records only SUCCESS: runProjectDecompose logs and
--   returns { ran:false, reason } without writing anything on every failure path
--   (lib/decompose-runner.js:190-206). So "master_decomposition IS NULL" means
--   in-flight OR dead, indistinguishably, forever.
--
--   That was tolerable while the carve was a WARM START — the Architect stage
--   re-decomposes on demand, so a dead background run cost latency, not access
--   (lib/decompose-runner.js:19-23).
--
--   TAYLOR RULED 2026-08-11: gate the session on a successful carve. That reverses
--   the warm start, which makes a silent failure a LOCKOUT rather than a delay. These
--   columns are what let the gate tell "still working" from "dead", and what lets a
--   learner get themselves unstuck. Full spec + the 8 ACs:
--   summit/v1/notes/specs/decompose_gate_spec.md
--
-- Schema-choice notes (additive posture, same as 069 kind / 072 is_input / 073):
--   - status is a COARSE text state ('running' | 'ready' | 'failed'), and the
--     retryable/actionable/internal BUCKET is derived in JS from `reason`, not stored.
--     Deliberately the OPPOSITE choice from 073's pin-at-insert: there, reclassifying
--     billed history would be wrong, so the value had to be frozen. Here the bucketing
--     is a PRODUCT ruling about what the learner is shown, and Taylor should be able to
--     move a reason between buckets without a migration and a backfill of rows whose
--     meaning did not change. One source of truth, in lib/decompose-runner.js.
--   - No CHECK on status: the writer is a single module and the value set is small,
--     and a CHECK would turn a future state into a failed write on a fire-and-forget
--     background path. AUDIT: that also means a typo'd status is silently storable —
--     the unit test on the status writer is the gate, not the database.
--   - reason stores the runner's OWN reason string verbatim (model_failed, truncated,
--     decomposition_invalid, ...) so a support question is answerable from the row.
--   - attempts counts every run INCLUDING server auto-retries, which is what caps the
--     auto-retry at two; it is not a count of learner button presses.
--   - updated_at is load-bearing, not bookkeeping: it is the ONLY way to detect
--     process loss. A 'running' row whose updated_at is far in the past lost its
--     process to a deploy and nobody will ever finish it (AC7). Without this column
--     that project shows a spinner forever.
--   - NULL status = never attempted. Distinct from 'failed' and it must stay that way:
--     a project whose debounce timer was unref'd away by a deploy before the run ever
--     started (lib/decompose-runner.js — handle.unref()) has NO row-level trace at all,
--     and the read path treats NULL-with-a-source as needing a kick, not as an error.
--
-- No new GRANT needed — new columns inherit the table's grants and `projects`
-- predates the 2026-10-30 grant change.
--
-- ⚠ APPLY BEFORE THE CODE DEPLOYS. db.js will send these columns on the status
--   write; without them PostgREST rejects the whole UPDATE (the 033/047/065/066/069
--   silent-row-drop shape). Here that failure is loud rather than silent — the gate
--   would never see 'ready' and every new project would block — but it is still a
--   deploy-order dependency.
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS decompose_status     text,        -- 'running' | 'ready' | 'failed'; NULL = never attempted
  ADD COLUMN IF NOT EXISTS decompose_reason     text,        -- the runner's raw reason on a failure
  ADD COLUMN IF NOT EXISTS decompose_attempts   integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS decompose_updated_at timestamptz;

COMMENT ON COLUMN public.projects.decompose_status IS
  'Shared-todo #263: coarse state of the background Master-Decompose. NULL = never '
  'attempted, ''running'' = a run is in flight, ''ready'' = carve stored, ''failed'' = '
  'terminal failure (see decompose_reason). The retryable/actionable/internal bucket is '
  'derived from decompose_reason in lib/decompose-runner.js, deliberately not stored.';

COMMENT ON COLUMN public.projects.decompose_updated_at IS
  'Shared-todo #263: last status transition. Load-bearing — a ''running'' row with a '
  'stale updated_at is how process loss (a deploy mid-carve) is detected and reported '
  'as retryable instead of spinning forever.';

-- Partial index for the stale-'running' sweep. Only running rows are ever scanned for
-- process loss, and they are a tiny slice of the table.
CREATE INDEX IF NOT EXISTS projects_decompose_running_idx
  ON public.projects (decompose_updated_at)
  WHERE decompose_status = 'running';

-- ---------------------------------------------------------------------
-- Backfill
-- ---------------------------------------------------------------------
-- A project that already HAS a stored carve is 'ready' by definition — that is exactly
-- what the pre-#263 code proved by writing master_decomposition. Marking it keeps the
-- gate's read path uniform (it never has to fall back to sniffing master_decomposition).
--
-- Everything else stays NULL. In particular, pre-#256 projects that were designed
-- WITHOUT a background carve stay NULL and are exempt from the gate by a different
-- rule — the gate only applies where master_gameplan IS NULL (AC2). Marking them
-- 'failed' here would be wrong twice: they did not fail, and it would invite a future
-- reader to gate on status alone and lock out every existing learner.
UPDATE public.projects
   SET decompose_status = 'ready',
       decompose_updated_at = COALESCE(decompose_updated_at, now())
 WHERE master_decomposition IS NOT NULL
   AND decompose_status IS NULL;
