-- =====================================================================
-- 077 — messages.provider: which model provider produced a turn
-- =====================================================================
-- Context: Summit can now run locally against Ollama (LLM_PROVIDER=ollama) for
-- free personal use, writing into THIS SAME database so an existing project can
-- be continued normally. Taylor ruled 2026-08-13 for the same-database option
-- (traceable) over a separate Supabase project (isolated), accepting that
-- project-level state — gameplan, world_state, decomposition — is overwritten
-- in place with no trace. This migration covers the part that CAN be traced.
--
-- NULL means Anthropic. That is deliberate: every pre-existing row is already
-- correct with no backfill, and "NULL = Claude" reads the same before and after.
--
-- AUDIT: NO CHECK CONSTRAINT on this column, on purpose. messages.agent has one
-- (messages_agent_check) and a label the constraint rejects is dropped silently
-- by the fire-and-forget persist path — that has cost transcript loss three
-- times (migrations 033, 047; see db.js:150-162). A provider tag is not worth
-- re-creating that failure mode: a wrong value here should be visibly wrong,
-- never a silently lost turn.
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS provider text;

COMMENT ON COLUMN public.messages.provider IS
  'Model provider that produced this turn. NULL = Anthropic (production). '
  '''ollama'' = local free-tier run; excluded from the consenting_* research views.';

-- Partial index: the only query that matters is "find/exclude local rows", and
-- local rows are a tiny minority. Indexing just the non-NULL values keeps this
-- near-free on the write path that every single chat turn goes through.
CREATE INDEX IF NOT EXISTS messages_provider_local_idx
  ON public.messages (session_id)
  WHERE provider IS NOT NULL;

-- =====================================================================
-- Keep local sessions out of Scott's research dataset
-- =====================================================================
-- The consenting_* views are what the restricted research_readonly role reads
-- (migrations 023 + 025). Without this, a session continued on a local model
-- would enter the pedagogy dataset indistinguishable from a real Claude session
-- — local-model transcripts silently corrupting pedagogy analysis is exactly
-- the failure the provider tag exists to prevent.
--
-- AUDIT: The exclusion is derived via NOT EXISTS over messages rather than a
-- sessions.is_local column. Under the same-database choice a session is MIXED —
-- part Claude, part Ollama — so a session-level boolean could not describe it
-- honestly. Deriving it means "touched by a local model at all" excludes the
-- whole session, which is the conservative direction: a research row is dropped
-- when in doubt, never admitted when in doubt.
--
-- AUDIT: CREATE OR REPLACE preserves each view's column list (SELECT s.* / sc.*)
-- and its existing grants, matching the 025 pattern. consenting_memories is
-- unchanged — learner_memories has no per-turn provenance and is keyed to
-- user_id, not to a session.

CREATE OR REPLACE VIEW public.consenting_sessions AS
  SELECT s.*
  FROM public.sessions s
  JOIN public.profiles p ON p.user_id = s.user_id
  WHERE p.consent_research IS TRUE
    AND NOT EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.session_id = s.session_id
        AND m.provider IS NOT NULL
    );

CREATE OR REPLACE VIEW public.consenting_scores AS
  SELECT sc.*
  FROM public.scores sc
  JOIN public.sessions s ON s.session_id = sc.session_id
  JOIN public.profiles p ON p.user_id = s.user_id
  WHERE p.consent_research IS TRUE
    AND NOT EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.session_id = s.session_id
        AND m.provider IS NOT NULL
    );

GRANT SELECT ON public.consenting_sessions TO research_readonly;
GRANT SELECT ON public.consenting_scores   TO research_readonly;
