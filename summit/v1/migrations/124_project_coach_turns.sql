-- ============================================================================
-- 124 — project_coach_turns: what the Jev project coach read and would have done
-- ============================================================================
--
-- IN ONE LINE: one row per learner reply in a project session, while the coach runs
-- in WATCH mode (#397). Jev's reads, the move code picked, the gate check on the reply
-- that was actually sent, and the running state the next turn starts from.
--
-- WHO WRITES IT: lib/coach/project-coach-watch.js, only when PROJECT_COACH_WATCH=1.
-- WHO READS IT: the same file (latest row with state = where the count stands) and the
-- replay/review Scott signs before any cutover.
--
-- jsonb on purpose: Scott's questions, moves and thresholds will keep changing (#380
-- note, 2026-10-28), and a column per question would need a migration per edit.
--
-- STATUS: staging only. Production needs Taylor's OK. Rows CASCADE from sessions.
-- ============================================================================

CREATE TABLE IF NOT EXISTS project_coach_turns (
  id          bigserial PRIMARY KEY,
  session_id  text        NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
  turn_no     integer,
  unit_id     text,
  pace        text,
  jev_model   text,
  state       jsonb,
  reads       jsonb,
  move        jsonb,
  gate        jsonb,
  jev_calls   jsonb,
  skipped     text,
  error       text,
  latency_ms  integer,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_coach_turns_session_idx ON project_coach_turns (session_id, id DESC);

ALTER TABLE project_coach_turns ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON project_coach_turns TO service_role;
GRANT USAGE, SELECT ON SEQUENCE project_coach_turns_id_seq TO service_role;
