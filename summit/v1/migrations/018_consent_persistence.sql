-- =====================================================================
-- Migration 018 — Server-side consent persistence on profiles
-- Date: 2026-05-30
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Moves consent state from localStorage (per-browser, lost on site-data
--   clear) to per-user-account persistence on public.profiles. Three new
--   nullable columns:
--
--   - consent_seen_at  : timestamptz when the user FIRST submitted consent
--                        on /intro.html. NULL = "consent UI never shown for
--                        this account" — the gate signal that drives the
--                        post-sign-in redirect to /intro.html.
--   - consent_research : bool — research-transcript consent (yes/no).
--   - consent_memory   : bool — cross-session memory consent (yes/no).
--
-- Why now (Taylor 2026-05-29):
--   localStorage-based consent caused returning users to see the consent UI
--   + welcome tour again every time they cleared site data or signed in on
--   a new browser. The architectural fix is per-account persistence.
--
-- Backfill strategy:
--   Bulk-backfill consent_seen_at = created_at for ALL existing profiles
--   (see step 2 below). Rationale: any user with a profile row already made
--   it past the old localStorage consent gate, so it is honest to mark them
--   as "consent UI has been shown" — they don't deserve a fresh bounce to
--   /intro.html just because the persistence layer changed.
--
--   consent_research / consent_memory are LEFT NULL for backfilled users.
--   Their actual choices still live in localStorage and continue to drive
--   the per-message research flag (index.html reads `summit_consent`); the
--   server side stays "unknown" until they next visit /intro.html or
--   /settings.html and submit. Acceptable: nothing today reads
--   consent_research/consent_memory server-side anyway.
--
-- Backwards compat:
--   - intro.html keeps writing localStorage (for settings.html which still
--     reads it). The TRUSTED source becomes the server.
--   - index.html's first-visit localStorage check is dropped — server-side
--     consent_seen_at is the new gate.
--
-- GRANTs:
--   No GRANT changes needed — public.profiles already grants SELECT/INSERT/
--   UPDATE to service_role (migration 001). Adding columns doesn't change
--   the existing grant.
-- =====================================================================

-- =====================================================
-- 1. Add columns
-- =====================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS consent_seen_at  timestamptz;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS consent_research boolean;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS consent_memory   boolean;


-- =====================================================
-- 2. Bulk-backfill existing profiles
-- =====================================================
-- Marks every pre-existing user as "consent UI already shown" so the new
-- post-sign-in /intro.html gate doesn't bounce them on first post-migration
-- visit. Idempotent: only touches rows where consent_seen_at IS NULL.
UPDATE public.profiles
SET    consent_seen_at = created_at
WHERE  consent_seen_at IS NULL;


-- =====================================================
-- POST-MIGRATION VERIFICATION
-- =====================================================
-- SELECT column_name
-- FROM information_schema.columns
-- WHERE table_schema = 'public'
--   AND table_name   = 'profiles'
--   AND column_name IN ('consent_seen_at', 'consent_research', 'consent_memory');
-- Expected: 3 rows.
