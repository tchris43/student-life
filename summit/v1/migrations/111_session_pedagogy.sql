-- ============================================================================
-- 111 — a probe session remembers which pedagogy it started in
-- ============================================================================
--
-- IN ONE LINE: sessions.pedagogy is stamped once when a probe session is minted
-- or converted, and never updated, so a professor changing a material's mode
-- cannot switch a student's interviewer mid-scan.
--
-- STATUS: APPLIED to staging + production by Taylor, 2026-10-26 (CM-03). It went to BOTH
-- before the code that writes it deployed — mintProbeV2Session writes
-- this column on every mint, so code without the column fails every new probe.
--
-- WHY
--
-- Ruling #141 (Taylor, 2026-10-26): lock at creation, same shape as the
-- disclosed_mode lock (migration 064). A NULL is a row from before this lock and
-- reads as 'gapfinder' (db.js _sessionRowToMeta) — the only mode that existed.
--
-- NO DEFAULT, NO CHECK, on purpose: a default would backfill every tutoring
-- session too, and the valid names live in lib/probe/modes/index.js (MODES), not
-- here — a CHECK would be a second list to keep in step.
-- ============================================================================

alter table public.sessions add column if not exists pedagogy text;

comment on column public.sessions.pedagogy is
  'Probe pedagogy locked at mint (ruling #141): gapfinder | challenge. NULL = pre-lock row, read as gapfinder.';
