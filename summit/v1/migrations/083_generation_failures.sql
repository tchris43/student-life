-- =====================================================================
-- 083 — generation_failures: the turns that DIDN'T happen
-- =====================================================================
-- IN ONE LINE: when a generation fails and the learner sees "Something went
-- wrong — try again", write down that it happened, so the next occurrence is
-- diagnosable instead of invisible.
--
-- CONTEXT (shared-todo #282, Scott 2026-08-18). A live Fluency drill session hit
-- a full-screen error 3-4 times in 40 minutes. Re-sending recovered each time.
-- Afterwards there was NOTHING in the database to look at: message ids ran
-- consecutive 15727-15768 with no gap and no error row, because a failed
-- generation is never persisted. The only residue was a doubled phase tag on one
-- message. Four failures, one accidental clue.
--
-- The asks on #282 were (1) fix the root cause and (2) instrument it. This is (2),
-- and it necessarily comes first: (1) cannot be diagnosed from a database that
-- does not record the failure. Shipping the fix before the instrument would mean
-- guessing, and then having no way to tell whether the guess worked.
--
-- WHY A SEPARATE TABLE AND NOT A `messages` ROW
--   `messages.agent` carries a CHECK constraint, and a label the constraint
--   rejects is dropped SILENTLY by the fire-and-forget persist path. That has
--   cost real transcript loss three times (migrations 033, 047; db.js:150-162).
--   Writing failures into `messages` would put the record of a lost turn behind
--   the exact mechanism that loses turns. A purpose-built table with no CHECK
--   constraints cannot fail that way.
--
--   It also keeps `messages` meaning "what the learner saw". A failed generation
--   was never shown to anyone, and inserting it into the transcript would corrupt
--   every replay, every research view, and every context rebuild that reads it.
--
-- WHAT A ROW IS FOR
--   Answering, months later and without the session in front of you: which
--   endpoint, which model, how far into the turn, what the provider actually
--   said, and how big the request was. `system_prompt_chars` is here because
--   Scott's first hypothesis was context overflow and the numbers ruled it out —
--   the next person deserves to rule it out from the row rather than by hand.
--
-- SCHEMA-CHOICE NOTES
--   - NO CHECK CONSTRAINTS anywhere, deliberately (see above). A wrong value must
--     be visibly wrong in a query, never a silently dropped row.
--   - NO foreign key on session_id. A failure can happen on a session whose row
--     was never minted — which is itself a failure mode worth recording — and an
--     FK would reject exactly those rows.
--   - Nullable almost everywhere: this is written from a catch block, where the
--     only thing guaranteed to exist is that something went wrong. A row with
--     just an endpoint and an error message is still worth more than no row.
--   - provider follows migration 077's convention: NULL = Anthropic.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.generation_failures (
  id             bigserial PRIMARY KEY,
  created_at     timestamptz NOT NULL DEFAULT now(),
  session_id     text,          -- no FK on purpose: a pre-mint failure must still record
  user_id        uuid,
  endpoint       text,          -- 'chat' | 'probe-chat' | 'fluency-drill' | 'design' | ...
  agent          text,          -- which agent's turn was being generated, when known
  model          text,          -- the model actually requested
  provider       text,          -- NULL = Anthropic (migration 077's convention)
  phase          text,          -- how far it got: 'request' | 'stream' | 'tool_dispatch' | 'persist'
  error_name     text,          -- e.g. 'APIError', 'TypeError'
  error_message  text,          -- the provider's own words, untruncated
  status_code    integer,       -- HTTP status when the provider gave one
  attempt        integer,       -- 1-based, when the call site retries
  system_prompt_chars integer,  -- rules context-overflow in or out from the row itself
  meta           jsonb          -- anything call-site specific; never load-bearing
);

-- The only two queries that matter: "what failed lately" and "what keeps failing
-- on THIS session". Both are time-ordered, hence DESC.
CREATE INDEX IF NOT EXISTS generation_failures_created_idx
  ON public.generation_failures (created_at DESC);
CREATE INDEX IF NOT EXISTS generation_failures_session_idx
  ON public.generation_failures (session_id, created_at DESC);

-- Migration 076-era GRANT rule (project_supabase_data_api_grant_change): a NEW
-- table on this project needs explicit grants or supabase-js returns 42501.
-- Existing tables are unaffected; new ones are not.
GRANT SELECT, INSERT ON public.generation_failures TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.generation_failures_id_seq TO service_role;

-- No SELECT for the research roles: a failure row can carry a provider error
-- string, and those are not consent-filtered learner content. Diagnosis is an
-- operator activity, not a research one.

COMMENT ON TABLE public.generation_failures IS
  'Generations that failed before reaching the learner (shared-todo #282, migration 083). '
  'Deliberately NOT a messages row: messages.agent has a CHECK constraint whose rejections '
  'are silently dropped by the fire-and-forget persist path (033/047), and messages must keep '
  'meaning "what the learner saw". Written fire-and-forget from catch blocks; every column '
  'except id/created_at is nullable, because the one thing guaranteed at that point is that '
  'something went wrong.';
