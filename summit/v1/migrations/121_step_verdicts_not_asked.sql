-- ============================================================================
-- 121 — step_verdicts can say "not asked" (Scott's #389 pick 5)
-- ============================================================================
--
-- IN ONE LINE: a principle whose seed problem was never put to the learner keeps
-- its link rows, marked verdict 'not_asked' with no probability.
--
-- WHY: the professor's page must show the coverage gap ("u11 not asked for this
-- student") and the student's page must say "not covered this time" — never
-- "absent". Migration 116 allowed only produced / uncertain / absent and required a
-- probability, so a never-asked link had no honest way to be stored.
--
-- WHAT CHANGES: p becomes nullable; verdict also allows 'not_asked'; a new check
-- keeps the two in step (p is null exactly when the verdict is 'not_asked').
-- Existing rows: none on staging or prod (checked 2026-11-24), and every
-- existing-shaped row still passes.
--
-- WHO WRITES IT: lib/probe/jev-scorer.js stepVerdictRows. Nothing writes the table
-- until the Jev scorer cuts over (#378 deploy gate); the replay writes nothing.
--
-- STATUS: NOT APPLIED. Apply to staging AND production (SQL editor). Safe to apply
-- any time: it only loosens one NOT NULL and widens one CHECK.
-- ============================================================================

ALTER TABLE step_verdicts ALTER COLUMN p DROP NOT NULL;

ALTER TABLE step_verdicts DROP CONSTRAINT IF EXISTS step_verdicts_verdict_check;
ALTER TABLE step_verdicts ADD CONSTRAINT step_verdicts_verdict_check
  CHECK (verdict IN ('produced', 'uncertain', 'absent', 'not_asked'));

ALTER TABLE step_verdicts DROP CONSTRAINT IF EXISTS step_verdicts_p_matches_verdict;
ALTER TABLE step_verdicts ADD CONSTRAINT step_verdicts_p_matches_verdict
  CHECK ((verdict = 'not_asked') = (p IS NULL));
