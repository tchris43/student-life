-- ============================================================================
-- 123 — step_verdicts can flag "partial evidence" (Scott's #394 change 2)
-- ============================================================================
--
-- IN ONE LINE: one new yes/no column, partial_evidence, default false.
--
-- WHY: when the Prober asked a different question than the seed, the principle is scored
-- on the links the learner DID produce, with nothing counted missing. The professor page
-- needs to know a row came from such a principle. Replaces the on-hold migration 121
-- ("not_asked" rows with no p) — those rows are no longer written, so 121 is dropped.
--
-- SAFETY: additive and defaulted, so every existing row and every running query is
-- untouched. No constraint is loosened. Nothing writes the table until the Jev scorer
-- cuts over. The column must exist before any code that writes it is deployed.
--
-- STATUS: NOT APPLIED. Staging first (standing OK); production needs Taylor's OK.
-- ============================================================================

ALTER TABLE step_verdicts ADD COLUMN IF NOT EXISTS partial_evidence boolean NOT NULL DEFAULT false;
