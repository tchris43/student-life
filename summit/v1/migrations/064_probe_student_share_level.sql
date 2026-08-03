-- 064_probe_student_share_level.sql
--
-- Student opt-in for professor visibility of probe results.
--
-- WHY: until now the professor's view of a probe session was gated ONLY by
-- `sessions.disclosed_mode` — the level the student was TOLD about at probe
-- start. That is a notice, not a choice: the student could not decline, and
-- could not change their mind afterward. For the BYU pilot posture (a free
-- consumer tool students use voluntarily, NOT an institutional deployment)
-- "results are shared with the professor only by student opt-in" needs to be a
-- claim backed by enforced code, not a sentence in a policy.
--
-- Taylor ruled 2026-08-03; see notes/specs/probe_scoring_report_spec.md
-- § Consent, which REPLACES a never-built signup-consent criterion.
--
-- THE CONTRACT:
--   Completion is ALWAYS visible to the professor (the floor, not a choice).
--   Anything above it — anonymous class trends, named per-student gaps —
--   requires this column.
--
--   effective visibility = min(material's CURRENT report_mode,
--                              max('completion', student_share_level))
--
-- WHY A LEVEL AND NOT A BOOLEAN: if the student's "yes" were stored as a bool
-- meaning "whatever the prof configured," a professor later raising their level
-- from aggregate_gaps to named_gaps would SILENTLY escalate every student who
-- already said yes — they agreed to anonymous and end up named, without being
-- asked. Storing the concrete level in effect at the moment they answered means
-- a later prof bump cannot move them; they stay put until they choose to raise
-- it themselves (spec § Consent).
--
-- NULL = never answered (or a session predating this change) = completion only.
-- Silence is not agreement, so the safe default needs no backfill and no
-- DEFAULT clause. NOTE this makes some sessions currently visible to professors
-- go quiet — a deliberate behavior change on live data. Whether to backfill
-- existing `disclosed_mode` as the stored choice is OPEN (spec § Non-spec
-- follow-up); this migration deliberately does NOT decide it.
--
-- RELATIONSHIP TO disclosed_mode: unchanged. It stays written once at probe
-- start and never updated — but it is no longer the visibility gate, only
-- provenance (what the student was told). This column is mutable by the
-- student, up or down, at any time.

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS student_share_level text;

-- Mirrors sessions_disclosed_mode_check (migration 030) — without it this would be
-- the only column on the ladder whose legal values live solely in the app whitelist,
-- and an off-ladder value (a direct SQL write, a future backfill, a case mismatch
-- like 'NAMED_GAPS') reads as ordinal 0 in shapeProfReport and SILENTLY drops that
-- student to completion-only with no error anywhere. Safe direction, invisible
-- failure. 'none' is deliberately NOT legal: completion is the floor, applied in
-- shapeProfReport, so opting out entirely is not representable here.
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_student_share_level_check;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_student_share_level_check
  CHECK (student_share_level IS NULL OR student_share_level IN ('completion', 'aggregate_gaps', 'named_gaps'));

COMMENT ON COLUMN public.sessions.student_share_level IS
  'The student''s OWN current choice of how much the professor may see: null (never answered -> completion only) | completion | aggregate_gaps | named_gaps. Stored as a concrete level, never a boolean, so a later report_mode bump cannot silently escalate an existing yes. Mutable by the student in both directions. Distinct from disclosed_mode, which is write-once provenance of what they were TOLD. Effective visibility = min(material report_mode, max(completion, this)).';

-- Existing table -> the Data API grants already cover new columns (no explicit
-- GRANT needed; see project_supabase_data_api_grant_change memory, which applies
-- to new TABLES only).
