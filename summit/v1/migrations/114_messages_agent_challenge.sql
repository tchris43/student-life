-- ============================================================================
-- 114 — interview messages can be saved
-- ============================================================================
--
-- IN ONE LINE: messages.agent gains 'challenge', the label challenge mode writes on
-- every interview message (lib/probe/modes/challenge/index.js transcriptLabel).
--
-- STATUS: NOT APPLIED. Written 2026-10-27, found by the blast-radius pass on the
-- challenge build. Apply to staging AND production BEFORE CHALLENGE_MODE_ENABLED is
-- turned on anywhere: without it the CHECK rejects every interview message, the
-- write is fire-and-forget, and the interview has no transcript — the failure that
-- has silently lost transcripts three times (migrations 033, 047, 101's header).
-- db.js PERSIST_AGENT_LABELS gained 'challenge' in the SAME commit, so the boot
-- drift check (checkAgentLabelDrift) shouts until this is applied.
--
-- The list below is 101's list plus 'challenge'. If the live constraint has been
-- widened since 101, run messages_agent_check_def() first and merge.
-- ============================================================================

ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_agent_check;
ALTER TABLE messages ADD CONSTRAINT messages_agent_check CHECK (
  agent IS NULL OR agent = ANY (ARRAY[
    'agent1', 'agent2', 'agent3', 'agent4',
    'prober', 'scorer',
    'agent1_why_summit', 'agent2_why_summit', 'agent3_why_summit',
    'master_intake', 'master_architect',
    'fluency_drill',
    'gapfinder', 'pretest',
    'probe_intake', 'probe_architect',
    'challenge'
  ])
);
