-- =====================================================================
-- 093 — principle_generation: how far into a principle the learner actually got
-- =====================================================================
-- IN ONE LINE: one append-only row per Agent 3 turn recording how many of the
-- current principle's elements the learner has PRODUCED, so a progress bar can
-- show an honest position and three later features have a series to read.
--
-- CONTEXT (shared-todo #328, Scott 2026-08-25)
-- There was no within-principle progress signal, and the obvious candidate runs
-- BACKWARDS. Agent 3 already emits a posture slot `<k/n>` counting elements in
-- PLAY, and that number FALLS as the learner struggles and A3 descends to isolate
-- fewer of them. Scott's Isaiah 45 run is the case: at msg 17559 the learner had
-- generated 4 of 5 elements -- nearly the whole arc -- while posture read 2/5,
-- having fallen 5/5 -> 4/5 -> 3/5 -> 2/5. A bar on posture shows nearly EMPTY at
-- the learner's strongest moment. The two numbers move in opposite directions.
--
-- So A3 emits a third, dedicated marker counting elements GENERATED, and this
-- table is where each turn's reading lands.
--
-- WHY A TABLE AND NOT A COLUMN ON sessions
-- Scott names four uses and only one of them is the bar: the bar, a live
-- ground-truth for the scorer to reconcile against, marking when a principle is
-- built for Bridge-Forward timing, and feeding descent / A5 with the produced
-- set. Three of those need the SERIES, not the latest value. A single column
-- would serve the bar today and force a transcript re-parse to recover the rest
-- -- Taylor ruled 2026-08-25 to persist server-side now for exactly that reason.
--
-- WHAT THIS IS NOT: A SCORE
-- Every row is Agent 3's running best-read, live, mid-turn. Agent 4 may discount
-- at close an element A3 credited live -- the "credited live, discounted at
-- close" two-standards trap A4's own prompt warns about. Taylor ruled the bar
-- runs on the live read AS A HYPOTHESIS; the scorer's k stays authoritative and
-- the score card shows the scorer's number, never this one. Do NOT join this
-- table into scoring. It is evidence about the session, not a measurement of it.
--
-- CONSENT: THERE IS NO `consent` COLUMN HERE, AND THAT IS DELIBERATE
-- READ THIS BEFORE BUILDING ANY VIEW OVER THIS TABLE.
--
-- These rows ARE per-learner performance data -- the same kind `scores` and
-- `messages` hold -- so consent governs who may read them in bulk. The reason
-- there is no flag on the row is that copying the `scores` pattern would
-- reproduce a signal we already know is wrong.
--
-- Measured 2026-06-05: of 151 sessions, 145 carried consent=true, but 88 were
-- anonymous legacy rows blanket-flagged (no identifiable person consented) and
-- 42 belonged to users whose server-side toggle was never set. Roughly 20 were
-- backed by real consent. `sessions.consent` / `scores.consent` all inherit that
-- same loose per-session snapshot.
--
-- THE AUTHORITATIVE SIGNAL IS `profiles.consent_research` (migration 018) --
-- current, revocable, and what the scott_research views (migration 024) already
-- gate on. A snapshot column here would give the next person something that
-- LOOKS authoritative and is not, which is worse than nothing.
--
-- So: this table carries `user_id`, and ANY research / professor / bulk read over
-- it MUST join profiles and filter on consent_research, the way migration 024's
-- views do. An unfiltered view over this table is a privacy defect even though
-- nothing in the schema will stop you writing one -- which is exactly why this
-- note is here rather than in a doc.
--
-- Own-data reads (a learner seeing their own bar) are unaffected: consent governs
-- downstream bulk access, never a user's access to themselves. Same rule the
-- score path already states.
--
-- SCHEMA-CHOICE NOTES
--   - NO CHECK CONSTRAINTS, following 083's reasoning: a wrong value must be
--     visibly wrong in a query, never a silently dropped row. Transcript loss
--     from a rejected CHECK has cost us three times (migrations 033, 047).
--   - NO foreign key on session_id, same as 083 -- an FK buys nothing here and
--     can only reject rows we would rather have.
--   - BOTH the accepted and the raw value are stored. `g` is what the bar
--     renders after clamping; `g_emitted` is what A3 actually said. Keeping only
--     the clamped one would hide the disagreement, and the disagreement is the
--     whole diagnostic: a run of reason='monotonic' means Scott's prompt needs
--     the real fix and the clamp is papering over it.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.principle_generation (
  id               bigserial PRIMARY KEY,
  created_at       timestamptz NOT NULL DEFAULT now(),
  session_id       text,        -- no FK on purpose (see above)
  user_id          uuid,
  principle_index  integer,     -- n from the hidden progress marker, 1-based
  principle_total  integer,     -- N from that same marker
  g                integer,     -- elements generated, AFTER clamping: what the bar shows
  n                integer,     -- the principle's scoring_n: the denominator
  g_emitted        integer,     -- what Agent 3 actually emitted, before clamping
  reason           text,        -- 'none' | 'monotonic' | 'ceiling' | 'monotonic+ceiling'
  meta             jsonb        -- call-site specific; never load-bearing
);

-- The two queries that matter: "the series for THIS session" (the bar, and any
-- later reconciliation), and "where is the clamp firing" (is the prompt drifting).
CREATE INDEX IF NOT EXISTS principle_generation_session_idx
  ON public.principle_generation (session_id, id);
CREATE INDEX IF NOT EXISTS principle_generation_adjusted_idx
  ON public.principle_generation (created_at DESC)
  WHERE reason <> 'none';

-- Migration 076-era GRANT rule (project_supabase_data_api_grant_change): a NEW
-- table on this project needs explicit grants or supabase-js returns 42501.
GRANT SELECT, INSERT ON public.principle_generation TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.principle_generation_id_seq TO service_role;
