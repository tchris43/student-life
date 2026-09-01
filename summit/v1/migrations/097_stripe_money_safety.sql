-- 097: Stripe money-safety — loud grant failure + proportional partial refunds
--
-- IN ONE LINE: stop silently charging someone without granting credits, and stop
-- revoking a whole purchase when only part of it was refunded.
--
-- FIX 1 — A GRANT THAT LANDS NOWHERE MUST FAIL LOUDLY
--   atomic_grant_credits UPDATEs profiles but never checked the UPDATE matched a
--   row. credit_grants.user_id FKs to auth.users, NOT profiles — so a missing
--   profiles row is not a foreign-key violation, it is a silent no-op. The
--   function returned success, the webhook logged "credits_granted", Stripe got
--   200 and stopped retrying, and the event_id was burned so a replay returned
--   'duplicate'. Net result: charged, zero credits, unrecoverable without manual
--   SQL. Latent today (all 49 accounts have a profile) but ungated.
--   Taylor ruled 2026-09-01: roll back and let Stripe retry. Do NOT auto-create
--   the profile — inventing account state inside the payment path is worse than
--   a retrying webhook.
--
-- FIX 2 — PARTIAL REFUNDS REVOKE PROPORTIONALLY, NOT ENTIRELY
--   Stripe fires charge.refunded for PARTIAL refunds too. The old function read
--   only payment_intent and revoked the full credits_granted, so refunding $2 of
--   $10 took back all 5 credits. Taylor ruled 2026-09-01: revoke
--   floor(credits_granted * amount_refunded / amount), cumulative.
--
-- WHY A credits_revoked COLUMN
--   Stripe's amount_refunded is CUMULATIVE (total refunded on the charge so far),
--   so each event carries the running total, not a delta. To take back the right
--   INCREMENT we must know what we already took. Nothing stored today answers
--   that. credits_revoked is that memory.
--
-- WHY refunded_at CHANGES MEANING
--   It used to mean "some refund happened" and was the guard that made a second
--   refund event a no-op. Under partial refunds that guard would freeze the grant
--   after the first partial and silently ignore every later one. It now means
--   "fully refunded" — stamped only when credits_revoked reaches credits_granted.
--   THIS IS A SHARED-SURFACE CHANGE. Consumers of refunded_at must read it as
--   "fully refunded", never as "untouched".
--
-- ROUNDING
--   floor(), so ties favor the learner: they keep the fractional credit rather
--   than losing one they partly paid for. Capped at credits_granted — a refund
--   can never revoke more than was granted.

-- ---------------------------------------------------------------
-- SCHEMA: cumulative revocation memory
-- ---------------------------------------------------------------
ALTER TABLE public.credit_grants
  ADD COLUMN IF NOT EXISTS credits_revoked integer NOT NULL DEFAULT 0;

-- Backfill is a no-op by construction: the DEFAULT 0 applies to every existing
-- row, and all four grants on file at write time are unrefunded. Stated
-- explicitly because "0" is the correct historical value only while no partial
-- refund has ever been processed — which is true precisely because the feature
-- did not exist. Verified against the live table before applying, 2026-09-01.
COMMENT ON COLUMN public.credit_grants.credits_revoked IS
  'Cumulative credits taken back by refunds. Reaches credits_granted on full refund, at which point refunded_at is stamped.';

ALTER TABLE public.credit_grants
  DROP CONSTRAINT IF EXISTS credit_grants_credits_revoked_check;
ALTER TABLE public.credit_grants
  ADD CONSTRAINT credit_grants_credits_revoked_check
  CHECK (credits_revoked >= 0 AND credits_revoked <= credits_granted);

-- ---------------------------------------------------------------
-- FIX 1: atomic_grant_credits — fail loudly when the balance lands nowhere
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.atomic_grant_credits(
  p_user_id uuid,
  p_payment_intent_id text,
  p_credits integer,
  p_event_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_grant_id uuid;
  v_updated  int;
BEGIN
  -- Idempotency: insert event_id row FIRST. unique_violation if duplicate.
  -- Same txn as the grant, so if anything below fails this rolls back too.
  INSERT INTO public.processed_stripe_events (event_id) VALUES (p_event_id);

  INSERT INTO public.credit_grants
    (user_id, payment_intent_id, credits_granted, event_id)
  VALUES
    (p_user_id, p_payment_intent_id, p_credits, p_event_id)
  RETURNING id INTO v_grant_id;

  UPDATE public.profiles
  SET credit_balance = credit_balance + p_credits,
      updated_at     = now()
  WHERE user_id = p_user_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  -- THE FIX. Zero rows means there is no profile to credit. Raising here (rather
  -- than returning) is load-bearing: the EXCEPTION block rolls back the
  -- processed_stripe_events insert along with everything else, so the event_id is
  -- NOT burned and Stripe's retry can genuinely succeed once the profile appears.
  -- Returning success:false instead would leave the idempotency row committed and
  -- make every retry a permanent 'duplicate'.
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'profile_missing_for_grant user=%', p_user_id
      USING ERRCODE = 'no_data_found';
  END IF;

  RETURN jsonb_build_object('success', true, 'grant_id', v_grant_id);

EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'reason', 'duplicate');
  WHEN no_data_found THEN
    -- Distinct reason so the webhook can log it as the infrastructure problem it
    -- is, rather than burying it in a generic failure.
    RETURN jsonb_build_object('success', false, 'reason', 'profile_missing');
  WHEN foreign_key_violation THEN
    RETURN jsonb_build_object('success', false, 'reason', 'fk_violation');
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'reason', SQLERRM);
END;
$function$;

-- ---------------------------------------------------------------
-- FIX 2: atomic_stripe_refund — proportional, cumulative revocation
-- ---------------------------------------------------------------
-- The old two-argument signature is dropped: leaving it callable would let a
-- stale caller silently get all-or-nothing behavior back, which is the exact bug
-- this migration exists to remove.
DROP FUNCTION IF EXISTS public.atomic_stripe_refund(text, text);

CREATE OR REPLACE FUNCTION public.atomic_stripe_refund(
  p_payment_intent_id text,
  p_event_id          text,
  p_amount_total      bigint,
  p_amount_refunded   bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_grant_id            uuid;
  v_grant_user_id       uuid;
  v_grant_credits       int;
  v_already_revoked     int;
  v_target_revoked      int;
  v_revoke_now          int;
  v_current_balance     int;
  v_credits_decremented int;
  v_credits_gap         int;
  v_fully_refunded      boolean;
BEGIN
  INSERT INTO public.processed_stripe_events (event_id) VALUES (p_event_id);

  -- Guard the divisor before it can matter. A charge with no amount cannot be
  -- proportioned, and guessing is worse than doing nothing: revoke nothing, say
  -- so, and let the 200 stop retries while the log names it for manual handling.
  IF p_amount_total IS NULL OR p_amount_total <= 0
     OR p_amount_refunded IS NULL OR p_amount_refunded < 0 THEN
    RETURN jsonb_build_object('success', false, 'reason', 'invalid_amounts');
  END IF;

  -- Lock the grant row. Two refund events on one charge can arrive concurrently;
  -- without the lock both would read the same credits_revoked and each revoke the
  -- full increment, double-revoking the learner.
  SELECT id, user_id, credits_granted, credits_revoked
    INTO v_grant_id, v_grant_user_id, v_grant_credits, v_already_revoked
  FROM public.credit_grants
  WHERE payment_intent_id = p_payment_intent_id
  FOR UPDATE;

  IF v_grant_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'no_matching_grant');
  END IF;

  -- amount_refunded is CUMULATIVE, so this is the total that SHOULD be revoked by
  -- now; the increment is the difference from what we already took. floor() via
  -- integer division, capped at the grant.
  v_target_revoked := LEAST(
    v_grant_credits,
    (v_grant_credits * p_amount_refunded) / p_amount_total
  );
  v_revoke_now := GREATEST(0, v_target_revoked - v_already_revoked);
  v_fully_refunded := (p_amount_refunded >= p_amount_total);

  -- A partial refund too small to cost a whole credit is a real, expected outcome
  -- (floor rounding favors the learner). It is a success with nothing to do, not
  -- a failure — returning a failure here would make Stripe retry forever.
  IF v_revoke_now = 0 THEN
    UPDATE public.credit_grants
    SET refunded_at = CASE WHEN v_fully_refunded THEN COALESCE(refunded_at, now())
                           ELSE refunded_at END
    WHERE id = v_grant_id;

    RETURN jsonb_build_object(
      'success',             true,
      'grant_id',            v_grant_id,
      'user_id',             v_grant_user_id,
      'credits_returned',    0,
      'credits_decremented', 0,
      'partial_spend',       false,
      'credits_gap',         0,
      'fully_refunded',      v_fully_refunded,
      'credits_revoked_total', v_already_revoked
    );
  END IF;

  SELECT credit_balance INTO v_current_balance
  FROM public.profiles
  WHERE user_id = v_grant_user_id;

  IF v_current_balance IS NULL THEN
    -- Same reasoning as the grant path: no profile means the decrement lands
    -- nowhere. Raise so the whole txn (event_id row included) rolls back and the
    -- retry is real rather than a permanent 'duplicate'.
    RAISE EXCEPTION 'profile_missing_for_refund user=%', v_grant_user_id
      USING ERRCODE = 'no_data_found';
  END IF;

  -- The learner may already have spent what we are taking back. Decrement what is
  -- actually there; the shortfall is the money-vs-value gap and gets an audit row.
  v_credits_decremented := LEAST(v_revoke_now, v_current_balance);
  v_credits_gap         := v_revoke_now - v_credits_decremented;

  UPDATE public.profiles
  SET credit_balance = GREATEST(0, credit_balance - v_revoke_now),
      updated_at     = now()
  WHERE user_id = v_grant_user_id;

  UPDATE public.credit_grants
  SET credits_revoked = v_already_revoked + v_revoke_now,
      refunded_at     = CASE WHEN v_fully_refunded THEN COALESCE(refunded_at, now())
                             ELSE refunded_at END
  WHERE id = v_grant_id;

  IF v_credits_gap > 0 THEN
    INSERT INTO public.credit_refunds_owed
      (user_id, session_id, reason, refund_credits, status, processed_at, notes)
    VALUES
      (v_grant_user_id, NULL, 'stripe_refund_after_partial_use',
       v_credits_gap, 'processed', now(),
       'payment_intent=' || p_payment_intent_id ||
       ' event='            || p_event_id ||
       ' granted='          || v_grant_credits ||
       ' revoked_this_event=' || v_revoke_now ||
       ' revoked_total='    || (v_already_revoked + v_revoke_now) ||
       ' amount_refunded='  || p_amount_refunded ||
       ' amount_total='     || p_amount_total ||
       ' balance_at_refund=' || v_current_balance);
  END IF;

  RETURN jsonb_build_object(
    'success',               true,
    'grant_id',              v_grant_id,
    'user_id',               v_grant_user_id,
    'credits_returned',      v_revoke_now,
    'credits_decremented',   v_credits_decremented,
    'partial_spend',         (v_credits_gap > 0),
    'credits_gap',           v_credits_gap,
    'fully_refunded',        v_fully_refunded,
    'credits_revoked_total', v_already_revoked + v_revoke_now
  );

EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'reason', 'duplicate');
  WHEN no_data_found THEN
    RETURN jsonb_build_object('success', false, 'reason', 'profile_missing');
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'reason', SQLERRM);
END;
$function$;

-- Data API grant (see project_supabase_data_api_grant_change): the service role
-- reaches these over rpc(); new objects need the grant restated.
GRANT EXECUTE ON FUNCTION public.atomic_grant_credits(uuid, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.atomic_stripe_refund(text, text, bigint, bigint) TO service_role;
