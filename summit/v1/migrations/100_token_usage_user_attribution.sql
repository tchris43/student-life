-- Migration 100 — make the subscription spend cap count ALL of a user's spend
--
-- IN ONE LINE: attribute model calls that happen outside a session, so the
-- $10/period cap stops missing most of what a subscriber actually costs.
--
-- WHY (measured in production 2026-09-04, the day the subscription shipped)
-- Migration 099's cap sums token_usage.cost_usd joined to sessions.user_id. That
-- join is the whole problem: the DECOMPOSE ("carve") runs at project-creation
-- time, outside any session, so its rows carry no session_id and are invisible
-- to the cap.
--
-- The carve is not a rounding error. One attempt measured:
--   $0.445  |  Opus 5  |  14,267 output tokens  |  296 seconds
-- and carves retry, so a single project setup that retries once costs $0.89 —
-- 11% of a subscriber's ENTIRE monthly cap, before any teaching happens.
--
-- Over two hours of real use on the day this was written:
--   $0.445 unattributed (decompose)  vs  $0.150 attributed (architect)
-- Most spend did not count. A subscriber creating many projects could run
-- arbitrarily far past $10 while the cap reported them comfortably under it.
--
-- Taylor ruled 2026-09-04 that this spend must count, and put it at the top of
-- the pilot risk register.
--
-- ============================================================
-- 1. token_usage.user_id — direct attribution
-- ============================================================
--
-- The session join stays and remains the primary path: every conversational
-- call has a session and nothing about those changes. This column is for calls
-- that legitimately have NO session — today the headless carve, tomorrow
-- anything else that runs per-project or per-account.
--
-- NULL means "not directly attributed", which is the correct value for every
-- pre-100 row and for every call that is already attributable via its session.
-- It is NOT a claim that the call was free or ownerless.
ALTER TABLE public.token_usage
  ADD COLUMN IF NOT EXISTS user_id uuid;

COMMENT ON COLUMN public.token_usage.user_id IS
  'Direct owner attribution for calls with no session (e.g. the headless decompose). NULL = attribute via session_id instead. Added migration 100.';

-- The spend query filters on this by user and time on every gated turn.
CREATE INDEX IF NOT EXISTS token_usage_user_created_idx
  ON public.token_usage (user_id, created_at)
  WHERE user_id IS NOT NULL;

-- ============================================================
-- 2. subscription_period_spend() — count both attribution paths
-- ============================================================
--
-- A row now counts when EITHER its session belongs to the user OR it names the
-- user directly.
--
-- LEFT JOIN, NOT INNER: the inner join in migration 099 silently DROPPED every
-- session-less row. That single word is what made the cap undercount, so the
-- join type here is load-bearing rather than stylistic.
--
-- EACH ROW IS COUNTED ONCE. The OR is evaluated per row, not per match, so a
-- row that satisfies both conditions (a session-bearing call that also names
-- its user) still contributes its cost exactly once. Writing this as a UNION of
-- two selects would double-count precisely those rows.
--
-- AUDIT — NULL cost_usd is skipped by SUM: 'unknown', not zero. Every row
-- written before migration 099 is NULL, so a historical window reads near-zero.
-- That is correct for history and would be a bug for new rows, which is why
-- token-usage.js only writes NULL when the price table itself failed to load.
--
-- AUDIT — is_test rows stay excluded. Synthetic/eval traffic is real money, but
-- it is Summit's money, not the learner's, and must never consume their cap.
--
-- REMAINING GAP, stated honestly: a call with neither a session nor a user_id is
-- still uncounted. After this migration the known instance of that is gone, but
-- any NEW headless call site that forgets to pass userId reintroduces it
-- silently. The defence is that callModelWithTool now forwards options.userId
-- for every caller, so a new call site opts IN to being counted by passing it —
-- and there is no test that can catch a caller which simply does not.
CREATE OR REPLACE FUNCTION public.subscription_period_spend(
  p_user_id uuid,
  p_since   timestamptz
)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(SUM(t.cost_usd), 0)::numeric
  FROM public.token_usage t
  LEFT JOIN public.sessions s ON s.session_id = t.session_id
  WHERE (s.user_id = p_user_id OR t.user_id = p_user_id)
    AND t.created_at >= p_since
    AND COALESCE(t.is_test, false) = false;
$$;

GRANT EXECUTE ON FUNCTION public.subscription_period_spend(uuid, timestamptz) TO service_role;
