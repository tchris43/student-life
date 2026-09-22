-- ============================================================================
-- 108 — the probe carve stops counting against a learner's spend cap
-- ============================================================================
--
-- IN ONE LINE: subscription_period_spend now ignores probe-carve rows, so a
-- professor's upload can no longer lock a paying user out of the product.
--
-- WHY NOW
--
-- Until 2026-09-22 a probe carve that TRUNCATED threw before token_usage was
-- written, so its cost was invisible and this question never arose. The fix that
-- day (server.js, awaitFinalMessage) records the spend on that path, which is
-- correct for cost analysis and immediately surfaced the real problem: the same
-- table is what the $7.99/mo soft spend cap sums.
--
-- WHAT WAS ACTUALLY WRONG
--
-- The cap exists to stop ONE LEARNER consuming more model value than they paid
-- for. A probe carve is not learner consumption at all — it is a professor
-- uploading course material, billed at roughly $0.90 an attempt, and it retries.
-- A large source that truncates could burn several dollars of a subscriber's
-- monthly allowance and deliver them nothing, because the carve failed. Charging
-- a user for our own output ceiling is the wrong side of that line.
--
-- TAYLOR RULED 2026-09-22: the probe carve does not count toward the cap.
--
-- WHAT THIS DOES NOT DO
--
-- The rows are STILL WRITTEN and still carry their real cost. Cost analysis,
-- per-endpoint dashboards and the carve's own economics are unchanged — this
-- touches ONE consumer of token_usage, the cap sum, and nothing else. If probe
-- carve spend ever needs its own ceiling it needs its own budget, not this one.
--
-- AUDIT: the exclusion is by ENDPOINT STRING. A new carve call site that picks a
-- different endpoint label starts counting against the cap again, silently. The
-- two names below are the complete set as of migration 108
-- (lib/probe-carve.js:240, lib/probe-carve-split.js:198); keep them in step.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.subscription_period_spend(
  p_user_id uuid,
  p_since timestamp with time zone
)
RETURNS numeric
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(SUM(t.cost_usd), 0)::numeric
  FROM public.token_usage t
  LEFT JOIN public.sessions s ON s.session_id = t.session_id
  WHERE (s.user_id = p_user_id OR t.user_id = p_user_id)
    AND t.created_at >= p_since
    AND COALESCE(t.is_test, false) = false
    -- Migration 108: the professor-side carve is not learner consumption.
    AND COALESCE(t.endpoint, '') NOT IN ('probe_decompose', 'probe_decompose_split');
$function$;
