-- =====================================================================
-- 085 — projects.pending_recarve_requests: defects waiting for the Decomposer
-- =====================================================================
-- IN ONE LINE: when Agent 3 reports mid-session that a principle's element set is
-- carved wrong, park the re-carve request here so the Decomposer fixes the set
-- before the NEXT session, rather than the observation dying with the close.
--
-- CONTEXT (#276 item 6, spec on #277). A3 surfaces an element-decomposition defect
-- live — a step boundary cut in the wrong place, a step the learner had to make
-- that is not in the set, one step split into two. It rides to Agent 2 with the
-- close, and Agent 2 routes it UPWARD to the Decomposer's re-carve path.
--
-- The routing itself is lib/element-defect-routing.js and is already built and
-- tested. This is the parking space between "the close reported it" and "a later
-- carve acts on it" — without it the defect is observed, correctly refused a
-- mid-session repair, and then forgotten, which is strictly worse than not
-- noticing.
--
-- WHY IT IS NOT REPAIRED WHERE IT IS FOUND, restated because the column exists
-- entirely because of it: the substrate invariant is that A3 and A4 count against
-- ONE fixed set, authored once, re-grained by no one. A3 re-cutting its own
-- denominator mid-session would change what k/n means halfway through, and Agent 4
-- would score the back half of a session against a different set than the front.
--
-- WHY ON `projects` AND NOT ON `sessions`
--   The defect is about the CARVE, which is project-scoped and outlives any
--   session. Two sessions can independently report the same bad node, and both
--   should collapse onto one pending request — a per-session column would give the
--   Decomposer two identical asks and spend the re-carve attempt cap twice on the
--   same work.
--
-- SHAPE
--   [{ unitId, kind, note, missing, why, requestedAt, attempts }]
--   `missing` / `why` are the flag shape lib/scoped-recarve.js already takes, so
--   consuming a row is a handoff rather than a translation. `attempts` is carried
--   here rather than counted at call time because the cap has to survive a process
--   restart — a bounded retry that resets on every deploy is not bounded.
--
-- SCHEMA-CHOICE NOTES
--   - jsonb, NULLABLE, no default, no backfill. NULL and [] both mean "nothing
--     pending", and every existing project is already correct.
--   - NO CHECK constraints. A malformed request should be visibly wrong in a query,
--     never a rejected write on the close path — the close is the learner finishing
--     a session, and nothing about a diagnostic note may endanger it.
--   - No new GRANT: service_role already holds the projects grants and a new column
--     inherits them.
--
-- FAIL-SOFT — deploys in either order relative to the code. The writer swallows its
-- own errors, so a missing column costs the defect report and never the close.
--   ⚠ But apply it: without the column every reported defect is silently discarded,
--   which is the exact failure this item exists to end.
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS pending_recarve_requests jsonb;  -- [{unitId,kind,note,missing,why,requestedAt,attempts}] (085)

COMMENT ON COLUMN public.projects.pending_recarve_requests IS
  'Element-decomposition defects Agent 3 reported in session, parked for the Decomposer''s '
  're-carve path (#276 item 6, migration 085). Project-scoped on purpose: the defect is about '
  'the CARVE, which outlives any session, so two sessions reporting the same bad node collapse '
  'onto one request instead of spending the re-carve attempt cap twice. Entries carry the '
  '{missing, why} shape lib/scoped-recarve.js takes. NULL or [] = nothing pending.';
