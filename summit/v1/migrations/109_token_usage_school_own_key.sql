-- ============================================================================
-- 109 — flag usage that ran on a SCHOOL's own AI key
-- ============================================================================
--
-- IN ONE LINE: token_usage gets a school_own_key flag, so billing can leave out
-- usage that landed on a school's own AI account (ruling #117).
--
-- STATUS: WRITTEN, NOT APPLIED (refactor step 3, 2026-10-06). Apply to BOTH
-- staging and production BEFORE any school is configured in SCHOOL_AI_SETTINGS.
-- Until then nothing sends the column: the app only includes school_own_key in
-- an insert when it is TRUE, which cannot happen while the switch is off.
--
-- WHY
--
-- Ruling #117: a school may run Summit on its own AI vendor with its own key, and
-- then pays the subscription only — no usage billing. The spend on those calls is
-- the school's, not Summit's. It is still recorded (cost analysis and debugging
-- need it), but it has to be distinguishable.
--
-- WHAT THIS DOES NOT DO
--
-- It does not change subscription_period_spend (the learner spend cap, migration
-- 099/108) or any billing. Whether school-key rows should stop counting toward a
-- learner's spend cap is an open billing decision for Taylor, deliberately not
-- made here. Existing rows default to false — correct, every call so far ran on
-- Summit's own account.
--
-- AUDIT: the app writes this column ONLY when true (db.js _writeTokenUsage). If
-- a school is configured before this runs, every school-key usage insert fails
-- with "column does not exist" — logged, never thrown — and that usage goes
-- unrecorded.
-- ============================================================================

ALTER TABLE public.token_usage
  ADD COLUMN IF NOT EXISTS school_own_key boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.token_usage.school_own_key IS
  'TRUE when this call ran on a school''s own AI key (ruling #117): not Summit-paid, excluded from usage billing.';
