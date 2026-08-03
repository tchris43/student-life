-- 065_messages_agent_agent4.sql
--
-- Widen messages_agent_check to permit 'agent4'.
--
-- WHY: the learner's answer to the closing TRANSFER PROBLEM — the capstone of a
-- session, the one unaided attempt the whole session builds toward — was never
-- written to `messages` at all. `server.js` carried an explicit
-- `TODO(test-debt)` saying so: the answer is handed to A4 as `applicationResponse`,
-- scored, and then dropped, on the reasoning that "the score row is the canonical
-- record."
--
-- The cost showed up live 2026-08-03 (session c2f6dadf, Taylor as learner). He
-- answered the transfer problem at 20:03 (the `score` call is in token_usage), then
-- asked "how did I do in the final problem?" at 20:04 and was told:
--   "You haven't answered it yet — your last message was the question, not your attempt."
-- The agent was reading the transcript, and the transcript genuinely did not contain
-- his answer. So Summit confidently contradicted the learner about their own work,
-- and the learner can never re-read the single most important thing they wrote.
--
-- THE LABEL: A4 is the scorer for a teaching session's close. 'scorer' is already
-- taken by the PROBE scorer, and collapsing the two would make the probe-vs-session
-- analytics split (the reason #185 added 'gapfinder'/'pretest') lie. So: 'agent4',
-- matching the agent1/agent2/agent3 convention already in the allowlist.
--
-- ⚠ MUST SHIP IN THE SAME COMMIT as the `PERSIST_AGENT_LABELS` addition in db.js.
-- A persist label the constraint rejects is dropped SILENTLY — recordChatExchange is
-- fire-and-forget, so the INSERT fails with Postgres 23514, gets swallowed to a
-- [PERSIST-FAILURE] log, and `message_count` keeps climbing as if nothing happened.
-- That exact drift has cost transcripts THREE times (migrations 033, 047, and the
-- #185 near-miss). `checkAgentLabelDrift()` shouts at boot if this migration has not
-- been applied, but the shout is a backstop, not the guarantee — apply this first.
--
-- Verify after applying:
--   ALLOW_LIVE_TESTS=1 node tests/live_messages_agent_constraint.js

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_agent_check;
ALTER TABLE public.messages ADD CONSTRAINT messages_agent_check
  CHECK (
    agent IS NULL OR agent IN (
      'agent1', 'agent2', 'agent3',
      'agent4',                                   -- NEW (065): session-close scoring turn
      'prober', 'scorer',
      'agent1_why_summit', 'agent2_why_summit', 'agent3_why_summit',
      'master_intake', 'master_architect',
      'fluency_drill',
      'gapfinder', 'pretest'
    )
  );

COMMENT ON CONSTRAINT messages_agent_check ON public.messages IS
  'Allowlist of agent labels the persist paths may write. MUST stay in sync with db.js PERSIST_AGENT_LABELS — a label in code but not here is dropped silently (fire-and-forget insert), which has caused transcript loss 3x. Widen here and in PERSIST_AGENT_LABELS in the same commit.';
