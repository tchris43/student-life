-- =====================================================================
-- Migration 005 — Interest signups (Phase 2C beta posture)
-- Date: 2026-05-21
-- =====================================================================
-- Purpose:
--   Captures email addresses of users who saw the paywall but couldn't pay
--   (because we're in test mode pending LLC formation). Replaces the Stripe
--   checkout button as the DEFAULT paywall experience during the validation
--   window.
--
--   Stripe checkout remains accessible at /onboarding/paywall.html?stripe=1
--   for Taylor's testing + as the flip path when going live.
--
-- Schema:
--   - email (text) — could be different from auth.users.email; user might
--     submit a personal email even if they signed up with university email.
--   - user_id (uuid, nullable) — set if the submitter is signed in (FK to
--     auth.users). NULL if anonymous submission (paywall hit pre-signin).
--   - source (text) — provenance tag (e.g. 'paywall_v1', 'demo1_reynolds')
--     for segmenting follow-up outreach. Free-form text.
--   - notes (text, nullable) — optional context (e.g. referrer name).
--   - notified_at (timestamptz, nullable) — set when Taylor emails this
--     person about live-billing launch. Used for "who haven't I emailed yet?"
--     queries.
--
-- Security:
--   - Server inserts only — no anon/authenticated INSERT.
--   - RLS enabled with no policies (defense in depth).
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.interest_signups (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  user_id       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  source        text NOT NULL DEFAULT 'paywall_v1',
  notes         text,
  notified_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interest_signups_email ON public.interest_signups(email);
CREATE INDEX IF NOT EXISTS idx_interest_signups_user_id ON public.interest_signups(user_id);
CREATE INDEX IF NOT EXISTS idx_interest_signups_created_at ON public.interest_signups(created_at DESC);

-- RLS on, no policies — service_role bypasses, everyone else denied.
ALTER TABLE public.interest_signups ENABLE ROW LEVEL SECURITY;

-- Per project_supabase_data_api_grant_change memory: new tables need explicit
-- GRANTs for the service_role. authenticated/anon do NOT need SELECT
-- (server-only audit / outreach table).
GRANT SELECT, INSERT ON public.interest_signups TO service_role;

-- =====================================================
-- Post-migration verification
-- =====================================================
-- SELECT table_name FROM information_schema.tables
-- WHERE table_schema = 'public' AND table_name = 'interest_signups';
-- Expected: 1 row.
