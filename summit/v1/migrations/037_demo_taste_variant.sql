-- =====================================================================
-- Migration 037 — allow taste_variant='demo' (public Demo Mode)
-- Date: 2026-06-23
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Public Demo Mode mints GUEST sessions stamped taste_variant='demo'
--   (see POST /api/demo/start + db.insertDemoSessionStub). The variant is
--   what routes A1/A2/A3 to the demo/agent*_demo_standalone prompts.
--
--   Migration 032 added the sessions.taste_variant CHECK allowing only
--   ('why_summit'); this widens it to include 'demo'. Without it, the
--   guest-stub upsert fails the CHECK constraint and /api/demo/start 500s.
--
--   Idempotent: drop-then-add the named constraint, same pattern as 032/033.
--   No GRANTs needed — altering a constraint on an existing table, not
--   creating a new table (cf. project_supabase_data_api_grant_change).
-- =====================================================================

ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_taste_variant_check;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_taste_variant_check
  CHECK (taste_variant IS NULL OR taste_variant IN ('why_summit', 'demo'));
