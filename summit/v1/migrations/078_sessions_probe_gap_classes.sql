-- =====================================================================
-- 078 — sessions.probe_gap_classes: term gaps vs concept gaps, persisted
-- =====================================================================
-- Context (2026-08-13). `gap_classes` has been in EMIT_REPORTS_TOOL since July
-- (concept | term | polish) and was believed DORMANT — lib/probe-v2.js said so
-- in a comment: "DORMANT until Scott's scorer prompt emits it". That was WRONG.
-- Measured on session probe-v2-a570a9ad with the PUBLISHED agent_scorer.md,
-- which never mentions the field: the Scorer emitted all 9 entries unprompted,
-- off the tool schema's description alone, and classed the one principle that
-- deserved it — P8, "described the symptom but could not name it" — as `term`
-- while every other principle came back `concept`.
--
-- So the judgment has been happening on every scored probe and being thrown
-- away. Today the value is handed to the onScored hook in memory and reaches a
-- durable home ONLY for project-bound probes (it becomes a line in the
-- learner_diagnostic memory the Architect reads). A standalone scan — Taylor's,
-- and every scan a prof would run — has projectId = null, so the hook no-ops and
-- the classification is dropped on the floor.
--
-- Why it matters to the learner: a term gap and a concept gap are different
-- products. A concept gap earns a unit in the course the Architect builds. A
-- term gap earns a drill — the learner already owns the reasoning and is missing
-- a word. Without this column they are indistinguishable downstream, so a
-- learner who explained overlapping subproblems in their own words gets taught
-- overlapping subproblems.
--
-- Schema-choice notes:
--   - jsonb, NULLABLE, no default, no backfill. NULL = scored before this
--     shipped, or a Scorer run that emitted nothing. Readers treat NULL and an
--     empty array identically: no classification is asserted. Additive posture,
--     same as 069/072/076.
--   - Shape: [{"principle_id":"P8","class":"term"}] — exactly what the tool
--     emits, unenriched. The onScored hook's label-joining is for the memory
--     line and is deliberately NOT persisted here: labels live in the payload
--     and joining them at write time would freeze a copy that silently goes
--     stale if the material is re-decomposed.
--   - No CHECK constraint. The tool's input_schema already enums `class`, and a
--     rejected value on this path would fail the WHOLE persistProbeReports
--     update — costing the learner their entire report to protect a routing
--     tag. Same reasoning as 077's provider column: a wrong value here should be
--     visibly wrong, never a silently lost report.
--   - No new GRANT: service_role already holds the sessions grants and a new
--     column inherits the table's. The consenting_* research views are
--     SELECT s.*, so Scott's dataset picks this up with no view change.
--
-- ⚠ APPLY BEFORE THE CODE DEPLOYS — this one is not fail-soft.
--   persistProbeReports sends every column in ONE update and THROWS on error.
--   Without the column, PostgREST rejects the entire update, which means the
--   student report, the prof report, the principle scores and the phase flip all
--   fail together and the learner is told results are delayed. This is the
--   033/047/065/066/069 silent-row-drop shape, except loud and total.
-- =====================================================================

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_gap_classes jsonb;  -- [{principle_id, class}] — concept|term|polish (078)

COMMENT ON COLUMN public.sessions.probe_gap_classes IS
  'Per-probed-principle gap CLASS from the Scorer''s gap_classes: ''concept'' '
  '(understanding missing — teach it in the arc), ''term'' (reasoning produced '
  'in the learner''s own words, vocabulary missing — route to drilling, never '
  'to the syllabus), ''polish'' (word held but thin). Shape '
  '[{"principle_id","class"}], exactly as emitted. NULL = scored before '
  'migration 078, or the Scorer emitted none.';
