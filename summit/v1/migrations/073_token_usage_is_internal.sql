-- =====================================================================
-- Migration 073 — token_usage.is_internal (founder/bypass traffic axis)
-- Date: 2026-08-11
-- Author: Taylor (ruling) / Claude (SQL drafting)
-- =====================================================================
-- Purpose (shared-todos #229, follow-on to #227 + migration 063):
--   063 split SYNTHETIC traffic (is_test) out of the cost dashboard, which killed
--   the fake 2.3x spike. But it left the dashboard calling the remainder "real
--   usage" — and the remainder is almost entirely US. Measured 2026-08-11 over
--   every is_test=false row ever written:
--
--       internal (a bypass account)   4,416
--       real     (a non-bypass user)     60      <-- 36 of them in August
--       unknown  (unattributable)     1,366
--
--   So the number Taylor would quote is masked a second way: not by fake sessions
--   any more, but by his own and Scott's. This column is the third bucket.
--
--   TAYLOR RULED 2026-08-11 (three buckets: real / internal / synthetic):
--     synthetic := is_test                     (063 — an eval or harness run)
--     internal  := NOT is_test AND is_internal (a bypass account — us, Scott,
--                                               friends-and-family testers)
--     real      := NOT is_test AND NOT is_internal
--
--   Deliberately a SECOND boolean rather than a rewrite of is_test into a single
--   traffic_class enum: is_test is a shared surface with live consumers
--   (token-usage.js readAllUsage, /api/admin/token-usage ?include_test=1, the
--   partial index below, the DEBUGGING.md cost queries, and the CONTRACT #229
--   unit test). Widening it in place would silently change every one of them.
--   Two orthogonal booleans give the three buckets and break nothing.
--
-- Why the value is PINNED AT INSERT (a trigger) and not derived at read time:
--   1. profiles.is_bypass is CURRENT state. Revoking someone's bypass six weeks
--      from now must not silently reclassify six weeks of billed history — a cost
--      record has to stay put. Pinning is the correct semantics, not a shortcut.
--   2. It needs no db.js change. db.listTokenUsage does `select('*')` (db.js:743),
--      so the column rides through to the reader on its own, and _writeTokenUsage
--      (db.js:627) never mentions it — the trigger fills it server-side. db.js is
--      claimed by another agent (AGENT-FLAG: fluency-drill-batch-265-268) and is
--      not touched by this migration.
--
-- Schema-choice notes (same additive posture as 069 `kind` / 072 `is_input`):
--   - boolean, NULLABLE, no default. NULL means UNATTRIBUTABLE, and that is a
--     real third state, not a missing value — see the backfill note below. It
--     must stay distinguishable from an explicit false ("attributed, and it was
--     an outside user"), because false is the number Taylor actually quotes.
--     AUDIT: for that reason no consumer may ever write `is_internal || false` or
--     coalesce it to false on read — that would launder 1,366 unknown rows into
--     the "real usage" figure, which is the exact class of bug #229 exists to fix.
--   - Synthetic rows (is_test = true) are left NULL on purpose. The axes are
--     orthogonal but the buckets are not: synthetic wins, so an eval row's
--     bypass status is meaningless and recording one would invite a reader to
--     double-count it as internal.
--   - No CHECK, no FK: the value is derived, not authored.
--   - No new GRANT needed — a new column inherits the table's grants, and
--     token_usage already holds them (063 predates the 2026-10-30 grant change
--     and was unaffected for the same reason).
--
-- ⚠ APPLY BEFORE THE READ-PATH CODE DEPLOYS. Unlike 072 this is NOT a
--   whole-batch-rejection risk — nothing writes is_internal from the app, so an
--   un-applied column cannot drop rows. The failure mode is quieter: the
--   dashboard's new "internal" filter would match nothing and every internal row
--   would keep reading as real usage, i.e. the bug would look fixed and not be.
-- =====================================================================

ALTER TABLE public.token_usage
  ADD COLUMN IF NOT EXISTS is_internal boolean;  -- true = bypass account (us); false = outside user; NULL = unattributable

COMMENT ON COLUMN public.token_usage.is_internal IS
  'Shared-todo #229: true when this call came from a bypass account (Taylor, Scott, '
  'friends-and-family testers), false when it came from an outside user, NULL when it '
  'could not be attributed to a profile. Pinned at INSERT by trg_token_usage_is_internal '
  'so revoking a bypass later does not reclassify billed history. Orthogonal to is_test '
  '(063): synthetic wins, so is_test=true rows are left NULL.';

-- ---------------------------------------------------------------------
-- Pin-at-insert trigger
-- ---------------------------------------------------------------------
-- Walks token_usage.session_id -> sessions.user_id -> profiles.is_bypass.
--
-- AUDIT: the lookup can legitimately miss, and every miss must land as NULL
-- rather than false. Three ways it misses, all observed in the real table:
--   (a) session_id IS NULL — non-chat endpoints fire without one (db.js:621).
--   (b) no sessions row yet — token_usage has no FK to sessions (db.js:621), so
--       a usage row can be written before/without its session row.
--   (c) sessions.user_id IS NULL — every pre-auth May 2026 session. This is the
--       bulk of the 1,366 unknowns and is historical, not ongoing: June had 58,
--       July 14, August 0.
--
-- AUDIT: this runs inside the INSERT of a fire-and-forget writer
-- (token-usage.js recordTokenUsage). A raise here would abort the usage insert.
-- It cannot raise on a miss — SELECT INTO simply leaves the variable NULL — but
-- do not add a validation RAISE to this function later: losing a cost row to
-- protect an attribution flag is the wrong trade, and the caller swallows the
-- error to a log line so the loss would be silent.
CREATE OR REPLACE FUNCTION public.token_usage_set_is_internal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  -- Synthetic wins: an eval row's bypass status is meaningless. Leave it NULL.
  IF NEW.is_test IS TRUE THEN
    NEW.is_internal := NULL;
    RETURN NEW;
  END IF;

  -- Respect an explicitly supplied value so a backfill or a correction can set
  -- it directly. Nothing in the app sends this column today.
  IF NEW.is_internal IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.session_id IS NULL THEN
    RETURN NEW;  -- case (a) — stays NULL
  END IF;

  SELECT p.is_bypass
    INTO NEW.is_internal
    FROM public.sessions s
    JOIN public.profiles p ON p.user_id = s.user_id
   WHERE s.session_id = NEW.session_id
   LIMIT 1;   -- sessions.session_id is unique; LIMIT 1 is belt-and-braces so a
              -- duplicate could never turn this into a multi-row INTO error and
              -- abort a cost insert.

  RETURN NEW;  -- cases (b)/(c) leave it NULL via the no-rows SELECT INTO
END;
$$;

DROP TRIGGER IF EXISTS trg_token_usage_is_internal ON public.token_usage;
CREATE TRIGGER trg_token_usage_is_internal
  BEFORE INSERT ON public.token_usage
  FOR EACH ROW
  EXECUTE FUNCTION public.token_usage_set_is_internal();

-- ---------------------------------------------------------------------
-- Backfill — step 1: two stray prefixes 063 never covered
-- ---------------------------------------------------------------------
-- 063 backfilled only rs-* and test-*. Auditing the remaining is_test=false
-- prefixes on 2026-08-11 turned up four more, two of which the session-join
-- below resolves on its own (ws-* and probe-v2-* have real session rows) and
-- two of which do not — they have no attributable session at all, so without
-- an explicit ruling they would sit in `unknown` forever. Taylor ruled both:
--
--   token-test-*  13 rows, May 12-13, ~22k input — his own token-usage smoke
--                 test. SYNTHETIC, same call as rs-/test- in 063.
--   demo-*        72 rows, Jun 24 - Jul 15, ~178k input — sales/prospect demos
--                 Taylor drove by hand. Real, billed Anthropic spend, so NOT
--                 synthetic: dropping them would understate a bill actually
--                 paid. But not an outside user either. INTERNAL.
--
-- ORDER MATTERS: token-test-* is marked is_test FIRST so the is_internal
-- backfill below (which filters on is_test = false) correctly skips it and
-- leaves it NULL, matching the synthetic-wins rule in the header.
UPDATE public.token_usage
   SET is_test = true
 WHERE session_id LIKE 'token-test%'
   AND is_test = false;

-- ---------------------------------------------------------------------
-- Backfill — step 2: attribute history via the session join
-- ---------------------------------------------------------------------
-- Same lookup as the trigger, applied to history. Rows that do not match stay
-- NULL — that is the unknown bucket, and it is the honest answer for them.
UPDATE public.token_usage tu
   SET is_internal = p.is_bypass
  FROM public.sessions s
  JOIN public.profiles p ON p.user_id = s.user_id
 WHERE s.session_id = tu.session_id
   AND tu.is_test = false
   AND tu.is_internal IS NULL;

-- ---------------------------------------------------------------------
-- Backfill — step 3: demo-* by ruling, not by lookup
-- ---------------------------------------------------------------------
-- Runs AFTER step 2 and only fills rows step 2 could not, so a demo session
-- that DOES turn out to have a profile keeps its looked-up value rather than
-- this blanket one.
-- AUDIT: this is the one hand-ruled value in the table — every other row's
-- is_internal is derived. It is safe to hardcode only because the prefix is
-- retired: nothing mints demo-* ids any more, so the predicate cannot start
-- matching new traffic later. If demo-* is ever revived, this migration's
-- assumption goes stale silently and the new rows inherit a ruling made about
-- different traffic.
UPDATE public.token_usage
   SET is_internal = true
 WHERE session_id LIKE 'demo-%'
   AND is_test = false
   AND is_internal IS NULL;

-- Expected shape after all three steps, from the 2026-08-11 measurement:
--   is_test = true                        3,007  (2,994 rs-/test- + 13 token-test-)
--   is_test = false, is_internal = true   4,488  (4,416 attributed + 72 demo-)
--   is_test = false, is_internal = false     60  <-- the real outside-user figure
--   is_test = false, is_internal IS NULL  1,281  (mostly pre-auth May sessions)

-- No new partial index. token_usage is ~9k rows and 063 already added
-- token_usage_real_created_at_idx (created_at) WHERE is_test = false, which the
-- dashboard's full read uses; a second partial index would be noise at this
-- size. Revisit if the table passes ~100k rows or the dashboard starts
-- filtering in SQL rather than in JS (token-usage.js readAllUsage:318 reads the
-- whole table and filters in memory today).
