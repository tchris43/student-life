-- =====================================================================
-- Migration 020 — bypass_codes metadata column
-- Date: 2026-06-03
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Adds metadata jsonb column to public.bypass_codes for cohort tagging
--   (and any future per-code attributes). Used by the Probe experiment
--   cohort routing per probe_taste_first_design.md: PROBE-EXP1-2026
--   stores {"cohort":"probe_1"} in metadata; server.js /api/redeem-code
--   reads it after successful redemption and copies the cohort value to
--   profiles.experiment_cohort (added in migration 019).
--
-- Why now (Taylor 2026-06-03):
--   Batch 2 of the Probe + taste-first build (probe_experiments_plan.md
--   step 3 expanded scope). The cohort-routing path needs a per-code
--   metadata field. Standalone migration (NOT folded into 019) because
--   019 was already applied to Supabase before this gap was caught.
--
-- Backfill strategy:
--   None. metadata defaults NULL — existing codes (BYU-PROFS-2026,
--   BETA-TESTERS-2026, REYNOLDS-DEMO from gameplan 2026-05-21) correctly
--   have no metadata. New cohort codes will be inserted with their
--   metadata explicitly set.
--
-- Backwards compat:
--   Additive nullable column. Existing INSERT/SELECT/UPDATE statements
--   on bypass_codes continue to work unchanged — none reference the new
--   column. The atomic_redeem_code RPC (migration 017) is also unchanged
--   — cohort handling lives entirely in the JS post-success hook in
--   server.js, NOT in the RPC.
--
-- GRANTs:
--   No change needed — column inherits the table's existing grants.
-- =====================================================================

ALTER TABLE public.bypass_codes
  ADD COLUMN IF NOT EXISTS metadata jsonb;


-- =====================================================
-- POST-MIGRATION VERIFICATION (run separately in SQL editor)
-- =====================================================
-- Each query on a single line so leading `-- ` can be stripped without
-- breaking continuation (formatting fix per migration 019 cleanup).
--
-- 1. Confirm column exists (expect 1 row):
-- SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bypass_codes' AND column_name = 'metadata';
