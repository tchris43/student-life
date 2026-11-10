-- ============================================================================
-- 116 — step_verdicts: Jev's per-step judgment, one row per step
-- ============================================================================
--
-- IN ONE LINE: for each (session, principle, step), the probability Jev gave that
-- the learner stated the step's canonical, and the band code put it in.
--
-- WHO READS IT: the Session Review artifact and "resolve only what they got
-- wrong" (Reynolds 10-20) read these rows, not the k/n totals (shared-todo #378 §3).
-- WHO WRITES IT: lib/probe/jev-scorer.js stepVerdictRows. Nothing writes it until
-- the Jev scorer cuts over; the replay harness writes nothing to the database.
--
-- theta is stored on the row because thresholds are config and will be tuned:
-- a verdict read without the threshold it was banded at cannot be audited.
--
-- STATUS: NOT APPLIED. Apply to staging AND production. New table → needs the
-- explicit GRANTs below or supabase-js returns 42501.
-- Rows CASCADE from sessions, so account deletion (which deletes sessions) removes them.
-- ============================================================================

CREATE TABLE IF NOT EXISTS step_verdicts (
  id          bigserial PRIMARY KEY,
  session_id  text        NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
  unit_id     text        NOT NULL,
  step_key    text        NOT NULL,
  p           real        NOT NULL CHECK (p >= 0 AND p <= 1),
  verdict     text        NOT NULL CHECK (verdict IN ('produced', 'uncertain', 'absent')),
  theta       real        NOT NULL,
  jev_model   text        NOT NULL,
  turn_ids    bigint[]    NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, unit_id, step_key)
);

ALTER TABLE step_verdicts ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON step_verdicts TO service_role;
GRANT USAGE, SELECT ON SEQUENCE step_verdicts_id_seq TO service_role;
