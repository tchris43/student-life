-- =====================================================================
-- 097 - fluency: a cumulative-session rep records WHICH span it covered
-- =====================================================================
-- IN ONE LINE: the session rung climbs 1-2, 1-3, ... 1-6, and a rep row cannot
-- currently say which of those the learner actually produced - so the span has
-- to be guessed by counting, and counting advances a learner who merely
-- REPEATED a span they had already cleared.
--
-- WHY IT MATTERS (shared-todo #324, Scott 2026-08-25)
-- Scott's Ruling 1: "accrete 1-2, then 1-3, ... through 1-6. NOT a single
-- 0-to-all-6 jump." Ruling 2: a step advances on ONE clean unaided recitation of
-- THE CURRENT SPAN. Both rulings are about a specific span, and nothing in
-- fluency_reps names one. Migration 094 added `level` (leaf|movement|session)
-- and `scope_id`, which is enough to say a session production HAPPENED - not
-- enough to say what it covered.
--
-- THE ALTERNATIVE, AND WHY IT WAS REJECTED
-- The span is derivable without a column: span_end = 2 + (count of clean unaided
-- session reps). That is correct for a learner who only ever moves forward, and
-- WRONG the first time someone re-runs a span for practice - a second clean
-- production of 1-3 would read as clearing 1-4, and the ladder would offer 1-5
-- against material never recited whole. That is the same class of error as
-- migration 094's rejected "key the session rep on its first trunk": a row that
-- does not lie, versus a number inferred from rows that cannot support it.
--
-- SCHEMA CHOICES, following the 094 precedents deliberately
--   NO CHECK constraint, and no FK. Same reason as 083/093/094: a bad value must
--     be visibly wrong in a query, never a silently rejected write on the drill's
--     hot path. Transcript loss from a rejected CHECK has cost us three times
--     (033, 047).
--   NULLABLE, and NULL is the normal case. Only level='session' carries a span;
--     a leaf or movement rep has nothing to put here, and backfilling history
--     would assert a span those writers never knew about (046/069 precedent).
--   NO new index. The escalation engine reads a scope's session reps through
--     094's fluency_reps_scope_level_idx (scope_id, level, created_at) and then
--     takes the max span in memory - a handful of rows per learner per scope.
--
-- WHAT DOES NOT MOVE
-- Every existing reader. computeRetention folds created_at/outcome/
-- assistance_level; computeAutomaticity reads fluency_speed_items. Neither has
-- ever seen this column and neither is touched. Leaf strength math filters
-- .in('node_id', ids), and a session row is node-less by construction, so it
-- stays invisible there exactly as 094 arranged.
--
-- GRANTs: none needed. fluency_reps already has them and new columns inherit
-- (project_supabase_data_api_grant_change applies to NEW TABLES only).
-- =====================================================================

ALTER TABLE public.fluency_reps
  ADD COLUMN IF NOT EXISTS span_end integer;   -- 2..N on level='session'; NULL elsewhere

COMMENT ON COLUMN public.fluency_reps.span_end IS
  'Which cumulative span this production covered (shared-todo #324): the END movement '
  'number, so 3 means the learner recited movements 1-3. Load-bearing ONLY at '
  'level=''session''; NULL at every other grain and on all history. Stored rather than '
  'counted because counting clean session reps advances a learner who merely repeated a '
  'span they had already cleared.';
