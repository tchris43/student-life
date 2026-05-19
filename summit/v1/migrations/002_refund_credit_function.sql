-- =====================================================================
-- Migration 002 — Phase 2B paywall functions (decrement + refund)
-- Date: 2026-05-19
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Adds two Postgres functions used by db.js during Phase 2B:
--     - atomic_decrement_credit(user_id) — credit gate at end_intake
--     - refund_credit_and_log(...)       — refund + audit row on A2 failure
--
-- Why functions vs. supabase-js calls:
--   Supabase JS .update() only takes literal values — you cannot express
--   `credit_balance = credit_balance - 1` from JS. Atomic value-relative
--   writes require raw SQL, which means either a Postgres function or RPC.
--   Both are also paywall-correctness boundaries, so atomicity matters:
--     - decrement must check balance > 0 + subtract in one statement
--     - refund must INSERT log row + UPDATE balance in one txn
--   Network blip between two JS calls = orphan rows or silent credit loss.
--
-- Security:
--   SECURITY DEFINER + explicit search_path (defense against search_path
--   attacks per Supabase auth-trigger pattern used in migration 001 § 6).
--   REVOKE EXECUTE from PUBLIC / anon / authenticated so only the
--   service-role key (server-only) can call these. Without the REVOKE, any
--   authenticated user could RPC themselves arbitrary credits.
-- =====================================================================


-- =====================================================
-- 1. atomic_decrement_credit — gate at end_intake
-- =====================================================
-- Decrements credit_balance by 1 IF the user has credits to spend.
-- Returns the new balance, or NULL if no decrement happened (insufficient
-- credits OR profile not found — caller treats both as "decrement failed").
--
-- The UPDATE is a single statement so the check + subtract happen under
-- one row lock — race-safe across concurrent tabs/processes hitting
-- end_intake at the same instant.
CREATE OR REPLACE FUNCTION public.atomic_decrement_credit(
  p_user_id uuid
)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance int;
BEGIN
  UPDATE public.profiles
  SET credit_balance = credit_balance - 1,
      updated_at     = now()
  WHERE user_id = p_user_id
    AND credit_balance > 0
  RETURNING credit_balance INTO v_new_balance;

  -- v_new_balance is NULL if no rows matched (no profile, or balance was 0).
  -- Caller distinguishes from a successful decrement-to-zero (returns 0).
  RETURN v_new_balance;
END;
$$;


-- =====================================================
-- 2. refund_credit_and_log — undo a decrement + audit row
-- =====================================================
CREATE OR REPLACE FUNCTION public.refund_credit_and_log(
  p_user_id     uuid,
  p_session_id  text,
  p_reason      text,
  p_credits     numeric DEFAULT 1
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Audit row FIRST. If the UPDATE later fails for any reason, the txn
  -- aborts and the INSERT is rolled back too — no orphan log row.
  INSERT INTO public.credit_refunds_owed
    (user_id, session_id, reason, refund_credits, status, processed_at)
  VALUES
    (p_user_id, p_session_id, p_reason, p_credits, 'processed', now());

  UPDATE public.profiles
  SET credit_balance = credit_balance + p_credits,
      updated_at     = now()
  WHERE user_id = p_user_id;
END;
$$;


-- =====================================================
-- 3. Lock down EXECUTE — service-role only
-- =====================================================
-- Default PostgreSQL grants EXECUTE on new functions to PUBLIC. Revoke that
-- first, then revoke explicitly from the Supabase API roles. service_role
-- inherits from the postgres role (function owner) so server-side RPC calls
-- continue to work via the service_role key used by the backend.
REVOKE EXECUTE ON FUNCTION public.atomic_decrement_credit(uuid)                       FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.atomic_decrement_credit(uuid)                       FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refund_credit_and_log(uuid, text, text, numeric)    FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.refund_credit_and_log(uuid, text, text, numeric)    FROM anon, authenticated;


-- =====================================================
-- 4. POST-MIGRATION VERIFICATION (run these manually after apply)
-- =====================================================
-- Uncomment + run individually to verify the migration applied cleanly.

-- 4a. Both functions exist and are SECURITY DEFINER:
-- SELECT proname, prosecdef, pronargs
-- FROM pg_proc
-- WHERE proname IN ('atomic_decrement_credit', 'refund_credit_and_log')
--   AND pronamespace = 'public'::regnamespace
-- ORDER BY proname;
-- Expected: 2 rows, prosecdef = true for both.

-- 4b. anon and authenticated cannot EXECUTE either:
-- SELECT
--   has_function_privilege('anon',          'public.atomic_decrement_credit(uuid)',                       'EXECUTE') AS anon_dec,
--   has_function_privilege('authenticated', 'public.atomic_decrement_credit(uuid)',                       'EXECUTE') AS authd_dec,
--   has_function_privilege('service_role',  'public.atomic_decrement_credit(uuid)',                       'EXECUTE') AS svc_dec,
--   has_function_privilege('anon',          'public.refund_credit_and_log(uuid, text, text, numeric)',    'EXECUTE') AS anon_ref,
--   has_function_privilege('authenticated', 'public.refund_credit_and_log(uuid, text, text, numeric)',    'EXECUTE') AS authd_ref,
--   has_function_privilege('service_role',  'public.refund_credit_and_log(uuid, text, text, numeric)',    'EXECUTE') AS svc_ref;
-- Expected: false, false, true, false, false, true.

-- End-to-end smoke tests are run via the Phase 2B JS code path
-- (real chat session with tchris43@byu.edu bypass + a fresh credit user),
-- not via SQL. The introspection queries in 4a/4b are enough to verify
-- the migration itself landed cleanly.
