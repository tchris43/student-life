-- ============================================================================
-- 112 — a graded session keeps its evidence record
-- ============================================================================
--
-- IN ONE LINE: sessions.evidence holds the shared evidence record a mode's grader
-- returns (ruling #136's envelope), so the report, the class view and the project
-- seeder read one shape whatever mode produced it.
--
-- STATUS: NOT APPLIED. Written 2026-10-27 (CM-08, ruling #163). Apply to staging
-- AND production. Order does not matter for existing modes: db.persistProbeReports
-- writes this column ONLY when a grader returned evidence, so Gap-Finder's writes
-- never name it. Challenge grading (CM-09b) needs it applied first.
--
-- WHY A COLUMN (ruling #163): read with the session by every consumer, one
-- migration, no join. Its own table only if a reader ever needs it apart.
--
-- NO CHECK, on purpose: the envelope is checked in code (lib/probe/evidence.js,
-- the only writer's gate) — a CHECK would be a second copy of the four statuses.
-- No GRANT needed: a new column on an existing table inherits its grants.
-- ============================================================================

alter table public.sessions add column if not exists evidence jsonb;

comment on column public.sessions.evidence is
  'Shared evidence record from the mode''s grader (ruling #136, CM-08): { mode, items: [{ status, lane, kind, label, said?, extras? }] }. NULL = not graded, or a mode that returns none.';
