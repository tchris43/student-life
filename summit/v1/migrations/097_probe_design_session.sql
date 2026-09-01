-- =====================================================================
-- 097 — the pre-probe design session (#344 item 4)
-- =====================================================================
-- IN ONE LINE: two CHECK constraints widened so a professor's probe design
-- session can be persisted at all.
--
-- WHY IT IS ONLY CHECKS: the session itself needs no new tables. It is a normal
-- `sessions` row keyed by `material_id` (that column already exists) carrying
-- normal `messages`. Everything structural is already there; the constraints are
-- the only thing that would reject the writes.
--
-- ==== THE DRIFT THIS FILE EXISTS TO NOT REPEAT ====
-- messages_agent_check has silently lost transcripts THREE times (migrations 033,
-- 047, and again later) because code started writing a new agent label and the
-- constraint rejected the insert on a path that swallows its own errors. The rule
-- in db.js is that PERSIST_AGENT_LABELS and this constraint move in the SAME
-- commit. They do here.
--
-- ==== A NAME COLLISION WORTH READING TWICE ====
-- `probe_intake` ALREADY EXISTS as a sessions.phase value — it belongs to the OLD
-- probe flow and has nothing to do with this. The new phases are deliberately
-- prefixed `probe_design_*` so they cannot be confused with it, and `probe_intake`
-- is added below as a messages.AGENT, which is a different column with a different
-- meaning. Two things named alike in two namespaces; neither is a mistake.
--
-- SAFE TO RE-RUN. Both statements drop the constraint first, and neither rewrites
-- a row: a widened CHECK is validated against existing rows only, and every
-- existing value is still permitted.

-- ---------------------------------------------------------------------
-- 1. sessions.phase — the three design-session phases.
--    probe_design_intake     Probe-Intake holds the conversation (door + budget)
--    probe_design_architect  Probe-Architect proposes the scan, professor confirms
--    probe_design_closed     confirmed and published; the session is history
-- ---------------------------------------------------------------------
ALTER TABLE sessions DROP CONSTRAINT IF EXISTS sessions_phase_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_phase_check CHECK (phase = ANY (ARRAY[
  'intake', 'loop', 'awaiting_close_response', 'closed',
  'design', 'design_architect', 'design_closed',
  'probe_intake', 'probe_triage', 'probe_report',
  'taste_loop', 'taste_closed', 'awaiting_conversion',
  'probe_v2_active', 'probe_v2_scoring', 'probe_v2_report', 'probe_v2_incomplete',
  'fluency_drill',
  -- #344 item 4
  'probe_design_intake', 'probe_design_architect', 'probe_design_closed'
]));

-- ---------------------------------------------------------------------
-- 2. messages.agent — the two new speakers.
--    Mirrors master_intake / master_architect on the project side, deliberately:
--    the probe design session is the same shape, and analytics that group by agent
--    should be able to compare them without a mapping table.
-- ---------------------------------------------------------------------
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_agent_check;
ALTER TABLE messages ADD CONSTRAINT messages_agent_check CHECK (
  agent IS NULL OR agent = ANY (ARRAY[
    'agent1', 'agent2', 'agent3', 'agent4',
    'prober', 'scorer',
    'agent1_why_summit', 'agent2_why_summit', 'agent3_why_summit',
    'master_intake', 'master_architect',
    'fluency_drill',
    'gapfinder', 'pretest',
    -- #344 item 4. NOTE: 'probe_intake' here is an AGENT; the identically named
    -- sessions.phase belongs to the old probe flow and is unrelated.
    'probe_intake', 'probe_architect'
  ])
);
