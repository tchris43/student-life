-- =====================================================================
-- Migration 006 — Code redemption (Phase 2C bypass codes + credit codes)
-- Date: 2026-05-21
-- =====================================================================
-- Purpose:
--   Adds atomic_redeem_code() — the SECURITY DEFINER function backing
--   POST /api/redeem-code. Reads from bypass_codes (created in migration
--   001), applies the grant atomically, marks redeemed_by + redeemed_at.
--
-- bypass_codes.grants format:
--   'bypass'      — flip profiles.is_bypass = true
--   'credits:N'   — add N credits to profiles.credit_balance (sanity-checked
--                   1 <= N <= 1000 to defend against typos)
--   (constraint enforced at table level in migration 001:
--    CHECK (grants = 'bypass' OR grants LIKE 'credits:%'))
--
-- Race safety:
--   The UPDATE ... WHERE redeemed_by IS NULL is a row-locked atomic step.
--   Two simultaneous redemptions on the same code → only one row update
--   succeeds → only one user gets the grant. The other gets 0 rows
--   affected → RETURNING returns null → 'code_invalid_or_redeemed'.
--   Postgres MVCC handles the linearization.
--
-- Security:
--   - SECURITY DEFINER + explicit search_path (same pattern as migrations
--     002 + 003 + 004)
--   - REVOKE EXECUTE from PUBLIC / anon / authenticated. Only service-role
--     key can call this — server-side endpoint with auth check.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.atomic_redeem_code(
  p_user_id uuid,
  p_code    text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grant   text;
  v_credits int;
BEGIN
  IF p_user_id IS NULL OR p_code IS NULL OR p_code = '' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'missing_args');
  END IF;

  -- Atomically claim the code via row-locked UPDATE. WHERE redeemed_by IS
  -- NULL ensures only the FIRST redemption succeeds; subsequent attempts
  -- (or races) get 0 rows affected.
  UPDATE public.bypass_codes
  SET redeemed_by = p_user_id,
      redeemed_at = now()
  WHERE code = p_code
    AND redeemed_by IS NULL
  RETURNING grants INTO v_grant;

  IF v_grant IS NULL THEN
    -- Code doesn't exist OR was already redeemed. Same response either way
    -- — don't leak existence info (defense against code-stuffing attacks).
    RETURN jsonb_build_object('success', false, 'reason', 'code_invalid_or_redeemed');
  END IF;

  -- Apply the grant based on the grants field.
  IF v_grant = 'bypass' THEN
    UPDATE public.profiles
    SET is_bypass  = true,
        updated_at = now()
    WHERE user_id = p_user_id;

    RETURN jsonb_build_object(
      'success',    true,
      'grant_type', 'bypass'
    );

  ELSIF v_grant LIKE 'credits:%' THEN
    -- Parse the integer after the colon. Substring with regex extracts digits.
    BEGIN
      v_credits := substring(v_grant from 'credits:(\d+)$')::int;
    EXCEPTION WHEN OTHERS THEN
      v_credits := NULL;
    END;

    IF v_credits IS NULL OR v_credits < 1 OR v_credits > 1000 THEN
      -- Malformed grants value (shouldn't happen given table CHECK constraint
      -- + admin-controlled inserts, but sanity-check anyway).
      RETURN jsonb_build_object('success', false, 'reason', 'invalid_credits_value');
    END IF;

    UPDATE public.profiles
    SET credit_balance = credit_balance + v_credits,
        updated_at     = now()
    WHERE user_id = p_user_id;

    RETURN jsonb_build_object(
      'success',       true,
      'grant_type',    'credits',
      'credits_added', v_credits
    );

  ELSE
    -- Unrecognized grants value — should never happen given table CHECK.
    RETURN jsonb_build_object('success', false, 'reason', 'unknown_grant_type');
  END IF;

EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'reason', SQLERRM);
END;
$$;


-- Lock down EXECUTE — service-role only (matches migrations 002 + 003 + 004 pattern)
REVOKE EXECUTE ON FUNCTION public.atomic_redeem_code(uuid, text)  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.atomic_redeem_code(uuid, text)  FROM anon, authenticated;


-- =====================================================
-- POST-MIGRATION VERIFICATION
-- =====================================================
-- SELECT proname, prosecdef FROM pg_proc
-- WHERE proname = 'atomic_redeem_code' AND pronamespace = 'public'::regnamespace;
-- Expected: 1 row, prosecdef = true.

-- =====================================================
-- ADMIN: example INSERT for generating codes
-- =====================================================
-- Run these in Dashboard SQL Editor to generate codes for Demo 1 outreach.
-- Adjust code strings + notes as needed.
--
-- INSERT INTO public.bypass_codes (code, grants, notes) VALUES
--   ('REYNOLDS-DEMO',   'bypass',     'Reynolds personal bypass'),
--   ('BYU-PROF-001',    'bypass',     'Forwarded prof slot #1'),
--   ('SUMMIT-EARLY-5',  'credits:5',  'Pilot user — 5 credits'),
--   ('SUMMIT-RESEARCH', 'credits:25', 'Research participant — 25 credits');
