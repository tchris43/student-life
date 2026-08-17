-- =====================================================================
-- 080 — sessions.probe_cards: the misconception cards for a scored probe
-- =====================================================================
-- Context (2026-08-17). A probe already produces, per principle, the learner's
-- wrong belief in the Scorer's words (`probe_principle_gaps`). A CARD is that
-- belief plus somewhere to take it: one problem, chosen by the matcher from a
-- HUMAN-AUTHORED per-principle list (lib/misconception-catalog.js), plus one
-- sentence connecting the belief to what will go wrong there.
--
-- Why persist rather than compute on read:
--   - The matcher is a model call. Recomputing on every report view would charge
--     for the same answer repeatedly and, worse, could return a DIFFERENT problem
--     on a reload — the learner would watch their own diagnosis change.
--   - `match_status` on each card is the measurement. no_match tells us the
--     catalog is thin on that principle; invented_id tells us the matcher tried to
--     name a problem outside the authored set. Both are only trendable if stored.
--
-- Schema-choice notes:
--   - jsonb, NULLABLE, no default, no backfill. NULL = scored before this shipped,
--     or the flag was off, or the scan produced no card. Readers treat NULL and []
--     identically: no cards to show. Additive posture, same as 069/072/076/078.
--   - Shape: [{principle_id, principle, belief, score, problem|null, connection|null,
--     match_status}]. `problem` is {id,title,url} copied from the catalog at write
--     time. Copied deliberately, unlike 078's labels: a card is a claim made to a
--     learner on a date, and re-editing the catalog later must not silently rewrite
--     what they were shown.
--   - No CHECK constraint on match_status. A wrong value should be visibly wrong in
--     a report, never a failed write — same reasoning as 075/078/079.
--   - No new GRANT: service_role already holds the sessions grants and a new column
--     inherits the table's. The consenting_* research views are SELECT s.*, so the
--     cards join Scott's dataset with no view change.
--
-- FAIL-SOFT — this can deploy in either order relative to the code. Cards are
-- written by persistProbeCards in a SEPARATE update that runs AFTER
-- persistProbeReports has already committed the reports, and it swallows its own
-- errors. If the column is missing, the write fails, is logged, and the learner
-- still gets their full report. This is deliberately NOT the 078 shape, where a
-- missing column took the whole report down with it.
-- =====================================================================

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_cards jsonb;  -- [{principle_id, belief, problem, connection, match_status}] (080)

COMMENT ON COLUMN public.sessions.probe_cards IS
  'Misconception cards for this scored probe: the learner''s wrong belief (the '
  'Scorer''s words, unchanged) plus a problem chosen by the matcher from the '
  'human-authored catalog, plus one connecting sentence. problem is NULL when '
  'nothing was authored for that principle (match_status=no_coverage), when no '
  'authored problem fit the belief (no_match), when the matcher named a problem '
  'outside the closed set (invented_id), or when the matcher errored '
  '(matcher_error). Principles that returned ABSENCE rather than a wrong belief '
  'get no card at all. NULL = scored before migration 080, or cards disabled.';
