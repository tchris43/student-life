-- =====================================================================
-- Migration 041 — Bypass allowlist (pre-grant bypass by email)
-- Date: 2026-06-26
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Lets us grant paywall-bypass to a person BY EMAIL, before OR after they
--   sign up. Previously bypass was only settable by flipping
--   profiles.is_bypass = true, which requires the profile row to already
--   exist (created by the on_auth_user_created trigger at magic-link time).
--   So you couldn't pre-grant someone who hadn't signed up yet.
--
--   This migration:
--     1. Adds public.bypass_allowlist — a list of lowercased emails that
--        should auto-receive bypass.
--     2. Rewrites handle_new_auth_user() to consult that allowlist on signup,
--        so a pre-listed email is born bypassed. (Preserves credit_balance = 0,
--        the live value set by migration 021 — NOT the original 1 from 001.)
--     3. Adds grant_bypass(email) / revoke_bypass(email) — one-call helpers
--        that update the allowlist AND backfill an already-signed-up account.
--
-- Usage (run in Dashboard SQL Editor — see verification block at bottom):
--     SELECT grant_bypass('byuballer8@gmail.com');
--     SELECT revoke_bypass('byuballer8@gmail.com');
--
-- Security (THE load-bearing concern — this is a paywall bypass):
--   - bypass_allowlist has RLS enabled with NO policies and NO grants, so
--     anon/authenticated (the Supabase Data API roles) cannot read or write
--     it. Only the service-role key / table owner can. The allowlist must not
--     be enumerable by clients.
--   - grant_bypass / revoke_bypass are SECURITY DEFINER. Postgres grants
--     EXECUTE on new functions to PUBLIC by default, and PostgREST would then
--     expose them as REST RPCs to anon/authenticated — i.e. anyone could call
--     grant_bypass('their-own@email') and skip the paywall. We REVOKE EXECUTE
--     from PUBLIC + anon + authenticated so they're callable only from the SQL
--     editor / service-role, same lockdown as atomic_redeem_code (migration 006).
--   - SECURITY DEFINER + explicit search_path = public (search_path-attack
--     defense, same pattern as migrations 001/002/003/004/006).
--
-- Email normalization:
--   Emails are stored and compared lowercased + trimmed. auth.users.email is
--   matched case-insensitively (lower(u.email)) so casing never causes a miss.
-- =====================================================================


-- =====================================================
-- 1. bypass_allowlist — emails that should auto-bypass
-- =====================================================
CREATE TABLE IF NOT EXISTS public.bypass_allowlist (
  email       text PRIMARY KEY,        -- stored lowercased + trimmed
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.bypass_allowlist ENABLE ROW LEVEL SECURITY;
-- AUDIT: deliberately NO grants to anon/authenticated. The allowlist is a
-- bypass control surface; clients must not read or modify it. Only the
-- service-role key (server) and table owner (SQL editor) can touch it.


-- =====================================================
-- 2. Auth trigger — consult the allowlist on new signup
-- =====================================================
-- Replaces the migration-021 version. Only change: is_bypass is now derived
-- from the allowlist instead of hardcoded false. credit_balance stays 0.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bypass boolean;
BEGIN
  -- AUDIT: case-insensitive match. NEW.email can in theory be NULL for some
  -- auth providers; lower(NULL) = NULL, EXISTS still returns false → v_bypass
  -- = false, which is the safe default (no accidental bypass).
  v_bypass := EXISTS (
    SELECT 1 FROM public.bypass_allowlist
    WHERE email = lower(NEW.email)
  );

  INSERT INTO public.profiles (user_id, credit_balance, total_paid_sessions, is_bypass)
  VALUES (NEW.id, 0, 0, v_bypass)
  ON CONFLICT (user_id) DO NOTHING;   -- existing profile untouched; backfill (grant_bypass) handles those
  RETURN NEW;
END;
$$;

-- Trigger itself (on_auth_user_created) is unchanged from migration 001 and is
-- NOT re-created here — CREATE OR REPLACE FUNCTION swaps the body in place.


-- =====================================================
-- 3a. grant_bypass(email) — allowlist + backfill existing account
-- =====================================================
CREATE OR REPLACE FUNCTION public.grant_bypass(p_email text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm    text := lower(trim(p_email));
  v_updated int;
BEGIN
  IF v_norm IS NULL OR v_norm = '' THEN
    RETURN 'error: empty email';
  END IF;

  INSERT INTO public.bypass_allowlist (email, notes)
  VALUES (v_norm, 'via grant_bypass')
  ON CONFLICT (email) DO NOTHING;

  -- Backfill: if they've already signed up, flip the existing profile now.
  UPDATE public.profiles p
  SET is_bypass = true, updated_at = now()
  FROM auth.users u
  WHERE u.id = p.user_id
    AND lower(u.email) = v_norm;
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  RETURN CASE WHEN v_updated > 0
    THEN 'granted + applied to existing account: ' || v_norm
    ELSE 'allowlisted; applies on signup: ' || v_norm
  END;
END;
$$;


-- =====================================================
-- 3b. revoke_bypass(email) — remove from allowlist + un-bypass existing account
-- =====================================================
CREATE OR REPLACE FUNCTION public.revoke_bypass(p_email text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm    text := lower(trim(p_email));
  v_updated int;
BEGIN
  IF v_norm IS NULL OR v_norm = '' THEN
    RETURN 'error: empty email';
  END IF;

  DELETE FROM public.bypass_allowlist WHERE email = v_norm;

  -- AUDIT: this flips is_bypass = false for the matching account regardless of
  -- HOW the bypass was granted (allowlist, code redemption, or manual UPDATE).
  -- That's the intended "kill switch" behavior — revoke means revoke. It does
  -- NOT refund or alter credit_balance.
  UPDATE public.profiles p
  SET is_bypass = false, updated_at = now()
  FROM auth.users u
  WHERE u.id = p.user_id
    AND lower(u.email) = v_norm;
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  RETURN CASE WHEN v_updated > 0
    THEN 'revoked + applied to existing account: ' || v_norm
    ELSE 'removed from allowlist (no signed-up account): ' || v_norm
  END;
END;
$$;


-- =====================================================
-- 4. Lock down EXECUTE — owner / service-role only
-- =====================================================
-- AUDIT: without these REVOKEs, PostgREST exposes grant_bypass/revoke_bypass
-- as public RPCs and anyone could self-grant bypass. Same lockdown as
-- atomic_redeem_code (migration 006).
REVOKE EXECUTE ON FUNCTION public.grant_bypass(text)  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.grant_bypass(text)  FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.revoke_bypass(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.revoke_bypass(text) FROM anon, authenticated;


-- =====================================================
-- 5. POST-MIGRATION VERIFICATION (run manually after apply)
-- =====================================================
-- 5a. Table + RLS:
-- SELECT relrowsecurity FROM pg_class WHERE relname = 'bypass_allowlist';
-- Expected: true.

-- 5b. Functions are SECURITY DEFINER:
-- SELECT proname, prosecdef FROM pg_proc
-- WHERE proname IN ('grant_bypass','revoke_bypass','handle_new_auth_user')
--   AND pronamespace = 'public'::regnamespace;
-- Expected: 3 rows, prosecdef = true.

-- 5c. anon/authenticated cannot EXECUTE the grant helpers:
-- SELECT has_function_privilege('anon', 'public.grant_bypass(text)', 'EXECUTE');
-- Expected: false.

-- 5d. Grant the original ask + confirm:
-- SELECT grant_bypass('byuballer8@gmail.com');
-- SELECT u.email, p.is_bypass FROM public.profiles p
-- JOIN auth.users u ON u.id = p.user_id WHERE u.email = 'byuballer8@gmail.com';
-- Expected: is_bypass = true.
