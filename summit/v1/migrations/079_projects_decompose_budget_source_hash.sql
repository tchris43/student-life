-- =====================================================================
-- 079 — projects.decompose_budget_source_hash: make the retry ceiling real
-- =====================================================================
-- Context (2026-08-17, shared-todo #273 residue). The decompose gate now carries a
-- LIFETIME spend ceiling: MAX_TOTAL_ATTEMPTS = 9 attempts per project, after which the
-- learner's retry button disappears. Each press starts a fresh 3-attempt run of forced
-- Opus calls at max_tokens 128000, so the button is a real money boundary — Scott's
-- #273 observation of 6-12 attempts was 2-4 presses, not a runaway auto-retry.
--
-- A lifetime cap is only survivable if something clears it, because decompose_attempts
-- otherwise ONLY ever increments — nothing anywhere resets it. Taylor's ruling: new
-- source material earns a fresh budget ("new material is a new problem"). Without that,
-- one unparseable PDF bricks the project permanently and the learner's only path back is
-- Taylor editing the database by hand.
--
-- WHY A HASH, AND NOT JUST "AN UPLOAD HAPPENED" (the bug this column exists to fix).
-- The first cut reset the counter on any call to scheduleProjectDecompose, which fires
-- on upload. Nothing compared the material. So re-uploading the SAME file reset the
-- counter, the ceiling degraded to "9 per upload press", and the exhausted banner
-- ("uploading a different or smaller file gives it a fresh start") pointed straight at
-- the loophole. Caught by the intent-check pass before it shipped. This column is the
-- memory that makes "different material" checkable rather than assumed.
--
-- Schema-choice notes:
--   - text, NULLABLE, no default, no backfill. NULL = no budget reset has ever been
--     recorded for this project, which is every project existing before this ships.
--     A NULL compares unequal to any real hash, so the FIRST upload after deploy grants
--     one reset and then the column starts doing its job. That is the additive-safe
--     direction: the failure mode of the migration is one free budget, not a lockout.
--   - Holds a sha256 hex digest of the concatenated source text, exactly what
--     getProjectSourceText returns. NOT a per-file hash: the carve is derived from the
--     whole concatenation, so adding a fourth file to three must read as a change.
--   - No CHECK, no length constraint. Same reasoning as 075's status column: a wrong
--     value here should be visibly wrong, never a failed write on a fire-and-forget path
--     that would cost the learner their carve to protect a budget tag.
--   - No index. It is only ever read by primary key alongside the rest of the project row.
--   - No new GRANT: service_role already holds the projects grants and a new column
--     inherits the table's.
--
-- FAIL-SOFT, so this can deploy in either order relative to the code. The reset write
-- goes through setProjectDecomposeStatus, which never throws by contract (db.js) — if
-- the column is missing, the reset fails, is logged, and the learner keeps a ceiling
-- that is too TIGHT rather than the carve failing. The opposite of 078: nothing here is
-- in the single-update path that would take a whole report down.
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS decompose_budget_source_hash text;  -- sha256 of the source the budget was last reset for (079)

COMMENT ON COLUMN public.projects.decompose_budget_source_hash IS
  'sha256 hex of the concatenated project source text as of the last decompose '
  'attempt-budget reset (#273 residue, 2026-08-17). The retry ceiling '
  '(MAX_TOTAL_ATTEMPTS) is lifetime, and only genuinely NEW material clears it; this '
  'column is what distinguishes new material from the same file uploaded twice. '
  'NULL = no reset recorded yet, which grants exactly one — a NULL compares unequal '
  'to every real hash.';
