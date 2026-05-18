-- =====================================================================
-- Migration 001 — Paywall + bypass system
-- Date: 2026-05-18
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Adds paywall infrastructure (profiles, credits, refunds), bypass system,
--   Stripe webhook idempotency, and the auth trigger that auto-creates a
--   profile row when a new auth.users row lands (magic-link signup).
--
-- Backward compatibility:
--   - ALTERs sessions to add NULLABLE user_id + is_bypass_session.
--   - Existing 77 sessions get NULL user_id — they remain ungated by design
--     (the session-start gate only fires on FIRST TURN of new sessions, which
--     have no session_id in the request body yet).
--   - One-time INSERT backfills profiles for any existing auth.users rows.
--
-- Schema choice note:
--   session_id stays TEXT (not uuid). All FKs to sessions use
--   text REFERENCES public.sessions(session_id). Migrating to uuid was
--   considered and deferred — see conversation 2026-05-18 with Taylor.
--
-- RLS note:
--   RLS is enabled on all new tables with no policies. Service-role key
--   (server-only) bypasses RLS, so server code works. GRANTs to
--   anon/authenticated are belt-and-suspenders only (defense if service-role
--   ever leaks). Per project_supabase_data_api_grant_change memory.
-- =====================================================================


-- =====================================================
-- 1. sessions — add user_id and is_bypass_session
-- =====================================================
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS is_bypass_session boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_sessions_user_id
  ON public.sessions(user_id) WHERE user_id IS NOT NULL;


-- =====================================================
-- 2. profiles — per-user state (credits + bypass)
-- =====================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  user_id              uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  credit_balance       int     NOT NULL DEFAULT 1,    -- 1 = free credit on signup
  total_paid_sessions  int     NOT NULL DEFAULT 0,
  is_bypass            boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO anon, authenticated;


-- =====================================================
-- 3. credit_refunds_owed — audit log for refunds
-- =====================================================
CREATE TABLE IF NOT EXISTS public.credit_refunds_owed (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES auth.users(id),
  session_id      text NOT NULL REFERENCES public.sessions(session_id),
  reason          text NOT NULL,
  refund_credits  numeric NOT NULL,
  status          text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'processed', 'declined')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  processed_at    timestamptz,
  notes           text
);
CREATE INDEX IF NOT EXISTS idx_refunds_pending
  ON public.credit_refunds_owed(created_at) WHERE status = 'pending';
ALTER TABLE public.credit_refunds_owed ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.credit_refunds_owed TO anon, authenticated;


-- =====================================================
-- 4. processed_stripe_events — webhook idempotency
-- =====================================================
CREATE TABLE IF NOT EXISTS public.processed_stripe_events (
  event_id     text PRIMARY KEY,
  received_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.processed_stripe_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.processed_stripe_events TO anon, authenticated;


-- =====================================================
-- 5. bypass_codes — single-use redemption codes
-- =====================================================
-- grants column is forward-compatible: 'bypass' (current) or 'credits:N' (future)
CREATE TABLE IF NOT EXISTS public.bypass_codes (
  code         text PRIMARY KEY,
  created_at   timestamptz NOT NULL DEFAULT now(),
  redeemed_by  uuid REFERENCES auth.users(id),
  redeemed_at  timestamptz,
  notes        text,
  grants       text NOT NULL DEFAULT 'bypass'
               CHECK (grants = 'bypass' OR grants LIKE 'credits:%')
);
CREATE INDEX IF NOT EXISTS idx_bypass_codes_unredeemed
  ON public.bypass_codes(code) WHERE redeemed_by IS NULL;
ALTER TABLE public.bypass_codes ENABLE ROW LEVEL SECURITY;
GRANT SELECT, UPDATE ON public.bypass_codes TO anon, authenticated;


-- =====================================================
-- 6. Auth trigger — auto-create profile on new auth.users
-- =====================================================
-- SECURITY DEFINER + explicit search_path = standard defensive pattern for
-- Supabase auth triggers (prevents search_path attacks).
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, credit_balance, total_paid_sessions, is_bypass)
  VALUES (NEW.id, 1, 0, false)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();


-- =====================================================
-- 7. Backfill — create profiles for any existing auth.users
-- =====================================================
INSERT INTO public.profiles (user_id, credit_balance, total_paid_sessions, is_bypass)
SELECT id, 1, 0, false FROM auth.users
ON CONFLICT (user_id) DO NOTHING;


-- =====================================================
-- 8. SEED — bypass for known testers (Scott + Taylor)
-- =====================================================
-- Lucy + Maddy: emails unknown at migration time. When ready, grant bypass via:
--   UPDATE public.profiles SET is_bypass = true, updated_at = now()
--   WHERE user_id = (SELECT id FROM auth.users WHERE email = '<email>');
-- Or extend the /manage-users skill with a grant-bypass workflow.
--
-- NOTE: if Scott or Taylor have not yet signed up via magic-link, this UPDATE
-- silently affects 0 rows (no error). Verify with the post-migration check
-- queries in section 9 below — re-run this UPDATE after they sign up.

UPDATE public.profiles
SET is_bypass = true, updated_at = now()
WHERE user_id IN (
  SELECT id FROM auth.users WHERE email IN (
    'tchris43@byu.edu',          -- Taylor (current sandbox account, in auth.users 2026-05-15)
    'taychris2014@gmail.com',    -- Taylor (intended Summit account, no auth.users row yet — will no-op on first apply)
    'scottrharker@gmail.com'     -- Scott (no auth.users row yet — will no-op on first apply)
  )
);


-- =====================================================
-- 9. POST-MIGRATION VERIFICATION (run these manually after apply)
-- =====================================================
-- Uncomment + run individually to verify the migration applied cleanly.

-- 9a. All 4 new tables exist:
-- SELECT table_name FROM information_schema.tables
-- WHERE table_schema = 'public'
--   AND table_name IN ('profiles', 'credit_refunds_owed', 'processed_stripe_events', 'bypass_codes')
-- ORDER BY table_name;
-- Expected: 4 rows.

-- 9b. user_id and is_bypass_session columns added to sessions:
-- SELECT column_name, data_type, is_nullable, column_default
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'sessions'
--   AND column_name IN ('user_id', 'is_bypass_session');
-- Expected: 2 rows.

-- 9c. Auth trigger exists:
-- SELECT trigger_name, event_manipulation, event_object_table
-- FROM information_schema.triggers
-- WHERE trigger_name = 'on_auth_user_created';
-- Expected: 1 row (INSERT, auth.users).

-- 9d. Backfill ran — profile count should equal auth.users count:
-- SELECT
--   (SELECT count(*) FROM auth.users) AS auth_users,
--   (SELECT count(*) FROM public.profiles) AS profiles;
-- Expected: both numbers equal.

-- 9e. Bypass seed applied (only for users that already signed up via magic-link):
-- SELECT u.email, p.is_bypass, p.credit_balance
-- FROM public.profiles p
-- JOIN auth.users u ON u.id = p.user_id
-- WHERE u.email IN ('taychris2014@gmail.com', 'scottrharker@gmail.com');
-- Expected: rows show is_bypass = true. If 0 rows, those users haven't signed
-- up yet — re-run section 8 after they magic-link in.
