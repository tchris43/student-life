-- =====================================================================
-- Migration 074 — token_usage.is_anonymous (the signed-out taste path)
-- Date: 2026-08-11
-- Author: Taylor (ruling) / Claude (SQL drafting)
-- =====================================================================
-- Purpose (shared-todos #229, follow-on to 073 — surfaced by the intent-check
-- pass on that migration):
--   073 gave the dashboard three buckets (real / internal / synthetic) and left
--   everything unattributable in `unknown`. That hid a structural blind spot:
--   Demo Mode mints its sessions with user_id = NULL on purpose
--   (db.js:1217, insertDemoSessionStub), so a signed-OUT visitor — the one path
--   an actual stranger takes before they ever make an account — has no profile
--   to attribute against and pins is_internal = NULL forever. The outside-user
--   figure was therefore measuring signed-in traffic only, and would have stayed
--   flat at ~60 no matter how many prospects tried the taste path.
--   Measured 2026-08-11: 35 ownerless sessions and 72 usage rows since June.
--
--   TAYLOR RULED 2026-08-11: give it its own bucket rather than folding it into
--   `real`. Rejected alternative was counting Demo Mode as real outright — his
--   own demo runs go down the same signed-out path, so that re-creates the exact
--   "my traffic reads as user traffic" shape that produced #227 in the first
--   place. A visible fourth bucket can be watched; a laundered one cannot.
--
--   ⚠ THIS SUPERSEDES 073 BACKFILL STEP 3. That step marked demo-* rows
--   `is_internal = true` on the earlier ruling that they were Taylor's hand-driven
--   sales demos. Under this ruling they are anonymous instead. Step 3 was never
--   run against production (only the ALTER, the trigger and step 2 were), so
--   there is nothing to undo — but DO NOT run it now, and the guard below
--   (`is_internal IS NULL`) is written so that even if it had run, those rows
--   would keep the internal mark rather than being silently reclassified twice.
--
-- Bucket precedence, now five states (token-usage.js trafficBucketOf):
--     synthetic  is_test                      -- an eval/harness run, wins over all
--     internal   is_internal = true           -- a bypass account: us, Scott, testers
--     real       is_internal = false          -- a signed-in outside user
--     anonymous  is_anonymous = true          -- signed-out Demo Mode visitor
--     unknown    everything else              -- no session row at all
--
-- Schema-choice notes:
--   - A second boolean rather than widening is_internal into a text class, for
--     the same reason 073 did not widen is_test: is_internal is now a live
--     surface with a CONTRACT test and a shipped read path. Additive again.
--   - NULLABLE with no default, same as 073. NULL means "not determined", and
--     for a row with no session at all that is the honest answer.
--   - Deliberately NOT mutually exclusive with is_internal at the column level.
--     A signed-out session has no user and therefore no bypass status, so in
--     practice a true here always pairs with a NULL is_internal — but the
--     PRECEDENCE lives in one place (trafficBucketOf) rather than being split
--     between a CHECK constraint and the reader. Two enforcement points for one
--     rule is how they drift.
--   - No new GRANT — a new column inherits the table's grants.
-- =====================================================================

ALTER TABLE public.token_usage
  ADD COLUMN IF NOT EXISTS is_anonymous boolean;  -- true = signed-out session (Demo Mode); NULL = undetermined

COMMENT ON COLUMN public.token_usage.is_anonymous IS
  'Shared-todo #229: true when this call belongs to a session with no user_id — the '
  'signed-out Demo Mode taste path (db.js insertDemoSessionStub). Its own dashboard '
  'bucket, deliberately NOT folded into `real`: Taylor''s own demo runs use the same '
  'path. NULL = undetermined (no session row, or synthetic). Set by '
  'trg_token_usage_is_internal alongside is_internal.';

-- ---------------------------------------------------------------------
-- Trigger — replaces the 073 body, same trigger, one extra output
-- ---------------------------------------------------------------------
-- The lookup collapses to a single row fetch that answers both questions at
-- once. LEFT JOIN (not the inner JOIN 073 used) is the load-bearing change: an
-- ownerless session has no profile row, and under the old inner join it matched
-- nothing and fell through as fully unknown — which IS the blind spot this
-- migration exists to fix. With the LEFT JOIN the session row is still found,
-- so is_anonymous resolves true while is_internal correctly stays NULL.
--
-- AUDIT (carried forward from 073, still applies): this runs inside a
-- fire-and-forget writer that swallows errors (token-usage.js recordTokenUsage).
-- It must never raise. SELECT INTO with no match leaves both targets NULL, which
-- is the correct `unknown`. Do not add a validation RAISE here later — losing a
-- cost row to protect an attribution flag is the wrong trade, and the loss would
-- be silent.
CREATE OR REPLACE FUNCTION public.token_usage_set_is_internal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  -- Synthetic wins over every other axis; neither flag is meaningful for it.
  IF NEW.is_test IS TRUE THEN
    NEW.is_internal := NULL;
    NEW.is_anonymous := NULL;
    RETURN NEW;
  END IF;

  -- Respect explicitly supplied values so a backfill or correction can set them.
  -- Nothing in the app sends either column today.
  IF NEW.is_internal IS NOT NULL OR NEW.is_anonymous IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.session_id IS NULL THEN
    RETURN NEW;  -- no session to attribute against; both stay NULL
  END IF;

  SELECT (s.user_id IS NULL), p.is_bypass
    INTO NEW.is_anonymous, NEW.is_internal
    FROM public.sessions s
    LEFT JOIN public.profiles p ON p.user_id = s.user_id
   WHERE s.session_id = NEW.session_id
   LIMIT 1;

  RETURN NEW;  -- no session row -> both NULL via the no-rows SELECT INTO
END;
$$;

-- Trigger definition itself is unchanged from 073; re-asserted so this file can
-- be applied to a database that somehow has the column but not the binding.
DROP TRIGGER IF EXISTS trg_token_usage_is_internal ON public.token_usage;
CREATE TRIGGER trg_token_usage_is_internal
  BEFORE INSERT ON public.token_usage
  FOR EACH ROW
  EXECUTE FUNCTION public.token_usage_set_is_internal();

-- ---------------------------------------------------------------------
-- Backfill
-- ---------------------------------------------------------------------
-- Every non-synthetic row that HAS a session row gets its anonymity recorded.
-- Rows with no session row match nothing and stay NULL — still `unknown`, which
-- remains correct for them.
--
-- The `is_internal IS NULL` guard means an already-attributed row is left
-- completely alone: a signed-in session's rows keep is_internal and simply never
-- acquire an is_anonymous, and (per the supersede note in the header) any demo-*
-- row that had somehow been marked internal would keep that mark rather than
-- flipping. Reclassifying a row twice under two different rulings is exactly the
-- silent history-rewrite 073's pin-at-insert design was built to avoid.
UPDATE public.token_usage tu
   SET is_anonymous = (s.user_id IS NULL)
  FROM public.sessions s
 WHERE s.session_id = tu.session_id
   AND tu.is_test = false
   AND tu.is_internal IS NULL
   AND tu.is_anonymous IS NULL;

-- STILL OUTSTANDING from 073, unaffected by this migration — run it if you
-- have not already. 073 step 1 (the 13 token-test-* smoke-test rows):
--   UPDATE public.token_usage SET is_test = true
--    WHERE session_id LIKE 'token-test%' AND is_test = false;
-- 073 step 3 (demo-* -> internal) is SUPERSEDED. Do not run it.
