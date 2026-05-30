-- =====================================================================
-- Migration 017 — Reusable-per-user redemption codes (validation-phase)
-- Date: 2026-05-29
-- =====================================================================
-- Purpose:
--   Adds bypass_codes.reusable_per_user. When true, the same user can
--   redeem the same code repeatedly:
--     - grants='credits:N' → +N credits each time (stacks)
--     - grants='bypass'    → no-op after first (is_bypass already true)
--
--   Default false → existing single-per-user behavior preserved on all
--   existing codes.
--
-- Scope:
--   Validation-phase throwaway. These codes are deleted at end of
--   validation per Taylor 2026-05-29. No abuse cap, no per-user
--   cooldown. atomic_redeem_code's per-user audit row (code_redemptions)
--   is skipped entirely for reusable codes — losing per-redemption
--   audit history is acceptable for throwaway codes.
--
-- Interactions:
--   - max_redemptions still counts every redemption including same-user
--     repeats. For truly unlimited codes, set BOTH reusable_per_user=true
--     AND max_redemptions=NULL.
--   - code_redemptions retains its UNIQUE(code, user_id) for non-reusable
--     codes — that path is unchanged.
-- =====================================================================


-- =====================================================
-- 1. Add column to bypass_codes
-- =====================================================
ALTER TABLE public.bypass_codes
  ADD COLUMN IF NOT EXISTS reusable_per_user boolean NOT NULL DEFAULT false;


-- =====================================================
-- 2. REPLACE atomic_redeem_code with reusable-aware version
-- =====================================================
-- Only delta vs migration 008: read v_reusable, then conditionally skip
-- the per-user audit INSERT when v_reusable=true.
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
  v_grant            text;
  v_max_redemptions  int;
  v_redemption_count int;
  v_reusable         boolean;
  v_credits          int;
  v_grant_type       text;
  v_credits_added    int;
BEGIN
  IF p_user_id IS NULL OR p_code IS NULL OR p_code = '' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'missing_args');
  END IF;

  -- Step 1: row-lock the code + read its current state
  SELECT grants, max_redemptions, redemption_count, reusable_per_user
    INTO v_grant, v_max_redemptions, v_redemption_count, v_reusable
  FROM public.bypass_codes
  WHERE code = p_code
  FOR UPDATE;

  IF v_grant IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'code_invalid_or_redeemed');
  END IF;

  -- Step 2: check max_redemptions cap (applies to reusable codes too —
  -- max_redemptions counts every redemption including same-user repeats)
  IF v_max_redemptions IS NOT NULL AND v_redemption_count >= v_max_redemptions THEN
    RETURN jsonb_build_object('success', false, 'reason', 'code_invalid_or_redeemed');
  END IF;

  -- Step 3: pre-compute grant details
  IF v_grant = 'bypass' THEN
    v_grant_type := 'bypass';
    v_credits_added := NULL;
  ELSIF v_grant LIKE 'credits:%' THEN
    BEGIN v_credits := substring(v_grant from 'credits:([0-9]+)$')::int;
    EXCEPTION WHEN OTHERS THEN v_credits := NULL; END;
    IF v_credits IS NULL OR v_credits < 1 OR v_credits > 1000 THEN
      RETURN jsonb_build_object('success', false, 'reason', 'invalid_credits_value');
    END IF;
    v_grant_type := 'credits';
    v_credits_added := v_credits;
  ELSE
    RETURN jsonb_build_object('success', false, 'reason', 'unknown_grant_type');
  END IF;

  -- Step 4: per-user audit insert — SKIPPED for reusable codes.
  -- For non-reusable codes (default), UNIQUE(code, user_id) blocks
  -- same-user double-redemption → 'already_redeemed_by_user'.
  -- For reusable codes, we skip the audit row entirely; redemption history
  -- for these codes lives only in the redemption_count tally.
  IF NOT v_reusable THEN
    BEGIN
      INSERT INTO public.code_redemptions(code, user_id, grant_type, credits_added)
      VALUES (p_code, p_user_id, v_grant_type, v_credits_added);
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('success', false, 'reason', 'already_redeemed_by_user');
    END;
  END IF;

  -- Step 5: increment redemption_count + maintain single-use legacy stamps
  UPDATE public.bypass_codes
  SET redemption_count = redemption_count + 1,
      redeemed_by = CASE WHEN max_redemptions = 1 THEN p_user_id ELSE redeemed_by END,
      redeemed_at = CASE WHEN max_redemptions = 1 THEN now()       ELSE redeemed_at END
  WHERE code = p_code;

  -- Step 6: apply the grant
  IF v_grant_type = 'bypass' THEN
    UPDATE public.profiles SET is_bypass = true, updated_at = now() WHERE user_id = p_user_id;
    RETURN jsonb_build_object('success', true, 'grant_type', 'bypass');
  ELSE
    UPDATE public.profiles
    SET credit_balance = credit_balance + v_credits_added,
        updated_at     = now()
    WHERE user_id = p_user_id;
    RETURN jsonb_build_object('success', true, 'grant_type', 'credits', 'credits_added', v_credits_added);
  END IF;

EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'reason', SQLERRM);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.atomic_redeem_code(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.atomic_redeem_code(uuid, text) FROM anon, authenticated;


-- =====================================================
-- 3. POST-MIGRATION VERIFICATION
-- =====================================================
-- SELECT column_name FROM information_schema.columns
-- WHERE table_schema='public' AND table_name='bypass_codes'
-- AND column_name='reusable_per_user';
-- Expected: 1 row.

-- SELECT proname FROM pg_proc
-- WHERE proname='atomic_redeem_code' AND pronamespace='public'::regnamespace;
-- Expected: 1 row.


-- =====================================================
-- 4. ADMIN: create reusable codes
-- =====================================================
-- Truly unlimited (no global cap, same user can redeem forever):
-- INSERT INTO public.bypass_codes (code, grants, reusable_per_user, max_redemptions, notes) VALUES
--   ('TRY-SUMMIT', 'credits:5', true, NULL, 'Throwaway — Taylor testing'),
--   ('SCOTT-TEST-REUSE',  'credits:5', true, NULL, 'Throwaway — Scott testing');
--
-- Flip an existing code to reusable:
-- UPDATE public.bypass_codes SET reusable_per_user=true WHERE code='SOME-EXISTING-CODE';
