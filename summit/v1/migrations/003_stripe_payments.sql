-- =====================================================================
-- Migration 003 — Stripe payment integration (Phase 2C/Stripe)
-- Date: 2026-05-21
-- Author: Taylor (design + Lightning Watch comprehension) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Adds infrastructure for Stripe credit-pack purchases + refunds:
--     1. credit_grants table — audit trail + UNIQUE on payment_intent_id
--        (hard floor against double-grant under retry storms)
--     2. ALTER credit_refunds_owed.session_id NULLABLE — Stripe refunds span
--        multiple sessions, no single session_id applies
--     3. atomic_grant_credits() — txn-safe insert + balance bump
--     4. atomic_stripe_refund() — txn-safe with partial-spend signal capture
--        (when user spent some credits before refunding, log the gap)
--
-- Why functions vs supabase-js calls (same reasoning as migration 002):
--   - Atomic value-relative writes can't be expressed in supabase-js
--   - Multi-table txns (grant insert + balance bump) need server-side atomicity
--   - Stripe webhook delivery retries make atomicity especially critical here —
--     we caught a "silent failure" bug during pseudocode review where
--     idempotency-row-success + grant-fail would leave a permanent gap.
--     SECURITY DEFINER functions run in a single txn, eliminating that race.
--
-- Why partial-spend signal capture matters:
--   User scenario: buys 5 credits ($1.60), uses 3 sessions (real cost ~$0.36 to
--   us), then requests Stripe refund. We refund $1.60, decrement their balance
--   from 2 → 0 (floored). Without capture, we lose the signal "user got 3
--   sessions of value before refunding." Single-user fine; serial pattern =
--   refund-fraud signal we need ops visibility on. credit_refunds_owed row
--   with reason='stripe_refund_after_partial_use' captures the gap.
--
-- Security (same pattern as migration 002):
--   - SECURITY DEFINER + explicit search_path
--   - REVOKE EXECUTE from PUBLIC/anon/authenticated
--   - Only service-role key (server-only) can grant credits or process refunds
-- =====================================================================


-- =====================================================
-- 1. credit_grants table — audit + idempotency floor
-- =====================================================
CREATE TABLE IF NOT EXISTS public.credit_grants (
  id                  uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payment_intent_id   text    NOT NULL UNIQUE,         -- hard UNIQUE: prevents double-grant even if JS-layer idempotency races
  credits_granted     int     NOT NULL CHECK (credits_granted > 0 AND credits_granted <= 1000),  -- sanity check on metadata typo (e.g. "5000" instead of "5")
  event_id            text    NOT NULL REFERENCES public.processed_stripe_events(event_id),
  refunded_at         timestamptz,                     -- null until refund event processed
  notes               text,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_credit_grants_user ON public.credit_grants(user_id);
CREATE INDEX idx_credit_grants_pi   ON public.credit_grants(payment_intent_id);


-- =====================================================
-- 2. ALTER credit_refunds_owed.session_id NULLABLE
-- =====================================================
-- Phase 2B refunds (synthesis failure) always have a session_id. Stripe refunds
-- span multiple sessions — there's no single session_id to attach. NULL means
-- "not tied to a single session" semantically.
ALTER TABLE public.credit_refunds_owed
  ALTER COLUMN session_id DROP NOT NULL;


-- =====================================================
-- 3. atomic_grant_credits — webhook calls after signature verify
-- =====================================================
-- Idempotency layer (defense in depth):
--   1. JS-layer: processed_stripe_events INSERT ON CONFLICT (in same txn)
--   2. DB-layer: UNIQUE constraint on credit_grants.payment_intent_id
-- If JS-layer races (two simultaneous webhook deliveries pass idempotency
-- check), the UNIQUE here fails the second insert. Triple defense.
CREATE OR REPLACE FUNCTION public.atomic_grant_credits(
  p_user_id           uuid,
  p_payment_intent_id text,
  p_credits           int,
  p_event_id          text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grant_id uuid;
BEGIN
  INSERT INTO public.credit_grants
    (user_id, payment_intent_id, credits_granted, event_id)
  VALUES
    (p_user_id, p_payment_intent_id, p_credits, p_event_id)
  RETURNING id INTO v_grant_id;

  UPDATE public.profiles
  SET credit_balance = credit_balance + p_credits,
      updated_at     = now()
  WHERE user_id = p_user_id;

  RETURN jsonb_build_object('success', true, 'grant_id', v_grant_id);

EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'reason', 'duplicate_payment_intent');
  WHEN foreign_key_violation THEN
    RETURN jsonb_build_object('success', false, 'reason', 'fk_violation');
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'reason', SQLERRM);
END;
$$;


-- =====================================================
-- 4. atomic_stripe_refund — partial-spend signal capture
-- =====================================================
-- Refund flow:
--   1. Find + mark grant (UPDATE returns row-locked grant, or null if not found / already refunded)
--   2. Read current balance to detect partial-spend
--   3. Decrement balance (GREATEST(0, ...) floors at 0)
--   4. If partial-spend (balance < grant.credits), log gap to credit_refunds_owed
--      with reason='stripe_refund_after_partial_use' — ops visibility
CREATE OR REPLACE FUNCTION public.atomic_stripe_refund(
  p_payment_intent_id text,
  p_event_id          text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grant_id            uuid;
  v_grant_user_id       uuid;
  v_grant_credits       int;
  v_current_balance     int;
  v_credits_decremented int;
  v_credits_gap         int;
BEGIN
  -- Find + atomically mark refunded. Row lock via UPDATE prevents concurrent
  -- refund-events from double-decrementing.
  UPDATE public.credit_grants
  SET refunded_at = now()
  WHERE payment_intent_id = p_payment_intent_id
    AND refunded_at IS NULL
  RETURNING id, user_id, credits_granted
    INTO v_grant_id, v_grant_user_id, v_grant_credits;

  IF v_grant_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'no_matching_grant');
  END IF;

  -- Read balance to detect partial-spend before decrement
  SELECT credit_balance INTO v_current_balance
  FROM public.profiles
  WHERE user_id = v_grant_user_id;

  v_credits_decremented := LEAST(v_grant_credits, v_current_balance);
  v_credits_gap         := v_grant_credits - v_credits_decremented;

  -- Decrement balance (floors at 0)
  UPDATE public.profiles
  SET credit_balance = GREATEST(0, credit_balance - v_grant_credits),
      updated_at     = now()
  WHERE user_id = v_grant_user_id;

  -- Partial-spend signal capture
  IF v_credits_gap > 0 THEN
    INSERT INTO public.credit_refunds_owed
      (user_id, session_id, reason, refund_credits, status, processed_at, notes)
    VALUES
      (v_grant_user_id, NULL, 'stripe_refund_after_partial_use',
       v_credits_gap, 'processed', now(),
       'payment_intent=' || p_payment_intent_id ||
       ' event='          || p_event_id ||
       ' granted='        || v_grant_credits ||
       ' balance_at_refund=' || v_current_balance);
  END IF;

  RETURN jsonb_build_object(
    'success',             true,
    'grant_id',            v_grant_id,
    'user_id',             v_grant_user_id,
    'credits_returned',    v_grant_credits,
    'credits_decremented', v_credits_decremented,
    'partial_spend',       (v_credits_gap > 0),
    'credits_gap',         v_credits_gap
  );

EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'reason', SQLERRM);
END;
$$;


-- =====================================================
-- 5. Lock down EXECUTE — service-role only
-- =====================================================
REVOKE EXECUTE ON FUNCTION public.atomic_grant_credits(uuid, text, int, text)  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.atomic_grant_credits(uuid, text, int, text)  FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.atomic_stripe_refund(text, text)             FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.atomic_stripe_refund(text, text)             FROM anon, authenticated;


-- =====================================================
-- 6. Grants on credit_grants table (per project_supabase_data_api_grant_change memory)
-- =====================================================
-- Server-only audit table — authenticated/anon do NOT need SELECT.
GRANT SELECT ON public.credit_grants TO service_role;


-- =====================================================
-- 7. POST-MIGRATION VERIFICATION (run manually after apply)
-- =====================================================
-- 7a. Tables + indexes exist:
-- SELECT table_name FROM information_schema.tables
-- WHERE table_schema = 'public' AND table_name = 'credit_grants';
-- Expected: 1 row.

-- 7b. credit_refunds_owed.session_id is nullable:
-- SELECT column_name, is_nullable FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'credit_refunds_owed' AND column_name = 'session_id';
-- Expected: is_nullable = 'YES'.

-- 7c. Both functions exist + SECURITY DEFINER:
-- SELECT proname, prosecdef FROM pg_proc
-- WHERE proname IN ('atomic_grant_credits', 'atomic_stripe_refund')
--   AND pronamespace = 'public'::regnamespace;
-- Expected: 2 rows, prosecdef = true for both.

-- 7d. anon + authenticated cannot EXECUTE:
-- SELECT
--   has_function_privilege('anon',          'public.atomic_grant_credits(uuid, text, int, text)', 'EXECUTE') AS anon_grant,
--   has_function_privilege('authenticated', 'public.atomic_grant_credits(uuid, text, int, text)', 'EXECUTE') AS authd_grant,
--   has_function_privilege('service_role',  'public.atomic_grant_credits(uuid, text, int, text)', 'EXECUTE') AS svc_grant,
--   has_function_privilege('anon',          'public.atomic_stripe_refund(text, text)',            'EXECUTE') AS anon_refund,
--   has_function_privilege('authenticated', 'public.atomic_stripe_refund(text, text)',            'EXECUTE') AS authd_refund,
--   has_function_privilege('service_role',  'public.atomic_stripe_refund(text, text)',            'EXECUTE') AS svc_refund;
-- Expected: false, false, true, false, false, true.

-- End-to-end smoke is via the Stripe Drive code path (test card $1.60 purchase
-- → webhook → atomic_grant_credits → balance bump verified in profiles). The
-- introspection queries above verify the migration itself landed cleanly.
