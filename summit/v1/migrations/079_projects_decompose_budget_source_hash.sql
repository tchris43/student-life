-- =====================================================================
-- 079 — projects.decompose_budget_source_hash: make the retry ceiling real
-- =====================================================================
-- IN ONE LINE
--   Remembers WHICH source material a project's retry budget was last reset for, so
--   uploading the same file twice can't buy a fresh budget.
--
-- 2026-08-17. shared-todo #273 residue.
--
--
-- THE PROBLEM
--
-- The decompose gate has a LIFETIME retry ceiling: 9 attempts per project
-- (MAX_TOTAL_ATTEMPTS), then the learner's retry button disappears. That button is a
-- real money boundary — each press starts a fresh 3-attempt run of forced Opus calls at
-- max_tokens 128000. (Scott's #273 sighting of 6-12 attempts was 2-4 presses, not a
-- runaway auto-retry.)
--
-- But decompose_attempts only ever counts UP. Nothing resets it. So a lifetime ceiling
-- with no way to clear it means one unparseable PDF bricks the project forever, and the
-- learner's only way out is Taylor editing the database by hand.
--
-- Taylor's ruling: new source material earns a fresh budget. "New material is a new
-- problem."
--
--
-- WHY A HASH INSTEAD OF JUST "AN UPLOAD HAPPENED"
--
-- This column exists because the first version of that rule had a hole.
--
--   It reset the counter on any call to scheduleProjectDecompose, which fires on every
--   upload. Nothing ever compared the material. So re-uploading the SAME file reset the
--   counter — the "lifetime" ceiling silently degraded into "9 per upload press." The
--   exhausted banner even advertised the loophole: "uploading a different or smaller
--   file gives it a fresh start."
--
--   (Caught by the intent-check pass before it shipped.)
--
-- Storing the hash is what makes "is this DIFFERENT material?" a question the code can
-- actually answer, instead of one it assumes the answer to.
--
--
-- SCHEMA CHOICES
--
--   WHAT IT HOLDS — a sha256 hex digest of the concatenated source text, exactly as
--   getProjectSourceText returns it. Deliberately NOT a per-file hash: the carve is
--   derived from the whole concatenation, so adding a 4th file to 3 must read as a
--   change.
--
--   NULLABLE, no default, no backfill — NULL means "no reset has ever been recorded,"
--   which is true of every project that exists before this ships. Since NULL compares
--   unequal to any real hash, the first upload after deploy grants one reset and the
--   column starts working from there. Chosen so the migration's worst case is ONE FREE
--   BUDGET, never a lockout.
--
--   NO CHECK / NO LENGTH CONSTRAINT — same call as 075's status column. A bad value
--   here should be visibly wrong, not a failed write. This sits on a fire-and-forget
--   path, and rejecting a row would cost the learner their carve just to protect a
--   budget tag.
--
--   NO INDEX — only ever read by primary key, alongside the rest of the project row.
--
--   NO NEW GRANT — service_role already holds the projects grants, and a new column
--   inherits the table's.
--
--
-- DEPLOY ORDER: EITHER WAY IS SAFE
--
-- The reset write goes through setProjectDecomposeStatus, which never throws by
-- contract (db.js). If the column isn't there yet, the reset just fails and logs, and
-- the learner is left with a ceiling that's too TIGHT — the carve itself still works.
--
-- Note the contrast with 078, which had to be applied BEFORE its code: that one rode in
-- a single combined update that would have taken a whole report down. This one doesn't.
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS decompose_budget_source_hash text;  -- sha256 of the source the budget was last reset for (079)

COMMENT ON COLUMN public.projects.decompose_budget_source_hash IS
  'Which source material this project''s decompose retry budget was last reset for: '
  'a sha256 hex digest of the concatenated project source text (#273 residue, '
  '2026-08-17). '
  'WHY: the retry ceiling (MAX_TOTAL_ATTEMPTS) is LIFETIME, and only genuinely NEW '
  'material clears it. Comparing this hash is what stops re-uploading the same file '
  'from buying a fresh budget. '
  'NULL = no reset recorded yet. NULL compares unequal to every real hash, so a NULL '
  'grants exactly one reset — deliberately, so the migration''s worst case is one free '
  'budget rather than a locked-out project.';
