-- ============================================================================
-- 110 — usage on a school's own AI key stops counting against a learner's cap
-- ============================================================================
--
-- IN ONE LINE: subscription_period_spend now ignores rows flagged
-- school_own_key, so a school learner's usage on the school's own AI account
-- never uses up their Summit spend allowance.
--
-- STATUS: WRITTEN, NOT APPLIED (refactor step 3 follow-up, 2026-10-06).
-- DEPENDS ON migration 109 (the school_own_key column). Apply 109 then 110, to
-- BOTH staging and production, before any school is configured.
--
-- WHY
--
-- Ruling #117: a school on its own AI vendor pays the subscription only — no usage
-- billing. Ruling #122 (Taylor, 2026-10-06): school-key rows are EXCLUDED from the
-- learner spend cap. The cap exists to stop one learner consuming more of SUMMIT's
-- model spend than they paid for; spend that landed on the school's account is not
-- Summit's spend at all.
--
-- WHAT THIS DOES NOT DO
--
-- The rows are still written with their real cost — cost analysis and debugging
-- keep them. Only this one consumer of token_usage, the cap sum, changes. The
-- migration 108 exclusion (the professor-side carve) is kept unchanged.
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
    AND COALESCE(t.endpoint, '') NOT IN ('probe_decompose', 'probe_decompose_split')
    -- Migration 110 (ruling #122): usage on a school's own AI key is not Summit's.
    AND COALESCE(t.school_own_key, false) = false;
$function$;
