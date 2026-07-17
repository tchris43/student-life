-- =====================================================================
-- Migration 047 — widen messages.agent CHECK for design-session + fluency labels
-- Date: 2026-07-17
-- Author: Taylor (decision) / Claude (SQL drafting)
-- =====================================================================
-- Why:
--   Same schema<->code drift as migration 033, three new persist paths:
--     - lib/curriculum-designer.js persistDesignExchange (line ~407) tags each
--       design-session turn agent='master_intake' or 'master_architect'
--     - lib/fluency-drill.js persistDrillExchange (line ~406) tags each drill
--       turn agent='fluency_drill'
--   messages_agent_check (post-033) permitted only agent1/2/3, prober, scorer,
--   *_why_summit (+ NULL) — so all three labels were REJECTED (Postgres 23514).
--   Because recordChatExchange (db.js) is fire-and-forget, the rejected INSERT
--   was logged [PERSIST-FAILURE] and swallowed, while the SEPARATE session-row
--   message_count bump committed. Net effect (identical to the 2026-06-17 probe
--   outage):
--     - every Master-Intake + Master-Architect design session persisted ZERO
--       rows into `messages` (message_count still climbing) — all design-session
--       research transcripts silently lost, unrecoverable
--     - every Fluency drill session persisted ZERO transcript rows likewise
--   Found 2026-07-17 when a design-session transcript could not be retrieved
--   for review (session 6be0d6a8..., message_count=10, 0 message rows).
--
-- Fix:
--   Add the three missing labels to the allowlist. Superset of the 033 set.
--
-- Safety: additive (strict superset of the old allowlist — every previously-
--   valid row stays valid). Idempotent / re-runnable. No data backfill: the
--   already-dropped transcripts are gone (fire-and-forget has no retry queue).
--   Going forward, new design + fluency sessions persist normally.
--
-- Regression guard: tests/live_messages_agent_constraint.js (live DB tier,
--   ALLOW_LIVE_TESTS=1, NOT in the deploy gate — the gate mocks the DB and
--   cannot see schema drift). Its AGENT_LABELS list is updated in the same
--   commit to include these three; keep it in sync with the CHECK below and
--   the persist call sites.
--
-- Apply via Supabase Dashboard SQL Editor (or MCP apply_migration where write
-- access is available).
-- =====================================================================

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_agent_check;

ALTER TABLE public.messages ADD CONSTRAINT messages_agent_check
  CHECK (agent IS NULL OR agent IN (
    'agent1', 'agent2', 'agent3',
    'prober', 'scorer',
    'agent1_why_summit', 'agent2_why_summit', 'agent3_why_summit',
    'master_intake', 'master_architect',
    'fluency_drill'
  ));
