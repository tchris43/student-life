-- Migration 099 — $7.99/mo subscription + the per-call cost ledger it needs
--
-- IN ONE LINE: adds a subscriptions table, and starts storing what each model
-- call actually COST, so a subscriber's monthly spend can be capped.
--
-- WHY
-- Summit sold sessions as credits ($0.32 each). Taylor ruled 2026-09-01 to stop
-- selling credit packs and move to a $7.99/month subscription with a soft spend
-- cap (default $10 of model spend per billing period, then a soft block until
-- the period resets).
--
-- The cap is the reason this migration exists. Nothing in Summit knew what a
-- session cost: token_usage stored TOKENS, pricing lived in code
-- (model-prices.json), and the credit decrement wrote no audit row at all. So
-- "has this user spent $10 this month" was unanswerable. This adds the missing
-- half.
--
-- WHAT THIS DOES NOT DO
-- It does not touch credit_balance, the credit decrement, redeem codes, or the
-- free-taste entitlement. Credits keep working as an internal grant/promo
-- currency; they simply stop being SOLD. Existing balances drain normally.
--
-- ============================================================
-- 1. token_usage.cost_usd — what the call actually cost
-- ============================================================
--
-- Computed at write time by token-usage.js calcCost() from model-prices.json,
-- the same function the admin cost dashboard already uses. Stored rather than
-- derived so a later price change does not silently rewrite history: a row
-- records what was true when the call was billed.
--
-- NULL = not computed (every row written before this migration, plus any row
-- whose model is missing from model-prices.json). NULL is NOT zero, and the
-- spend query must not coerce it to zero — see the AUDIT on the view below.
--
-- numeric(12,6): a single call is fractions of a cent at the low end and a few
-- dollars at the high end. Six decimal places keeps sub-cent calls from
-- rounding to zero, which would make a long tail of cheap calls free.
ALTER TABLE public.token_usage
  ADD COLUMN IF NOT EXISTS cost_usd numeric(12,6);

COMMENT ON COLUMN public.token_usage.cost_usd IS
  'USD cost of this call, computed at write time from model-prices.json. NULL = pre-migration-099 or unpriced model; never coerce NULL to 0 when summing spend.';

-- The spend query filters by session and time on every gated turn, so it needs
-- to be cheap.
CREATE INDEX IF NOT EXISTS token_usage_session_created_idx
  ON public.token_usage (session_id, created_at);

-- ============================================================
-- 2. subscriptions — one row per user, mirroring Stripe
-- ============================================================
--
-- Stripe is the source of truth; this table is a local mirror so the paywall
-- gate never has to make a network call to decide whether to serve a turn.
--
-- ONE ROW PER USER, not per subscription: a user who cancels and resubscribes
-- updates their row. The Stripe subscription id moves with it. History lives in
-- Stripe, which is the system that actually has to be auditable for money.
--
-- status mirrors Stripe's own vocabulary verbatim rather than reducing it to a
-- boolean. 'active' and 'trialing' are the two that grant access; everything
-- else ('past_due', 'canceled', 'incomplete', 'unpaid', 'paused') does not.
-- Keeping Stripe's words means a webhook can write status through without a
-- mapping table that would need updating every time Stripe adds a state.
--
-- AUDIT: current_period_end is what the soft block counts against and what the
-- learner is shown as their reset date. If it is stale the learner is told the
-- wrong date — it is refreshed on every subscription webhook, not computed.
CREATE TABLE IF NOT EXISTS public.subscriptions (
  user_id                uuid        PRIMARY KEY
                                     REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_customer_id     text        NOT NULL,
  stripe_subscription_id text        NOT NULL UNIQUE,
  status                 text        NOT NULL,
  -- The billing window. The spend cap resets at current_period_end.
  current_period_start   timestamptz NOT NULL,
  current_period_end     timestamptz NOT NULL,
  -- True after a user cancels but before the period actually ends. They keep
  -- access until current_period_end (Taylor ruled 2026-09-01), so this is
  -- display state, NOT an access gate — gating on it would cut off someone who
  -- already paid for the rest of the month.
  cancel_at_period_end   boolean     NOT NULL DEFAULT false,
  -- Per-user override of the default spend cap, in USD. NULL = use the server
  -- default (SUBSCRIPTION_SPEND_CAP_USD). Exists so a heavy pilot user can be
  -- raised without a deploy during the Rollins experiment.
  spend_cap_usd          numeric(10,2),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS subscriptions_status_idx
  ON public.subscriptions (status);

COMMENT ON TABLE public.subscriptions IS
  'Local mirror of Stripe subscriptions. Stripe is source of truth; this exists so the paywall gate never makes a network call.';

-- ============================================================
-- 3. GRANTs — required on this project
-- ============================================================
--
-- Since 2026-10-30 new tables on this Supabase project need explicit grants or
-- supabase-js returns 42501. The server uses the service_role key exclusively;
-- no anon/authenticated access, because a learner must never be able to write
-- their own subscription row or spend cap.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscriptions TO service_role;

-- RLS on, with no policy for anon/authenticated: service_role bypasses RLS, so
-- this is deny-by-default for every client-side key.
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 3b. sessions.access_mode — HOW this session was paid for
-- ============================================================
--
-- Records which path opened the session: 'bypass', 'subscription', or 'credits'.
--
-- WHY THIS IS NEEDED AND NOT COSMETIC: the three credit-decrement sites skip
-- charging when is_bypass_session is true. A subscriber holds no credits, so
-- without a way to tell "subscriber" from "credit buyer" the decrement would
-- fire on them, fail for insufficient credits, and 402 a PAYING user in the
-- middle of their own session. Reusing is_bypass_session for subscribers would
-- work mechanically but would corrupt the meaning of that column — every cost
-- and usage query in the repo reads it as "internal account".
--
-- NULL = a session that predates migration 099. Consumers must treat NULL as
-- 'credits', which is what every pre-099 paid session actually was.
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS access_mode text;

COMMENT ON COLUMN public.sessions.access_mode IS
  'How the session was paid for: bypass | subscription | credits. NULL = pre-migration-099, treat as credits.';

-- ============================================================
-- 4. subscription_period_spend() — the number the cap reads
-- ============================================================
--
-- Sums what a user's model calls cost since a given instant. Exists as an RPC
-- because it is a join + aggregate across token_usage and sessions, which
-- supabase-js cannot express in one round trip — and this runs on the gated
-- turn, so a second round trip is a latency cost on every session start.
--
-- ATTRIBUTION IS VIA sessions.user_id. token_usage has no user column; it has
-- session_id, and sessions carries the owner.
--
-- AUDIT — KNOWN UNDERCOUNT: a token_usage row with a NULL session_id cannot be
-- attributed to anyone and is therefore invisible to the cap. Today that is
-- mainly the project-level decompose ("carve"), which runs at project-creation
-- time outside any session and is one of the most expensive single operations
-- in Summit. A subscriber who creates many projects can thus incur real cost
-- that never counts against their cap. Fixing it properly means carrying a user
-- id onto those calls; until then the cap is a floor on spend, not a ceiling.
--
-- AUDIT — NULL cost_usd rows are skipped by SUM (they are 'unknown', not zero,
-- and every row written before migration 099 is NULL). A period whose rows are
-- mostly NULL reads as near-zero spend; that is correct for pre-099 history and
-- would be a bug for new rows, which is why token-usage.js only writes NULL
-- when the price table itself failed to load.
--
-- is_test rows are excluded: synthetic/eval traffic is real money but it is
-- Summit's money, not the learner's, and must never consume their cap.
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
  JOIN public.sessions s ON s.session_id = t.session_id
  WHERE s.user_id = p_user_id
    AND t.created_at >= p_since
    AND COALESCE(t.is_test, false) = false;
$$;

GRANT EXECUTE ON FUNCTION public.subscription_period_spend(uuid, timestamptz) TO service_role;
