-- =====================================================================
-- Migration 008 — Multi-use codes + per-redemption audit trail
-- Date: 2026-05-21
-- =====================================================================
-- Purpose:
--   The original bypass_codes schema (migration 001) was single-use:
--   redeemed_by + redeemed_at on the row itself. That's wrong for codes
--   meant to be shared with many users (e.g. "BYU-PROFS-2026" handed out
--   by Reynolds to forwarded profs).
--
--   This migration adds:
--     - max_redemptions: NULL = unlimited, 1 = single-use (current default),
--       N = cap at N total redemptions
--     - redemption_count: running tally (kept in sync by atomic_redeem_code)
--     - code_redemptions table: per-user audit trail with UNIQUE(code, user_id)
--       so the same user can't double-redeem the same code
--
--   atomic_redeem_code (from migration 006) is REPLACED with a multi-use
--   aware version. Single-use behavior is preserved when max_redemptions=1.
--
-- Backward compat:
--   Existing bypass_codes rows (if any — none yet, since seed codes haven't
--   been inserted) default max_redemptions=1 → behave exactly like the
--   single-use codes from migration 001. New code generation can set
--   max_redemptions=NULL for multi-use codes.
-- =====================================================================

-- =====================================================
-- 1. Add columns to bypass_codes
-- =====================================================
ALTER TABLE public.bypass_codes
  ADD COLUMN IF NOT EXISTS max_redemptions int,
  ADD COLUMN IF NOT EXISTS redemption_count int NOT NULL DEFAULT 0;

-- Default existing rows to single-use (preserves behavior). Skip if column
-- already populated from a prior run.
UPDATE public.bypass_codes
SET max_redemptions = 1
WHERE max_redemptions IS NULL AND redeemed_by IS NOT NULL;
-- ^ Rows that already have redeemed_by set are clearly single-use (they were
--   designed before this migration). Leave new rows' max_redemptions NULL by
--   default — generators choose explicitly.

ALTER TABLE public.bypass_codes
  ADD CONSTRAINT bypass_codes_max_redemptions_check
    CHECK (max_redemptions IS NULL OR max_redemptions >= 1);

ALTER TABLE public.bypass_codes
  ADD CONSTRAINT bypass_codes_redemption_count_check
    CHECK (redemption_count >= 0
       AND (max_redemptions IS NULL OR redemption_count <= max_redemptions));


-- =====================================================
-- 2. Create code_redemptions audit table
-- =====================================================
CREATE TABLE IF NOT EXISTS public.code_redemptions (
  code         text NOT NULL REFERENCES public.bypass_codes(code) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  redeemed_at  timestamptz NOT NULL DEFAULT now(),
  grant_type   text NOT NULL CHECK (grant_type IN ('bypass', 'credits')),
  credits_added int,
  PRIMARY KEY (code, user_id)
);

CREATE INDEX IF NOT EXISTS idx_code_redemptions_user
  ON public.code_redemptions(user_id);
CREATE INDEX IF NOT EXISTS idx_code_redemptions_redeemed_at
  ON public.code_redemptions(redeemed_at DESC);

GRANT SELECT, INSERT ON public.code_redemptions TO service_role;


-- =====================================================
-- 3. REPLACE atomic_redeem_code with multi-use aware version
-- =====================================================
-- Flow:
--   1. INSERT into code_redemptions (UNIQUE(code, user_id) catches double-redemption)
--   2. SELECT FOR UPDATE on the code (row lock) + verify max_redemptions
--   3. INCREMENT redemption_count
--   4. Apply the grant (flip is_bypass OR add credits)
--   5. For single-use codes (max_redemptions=1), also set redeemed_by/redeemed_at
--      on the bypass_codes row — preserves the original migration 001 semantics
--      so admin queries against those columns still work.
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
  v_credits          int;
  v_grant_type       text;
  v_credits_added    int;
BEGIN
  IF p_user_id IS NULL OR p_code IS NULL OR p_code = '' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'missing_args');
  END IF;

  -- Step 1: row-lock the code + read its current state
  SELECT grants, max_redemptions, redemption_count
    INTO v_grant, v_max_redemptions, v_redemption_count
  FROM public.bypass_codes
  WHERE code = p_code
  FOR UPDATE;

  IF v_grant IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'code_invalid_or_redeemed');
  END IF;

  -- Step 2: check max_redemptions cap
  IF v_max_redemptions IS NOT NULL AND v_redemption_count >= v_max_redemptions THEN
    RETURN jsonb_build_object('success', false, 'reason', 'code_invalid_or_redeemed');
  END IF;

  -- Step 3: pre-compute grant details so we can record them in code_redemptions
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

  -- Step 4: try to insert per-user redemption record
  -- UNIQUE(code, user_id) catches double-redemption by same user → returns
  -- 'already_redeemed_by_user' (distinct from 'code_invalid_or_redeemed')
  BEGIN
    INSERT INTO public.code_redemptions(code, user_id, grant_type, credits_added)
    VALUES (p_code, p_user_id, v_grant_type, v_credits_added);
  EXCEPTION WHEN unique_violation THEN
    -- Same user already redeemed this code — return without re-applying grant
    RETURN jsonb_build_object('success', false, 'reason', 'already_redeemed_by_user');
  END;

  -- Step 5: increment redemption_count on the code itself
  UPDATE public.bypass_codes
  SET redemption_count = redemption_count + 1,
      -- Single-use codes also stamp redeemed_by/redeemed_at for backward compat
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

-- Re-apply REVOKE (CREATE OR REPLACE preserves grants but defensive)
REVOKE EXECUTE ON FUNCTION public.atomic_redeem_code(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.atomic_redeem_code(uuid, text) FROM anon, authenticated;


-- =====================================================
-- 4. POST-MIGRATION VERIFICATION
-- =====================================================
-- SELECT column_name FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'bypass_codes'
-- AND column_name IN ('max_redemptions', 'redemption_count');
-- Expected: 2 rows.

-- SELECT proname FROM pg_proc
-- WHERE proname = 'atomic_redeem_code' AND pronamespace = 'public'::regnamespace;
-- Expected: 1 row.

-- SELECT table_name FROM information_schema.tables
-- WHERE table_schema = 'public' AND table_name = 'code_redemptions';
-- Expected: 1 row.


-- =====================================================
-- 5. ADMIN: example INSERT for generating codes (after migration applies)
-- =====================================================
-- Run these in Dashboard SQL Editor to generate codes for Demo 1 outreach.
--
-- Multi-use codes (max_redemptions=NULL means unlimited):
-- INSERT INTO public.bypass_codes (code, grants, max_redemptions, notes) VALUES
--   ('BYU-PROFS-2026',     'bypass', NULL, 'Shared with all BYU profs Reynolds forwards'),
--   ('BETA-TESTERS-2026',  'bypass', NULL, 'Shared with hand-picked beta testers'),
--   ('SUMMIT-EARLY-5',     'credits:5', NULL, '5 credits — pilot users');
--
-- Single-use personal codes (max_redemptions=1 is the default if omitted):
-- INSERT INTO public.bypass_codes (code, grants, max_redemptions, notes) VALUES
--   ('REYNOLDS-DEMO', 'bypass', 1, 'Reynolds personal bypass');
--
-- Capped multi-use (e.g. limit to 50 redemptions):
-- INSERT INTO public.bypass_codes (code, grants, max_redemptions, notes) VALUES
--   ('PILOT-COHORT-1', 'bypass', 50, 'First pilot cohort, capped at 50');
