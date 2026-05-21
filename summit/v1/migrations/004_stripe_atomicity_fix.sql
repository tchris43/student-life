-- =====================================================================
-- Migration 004 — Stripe atomicity fix (idempotency inside the RPC)
-- Date: 2026-05-21
-- Author: Taylor (design review caught the bug) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Migration 003 left a subtle silent-failure window: the JS-layer
--   pseudocode called processed_stripe_events INSERT, then called the RPC.
--   Two separate database round-trips = not atomic. If INSERT succeeded but
--   the RPC failed (DB hiccup, timeout, etc.), Stripe would retry, the
--   idempotency check would short-circuit on the orphan event row, and
--   credits would silently never get granted.
--
--   Fix: move the processed_stripe_events INSERT INSIDE both atomic functions
--   as their first step. Single Postgres transaction wraps idempotency-record
--   + the action. Failure rolls back BOTH. Retry processes cleanly.
--
-- Why this approach vs JS-side transactions:
--   supabase-js doesn't cleanly expose multi-statement transactions to JS
--   callers. The right place for atomic multi-write logic is a Postgres
--   function (which IS a transaction). Migration 002 + 003 already use this
--   pattern; migration 004 just extends it to cover idempotency.
-- =====================================================================


-- =====================================================
-- 1. atomic_grant_credits — now includes idempotency
-- =====================================================
-- Order of inserts matters: processed_stripe_events FIRST (credit_grants.event_id
-- has FK to it), then credit_grants, then UPDATE profiles. All in one txn.
--
-- On unique_violation: could be (a) duplicate event_id (Stripe retried), OR
-- (b) duplicate payment_intent_id (same payment processed twice through
-- different events). Both mean "already done" — return success=false with
-- reason='duplicate' so the caller short-circuits to 200 (Stripe stops
-- retrying). No grant happens, no balance change.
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
  -- Idempotency: insert event_id row FIRST. unique_violation if duplicate.
  -- This is wrapped in the same txn as the grant, so if anything below
  -- fails, this insert also rolls back — preserving retry safety.
  INSERT INTO public.processed_stripe_events (event_id) VALUES (p_event_id);

  -- Grant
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
    -- event_id or payment_intent_id collision. Both mean "already processed."
    RETURN jsonb_build_object('success', false, 'reason', 'duplicate');
  WHEN foreign_key_violation THEN
    RETURN jsonb_build_object('success', false, 'reason', 'fk_violation');
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'reason', SQLERRM);
END;
$$;


-- =====================================================
-- 2. atomic_stripe_refund — now includes idempotency
-- =====================================================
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
  -- Idempotency: insert event_id row FIRST. unique_violation if duplicate.
  INSERT INTO public.processed_stripe_events (event_id) VALUES (p_event_id);

  -- Find + atomically mark refunded
  UPDATE public.credit_grants
  SET refunded_at = now()
  WHERE payment_intent_id = p_payment_intent_id
    AND refunded_at IS NULL
  RETURNING id, user_id, credits_granted
    INTO v_grant_id, v_grant_user_id, v_grant_credits;

  IF v_grant_id IS NULL THEN
    -- Refund event arrived for an unknown/already-refunded payment_intent.
    -- Idempotency row is committed (event won't be retried), but no refund happens.
    RETURN jsonb_build_object('success', false, 'reason', 'no_matching_grant');
  END IF;

  SELECT credit_balance INTO v_current_balance
  FROM public.profiles
  WHERE user_id = v_grant_user_id;

  v_credits_decremented := LEAST(v_grant_credits, v_current_balance);
  v_credits_gap         := v_grant_credits - v_credits_decremented;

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
  WHEN unique_violation THEN
    -- Duplicate event_id. Already processed.
    RETURN jsonb_build_object('success', false, 'reason', 'duplicate');
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'reason', SQLERRM);
END;
$$;


-- =====================================================
-- 3. Re-apply REVOKE (CREATE OR REPLACE preserves grants but defensive re-apply)
-- =====================================================
REVOKE EXECUTE ON FUNCTION public.atomic_grant_credits(uuid, text, int, text)  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.atomic_grant_credits(uuid, text, int, text)  FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.atomic_stripe_refund(text, text)             FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.atomic_stripe_refund(text, text)             FROM anon, authenticated;


-- =====================================================
-- 4. POST-MIGRATION VERIFICATION
-- =====================================================
-- 4a. Confirm functions still SECURITY DEFINER + on public schema:
-- SELECT proname, prosecdef FROM pg_proc
-- WHERE proname IN ('atomic_grant_credits', 'atomic_stripe_refund')
--   AND pronamespace = 'public'::regnamespace;
-- Expected: 2 rows, prosecdef = true.
