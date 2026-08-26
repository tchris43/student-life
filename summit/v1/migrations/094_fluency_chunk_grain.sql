-- =====================================================================
-- 094 - fluency chunk grain: a rep learns WHAT SIZE thing was produced
-- =====================================================================
-- IN ONE LINE: a rep row cannot currently tell "recalled one leaf" apart from
-- "recited a whole movement", so this adds the column that says which - plus
-- the two columns a rung above a leaf needs in order to be storable at all.
--
-- WHY IT MATTERS (shared-todo #326, Scott 2026-08-25)
-- The escalation engine (#324) climbs three rungs: leaf -> movement ->
-- cumulative session. Strength scores, queue position and consolidation curves
-- all read these two tables. With no grain column a movement recitation lands
-- looking exactly like a leaf rep and inflates that leaf's retention. Scott's
-- wrong-case is the 7/3 run: 63 rows for ~10 productions, the same sentence
-- re-emitted as versions 1-6, latency null throughout.
--
-- WHAT THIS ADDS
--   fluency_reps         + level, + scope_id, node_id now nullable
--   fluency_speed_items  + level, + scope_id, node_id now nullable
--   two indexes: a dedupe guard for node-less rows, and a scope+grain read path
--
-- WHY node_id HAD TO BECOME NULLABLE
-- A leaf rep points at its leaf; a movement rep points at its trunk. Both are
-- real rows in fluency_nodes. A CUMULATIVE SESSION production points at nothing
-- - it spans every trunk, every trunk is a root, and there is no node above
-- them. So it could not be written down at all. Three ways out, one honest:
--   mint a synthetic session-root node -> pollutes every leaf/trunk count;
--   key the session rep on its first trunk -> the row lies about what was said;
--   NULL node_id, carry scope_id instead -> chosen.
-- [ASSUMED] from Scott's rung list, not a sentence of his: a cumulative-session
-- rung has to be recordable, and the other two options corrupt data to do it.
--
-- WHAT DOES NOT MOVE
-- Leaf strength math. getFluencyRepsByNodeIds filters `.in('node_id', ids)`, so
-- a NULL-node session row can never match a leaf query. Existing rows and
-- existing readers are untouched.
--
-- LATENCY [ASSUMED, from Scott's own words]
-- #326 asks for "latency captured"; #324 says movements are "timed passively
-- (latency captured, no speed pressure)". The deterministic drill passes
-- latencyMs: null on every rep today, on the reasoning that timing belongs to
-- the speed round - Scott's two sentences override that for the new grains. No
-- schema change needed (latency_ms already exists); the column comment now
-- records that NULL is a DEFECT above leaf grain, not the normal case.
--
-- THREE SCHEMA CHOICES, EACH WITH A REASON
--   NO CHECK on `level` (following 083/093). A bad value must be visibly wrong
--     in a query, never a silently rejected write on the drill's hot path.
--     Transcript loss from a rejected CHECK has cost us three times (033, 047).
--   NULL level = legacy leaf (following 046/069). Backfilling history to 'leaf'
--     would assert a grain those writers never knew about; readers default.
--   084's dedupe index is LEFT BIT-FOR-BIT ALONE. It keys (drill_session_id,
--     node_id, turn_index), and because NULLs are distinct in a unique index it
--     silently stops deduping the moment node_id is NULL. Rather than recreate
--     a live idempotency guard, a SECOND partial index below covers only the
--     node-less rows. The old one keeps protecting leaf and movement reps.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. the grain itself
-- ---------------------------------------------------------------------
ALTER TABLE public.fluency_reps
  ADD COLUMN IF NOT EXISTS level text;      -- 'leaf'|'movement'|'session'; NULL = legacy leaf

ALTER TABLE public.fluency_speed_items
  ADD COLUMN IF NOT EXISTS level text;      -- same enum; NULL = legacy leaf

COMMENT ON COLUMN public.fluency_reps.level IS
  'Which rung of the escalation produced this rep (shared-todo #326): leaf | movement | '
  'session. NULL means the row predates chunk-grain drilling and is read as a leaf. No CHECK '
  'on purpose -- a bad value must be queryable, not a dropped production.';

COMMENT ON COLUMN public.fluency_speed_items.level IS
  'Which rung this timed item measured (shared-todo #326): leaf | movement | session. NULL = '
  'legacy leaf. The leaf speed round and the timed whole-session production are the two ends '
  'Scott certifies on; movements are timed passively.';

-- ---------------------------------------------------------------------
-- 2. what a session-grain rep needs in order to exist
-- ---------------------------------------------------------------------
ALTER TABLE public.fluency_reps
  ADD COLUMN IF NOT EXISTS scope_id text;   -- required on level='session'; redundant but free below it

ALTER TABLE public.fluency_reps
  ALTER COLUMN node_id DROP NOT NULL;

ALTER TABLE public.fluency_speed_items
  ADD COLUMN IF NOT EXISTS scope_id text;

ALTER TABLE public.fluency_speed_items
  ALTER COLUMN node_id DROP NOT NULL;

COMMENT ON COLUMN public.fluency_reps.scope_id IS
  'The fluency scope this production belongs to. Load-bearing ONLY at level=''session'', where '
  'node_id is NULL because a cumulative production spans every trunk and no node represents it. '
  'Carried at the other grains too so one query can group a scope''s whole ledger.';

COMMENT ON COLUMN public.fluency_reps.node_id IS
  'The leaf (level=leaf) or trunk (level=movement) this rep is about. NULL ONLY at '
  'level=''session'' -- see migration 094. Leaf strength math filters on node_id, so a NULL row '
  'is invisible to it by construction.';

-- ---------------------------------------------------------------------
-- 3. TD14: one rep per real production, at the new grain too
-- ---------------------------------------------------------------------
-- 084's index cannot see these rows (node_id IS NULL, NULLs distinct). Same
-- guarantee, different key: a resent session-grain turn collapses onto its row.
CREATE UNIQUE INDEX IF NOT EXISTS fluency_reps_session_turn_dedupe_idx
  ON public.fluency_reps (drill_session_id, scope_id, turn_index)
  WHERE turn_index IS NOT NULL AND node_id IS NULL;

-- "the series for THIS scope at THIS grain" -- what the escalation engine reads
-- to decide whether a movement has opened or a span has advanced.
CREATE INDEX IF NOT EXISTS fluency_reps_scope_level_idx
  ON public.fluency_reps (scope_id, level, created_at)
  WHERE scope_id IS NOT NULL;

-- Migration 076-era GRANT rule (project_supabase_data_api_grant_change): only NEW
-- tables need grants. Both tables already have them and new columns inherit, so
-- there is deliberately nothing to grant here.
