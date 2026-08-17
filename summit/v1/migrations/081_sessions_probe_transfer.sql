-- =====================================================================
-- 081 — sessions.probe_transfer: the scan's closing transfer problem + answer
-- =====================================================================
-- Context (2026-08-17). The scan now ends with ONE unaided problem the learner
-- commits an approach to, before scoring runs. Why: the first live run of the
-- card layer (probe-v2-f67dd65b) scored 9 principles and produced 1 card, because
-- 8 of 9 Scorer blurbs described COVERAGE ("clear gap", "produced cold") rather
-- than a belief the learner ASSERTED — and only an assertion can be wrong. A scan
-- collects self-report; a committed answer produces a proposition.
--
-- The closing problem is NOT authored for this: it is a seed the Decomposer
-- already emits and the scan has never used (open on one seed, close on a
-- different one; single-seed materials fall back to the seed's first extension).
--
-- Why a column rather than two more messages:
--   - The Scorer must receive the posed problem and the learner's answer as
--     SEPARATE TAGGED INPUTS, distinct from the transcript — the contract
--     agent4.md:63 already uses for the session's transfer close, so it always
--     knows which evidence is the unaided closing test. Burying them in `messages`
--     would make that distinction a parsing problem.
--   - The problem must be pinned at pose time. Re-deriving it at scoring time
--     would silently change what the learner was asked if the material is
--     re-decomposed in between.
--
-- Schema-choice notes:
--   - jsonb, NULLABLE, no default, no backfill. NULL = scanned before this
--     shipped, the flag was off, or the material had no usable second problem.
--     Readers treat NULL as "no transfer close happened", which is exactly the
--     behaviour every prior probe had.
--   - Shape: {problem, rubric, answer_key, source, seed_index, posed_at,
--     learner_answer, answered_at}. `answer_key` is the Decomposer's answer, kept
--     server-side for the Scorer; it must NEVER reach the client — same posture as
--     probe_payload, which carries the rubric and key for the same reason.
--   - No CHECK constraint. A malformed value should be visibly wrong, never a
--     failed write on the path that decides whether a learner gets scored at all.
--   - No new GRANT: service_role holds the sessions grants; a new column inherits
--     the table's. ⚠️ The consenting_* research views are SELECT s.* — so this
--     column, INCLUDING the answer key, joins Scott's dataset automatically. That
--     is acceptable (Scott authors the material) but is called out here so it is a
--     decision rather than an accident.
--
-- FAIL-SOFT: written by setProbeTransfer, which never throws. If the column is
-- missing, the pose write fails, the flow falls back to scoring immediately, and
-- the learner gets exactly today's probe. Deliberately NOT the 078 shape.
-- =====================================================================

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_transfer jsonb;  -- {problem, rubric, answer_key, learner_answer, ...} (081)

COMMENT ON COLUMN public.sessions.probe_transfer IS
  'The scan''s closing transfer problem and the learner''s unaided answer. Posed '
  'from a Decomposer seed the scan did not open with (or the opening seed''s first '
  'extension). Passed to the Scorer as a SEPARATE TAGGED INPUT so the unaided '
  'closing evidence is never confused with the scanned conversation. Contains the '
  'answer key server-side — never return this column to a client. NULL = no '
  'transfer close ran (scanned before migration 081, flag off, or the material had '
  'no second problem).';
