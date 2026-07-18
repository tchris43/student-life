-- =====================================================================
-- Migration 049 — widen sessions.phase CHECK for the fluency-drill session type
-- Date: 2026-07-17
-- Author: Taylor (decision) / Claude (SQL drafting)
-- =====================================================================
-- Why:
--   SECOND cause of Fluency drill transcripts not persisting (todo #134).
--   Migration 047 fixed the FIRST cause (messages.agent CHECK rejected the
--   'fluency_drill' label). But drill transcripts STILL could not persist:
--
--   A drill mints its OWN session_id (crypto.randomUUID(), client-side in
--   public/fluency/drill.html) and never pre-creates a `sessions` row. So the
--   first persist falls through to _writeExchange's fallback INSERT (db.js ~78),
--   which does NOT set user_id. But sessions.user_id is NOT NULL (FK ->
--   auth.users) — so that INSERT throws (Postgres 23502), and because
--   recordChatExchange is fire-and-forget the failure is logged [PERSIST-FAILURE]
--   and swallowed. Net effect: every drill persisted ZERO transcript rows (same
--   silent-loss shape as 033 / 047).
--
--   Fix (code side): the drill now mints its own session row up front via
--   db.mintFluencyDrillSession({ sessionId, userId }), mirroring
--   mintProbeV2Session — user_id set, phase = 'fluency_drill'. A drill is not an
--   intake/loop/probe session, so it needs its own phase value; that value also
--   lets listMySessions filter drill sessions out of the learner's history
--   (a drill is a consolidation rep, not a learning session).
--
--   This migration is the DB half: sessions_phase_check must permit the new
--   'fluency_drill' phase or the mint INSERT is rejected — re-creating the exact
--   silent-loss it is meant to fix.
--
-- Fix:
--   Add 'fluency_drill' to the sessions.phase allowlist. Strict superset of the
--   existing set.
--
-- Safety: additive (every previously-valid phase stays valid). Idempotent /
--   re-runnable (DROP IF EXISTS + re-ADD). No data backfill — already-dropped
--   drill transcripts are gone (fire-and-forget has no retry queue). Going
--   forward, new drill sessions persist normally.
--
-- ⚠ Drift note: unlike the messages.agent CHECK (guarded at boot by
--   db.checkAgentLabelDrift via the migration-048 RPC), the sessions.phase CHECK
--   has NO code-side tripwire yet. A future phase added in code but not here
--   would silently drop rows the same way. Follow-up logged (todo #134 notes):
--   extend the drift guard to the phase CHECK, or add a live-DB regression test.
--
-- Apply via Supabase Dashboard SQL Editor (or MCP apply_migration where write
-- access is available).
-- =====================================================================

ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_phase_check;

ALTER TABLE public.sessions ADD CONSTRAINT sessions_phase_check
  CHECK (phase = ANY (ARRAY[
    'intake'::text, 'loop'::text, 'awaiting_close_response'::text, 'closed'::text,
    'design'::text, 'design_architect'::text, 'design_closed'::text,
    'probe_intake'::text, 'probe_triage'::text, 'probe_report'::text,
    'taste_loop'::text, 'taste_closed'::text, 'awaiting_conversion'::text,
    'probe_v2_active'::text, 'probe_v2_scoring'::text, 'probe_v2_report'::text,
    'probe_v2_incomplete'::text,
    'fluency_drill'::text
  ]));
