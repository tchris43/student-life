-- =====================================================================
-- Migration 007 — Interest decline tracking + atomic record-and-grant
-- Date: 2026-05-21
-- =====================================================================
-- Purpose:
--   Extends the interest-capture flow (migration 005 + Option B) to support
--   Option D's "soft gate with grant" UX:
--     - Email submit → record signup + grant 25 credits → user keeps using Summit
--     - No thanks   → record decline → user cannot continue
--
--   The 25-credit grant is the key — it lets email-submitters effectively
--   continue using Summit for ~25 more sessions, which is more than enough
--   for the validation phase. We capture interest WITHOUT a hard wall that
--   would bounce Reynolds-forwarded profs.
--
-- Schema changes:
--   1. interest_signups.declined boolean NOT NULL DEFAULT false
--   2. interest_signups.credits_granted int (nullable — NULL on decline,
--      typically 25 on email submit)
--   3. ALTER email NOT NULL → NULLABLE (declines have no email)
--
-- New function:
--   atomic_record_interest(p_email, p_user_id, p_source, p_notes, p_declined,
--                          p_credits_to_grant) → jsonb
--   Single transaction: INSERT signup row + (if !declined AND user_id present)
--   UPDATE profiles SET credit_balance += credits.
-- =====================================================================

-- =====================================================
-- 1. Add columns + relax email NOT NULL
-- =====================================================
ALTER TABLE public.interest_signups
  ADD COLUMN IF NOT EXISTS declined boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS credits_granted int;

-- Existing rows are interest signups (not declines) — backfill is correct
-- because declined defaults to false. credits_granted is NULL for historical
-- rows since they predate the grant; that's fine — the column is informational.

-- Allow email to be NULL on decline rows.
ALTER TABLE public.interest_signups
  ALTER COLUMN email DROP NOT NULL;

-- Add a CHECK: if !declined, email must be present (interest = email required)
-- AND if declined, email must be NULL (declines have no email to record)
-- This prevents bad shapes like "declined=true with email" or "declined=false
-- with NULL email."
ALTER TABLE public.interest_signups
  ADD CONSTRAINT interest_signups_email_decline_shape CHECK (
    (declined = true  AND email IS NULL) OR
    (declined = false AND email IS NOT NULL)
  );

-- Index for the "find recent declines" admin query
CREATE INDEX IF NOT EXISTS idx_interest_signups_declined
  ON public.interest_signups(declined, created_at DESC);


-- =====================================================
-- 2. atomic_record_interest function
-- =====================================================
-- Single transaction: insert the signup row, then (if email submit + user_id
-- present + credits_to_grant > 0) bump profiles.credit_balance. Both writes
-- succeed or roll back together — no orphan signup rows with missing credits.
--
-- The grant only fires for SIGNED-IN, EMAIL-SUBMITTING users. Anonymous email
-- submissions (user_id IS NULL) get a signup row but no grant — they need to
-- sign in first to get credits.
CREATE OR REPLACE FUNCTION public.atomic_record_interest(
  p_email             text,
  p_user_id           uuid,
  p_source            text,
  p_notes             text,
  p_declined          boolean,
  p_credits_to_grant  int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_signup_id     uuid;
  v_credits_added int;
BEGIN
  -- Sanity check inputs
  IF p_declined IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'declined_required');
  END IF;
  IF p_declined = false AND (p_email IS NULL OR p_email = '') THEN
    RETURN jsonb_build_object('success', false, 'reason', 'email_required_for_interest');
  END IF;
  IF p_declined = true AND p_email IS NOT NULL AND p_email != '' THEN
    -- Declines should not carry email. Silently NULL it for the insert
    -- (defensive — keeps the CHECK constraint happy).
    p_email := NULL;
  END IF;
  IF p_credits_to_grant IS NULL OR p_credits_to_grant < 0 OR p_credits_to_grant > 1000 THEN
    p_credits_to_grant := 0;  -- sanity cap; never grant negative or >1000
  END IF;

  -- Determine actual credits to grant: only if email submit + signed in
  v_credits_added := 0;
  IF p_declined = false AND p_user_id IS NOT NULL AND p_credits_to_grant > 0 THEN
    v_credits_added := p_credits_to_grant;
  END IF;

  -- Insert the signup row
  INSERT INTO public.interest_signups
    (email, user_id, source, notes, declined, credits_granted)
  VALUES
    (p_email, p_user_id, COALESCE(p_source, 'paywall_v1'), p_notes,
     p_declined, NULLIF(v_credits_added, 0))
  RETURNING id INTO v_signup_id;

  -- Bump credit_balance if applicable
  IF v_credits_added > 0 THEN
    UPDATE public.profiles
    SET credit_balance = credit_balance + v_credits_added,
        updated_at     = now()
    WHERE user_id = p_user_id;
  END IF;

  RETURN jsonb_build_object(
    'success',        true,
    'signup_id',      v_signup_id,
    'declined',       p_declined,
    'credits_added',  v_credits_added
  );

EXCEPTION
  WHEN check_violation THEN
    RETURN jsonb_build_object('success', false, 'reason', 'invalid_shape');
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'reason', SQLERRM);
END;
$$;


-- =====================================================
-- 3. Lock down EXECUTE — service-role only
-- =====================================================
REVOKE EXECUTE ON FUNCTION public.atomic_record_interest(text, uuid, text, text, boolean, int)
  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.atomic_record_interest(text, uuid, text, text, boolean, int)
  FROM anon, authenticated;


-- =====================================================
-- 4. POST-MIGRATION VERIFICATION
-- =====================================================
-- SELECT column_name, is_nullable FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'interest_signups'
-- ORDER BY ordinal_position;
-- Expected: email is_nullable = YES; declined is_nullable = NO; credits_granted is_nullable = YES.

-- SELECT proname, prosecdef FROM pg_proc
-- WHERE proname = 'atomic_record_interest' AND pronamespace = 'public'::regnamespace;
-- Expected: 1 row, prosecdef = true.
