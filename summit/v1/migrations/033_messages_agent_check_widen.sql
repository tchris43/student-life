-- =====================================================================
-- Migration 033 — widen messages.agent CHECK for probe-v2 + why-summit labels
-- Date: 2026-06-17
-- Author: Taylor (decision) / Claude (SQL drafting)
-- =====================================================================
-- Why:
--   messages_agent_check only permitted agent IN ('agent1','agent2','agent3')
--   (+ NULL). The probe-v2 persist path
--   (lib/probe-chat.js persistProbeExchange -> db.recordChatExchange,
--   server.js:5218) tags each turn agent='prober', which the constraint
--   REJECTED (Postgres 23514). Because recordChatExchange is fire-and-forget,
--   the rejected INSERT was logged and swallowed while the session-row
--   message_count bump (a separate statement) committed. Net effect:
--     - every STANDALONE /start probe persisted ZERO rows into `messages`
--     - db.countProbeExchanges() (counts messages WHERE role='user') returned 0
--     - runScoringTrigger saw 0 <= MIN_EXCHANGES_TO_SCORE(5) -> 'incomplete'
--   So no standalone probe could EVER score, regardless of length. The one
--   bridge/first-session probe that scored 'complete' did so only because its
--   pre-conversion INTAKE turns (agent1/agent3 — allowed) populated >5 rows;
--   its post-conversion 'prober' turns silently failed the same way.
--   Found during the 2026-06-17 probe browser-smoke walkthrough.
--
-- Fix:
--   Widen the allowlist to the full set of agent labels the app's persist
--   paths can write. 'scorer' and the *_why_summit variants are included for
--   future-proofing: the current main /api/chat path maps why-summit turns to
--   'agent1'/'agent3' at persist time (server.js:2696), and the Scorer does not
--   persist to `messages` — but the constraint should never again silently
--   break a new persist path the way it broke probe-v2.
--
-- Safety: additive (the new CHECK is a strict superset of the old allowlist —
--   every previously-valid row stays valid). Idempotent / re-runnable. No data
--   backfill (the lost probe transcripts can't be recovered; affected sessions
--   stay 'incomplete', which is correct).
--
-- Regression guard: tests/live_messages_agent_constraint.js (live DB tier,
--   ALLOW_LIVE_TESTS=1, NOT in the deploy gate — the gate mocks the DB and
--   cannot see schema drift). Keep its AGENT_LABELS list in sync with the CHECK
--   below and the persist call sites.
--
-- Apply via Supabase Dashboard SQL Editor (MCP is read-only).
-- =====================================================================

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_agent_check;

ALTER TABLE public.messages ADD CONSTRAINT messages_agent_check
  CHECK (agent IS NULL OR agent IN (
    'agent1', 'agent2', 'agent3',
    'prober', 'scorer',
    'agent1_why_summit', 'agent2_why_summit', 'agent3_why_summit'
  ));
