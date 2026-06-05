-- =====================================================================
-- Migration 025 — Point research views at the AUTHORITATIVE consent signal
-- Date: 2026-06-05
-- Author: Taylor (decision) / Claude (SQL drafting)
-- (Renumbered 024→025 on commit 2026-06-05: 024 was already taken by the
--  committed 024_sessions_phase_check_probe.sql. Applied to the DB before the
--  renumber; the number is documentation-only — migrations run manually via the
--  Dashboard SQL Editor, no ordered runner depends on it.)
-- =====================================================================
-- Why:
--   Migration 023 filtered the research views on the per-row `consent`
--   boolean (sessions.consent / scores.consent / learner_memories.consent).
--   Production data showed that flag is UNRELIABLE for research purposes:
--     - 151 sessions, 145 flagged consent=true
--     - 88 of those are ANONYMOUS (no user_id) — legacy/pre-auth sessions
--       blanket-flagged; no identifiable person ever consented
--     - 42 belong to users whose profiles.consent_research is NULL (ticked
--       per-session consent under the old flow, never set the authoritative
--       server-side research toggle)
--     - only 19 sessions / 6 scores / 3 memories belong to users with an
--       explicit profiles.consent_research = TRUE
--
--   The trustworthy, current, revocable signal is profiles.consent_research.
--   These views now gate on THAT (Taylor's decision 2026-06-05: "explicit
--   consent only"). Consequences:
--     - anonymous sessions are excluded (the JOIN drops NULL user_id)
--     - a user flipping consent_research OFF disappears from every view
--       immediately (revocation is honored, unlike the per-row snapshot)
--     - the dataset is small but every row is real informed consent
--
--   NOT additionally gated on the per-row consent flag. If you later want to
--   also honor a per-SESSION opt-out (a consenting user who unticked a single
--   session), add `AND s.consent = true` to consenting_sessions (drops it
--   from 19 to ~15). Left out for now to match the agreed definition.
--
-- Definer's-rights note (unchanged from 023):
--   These views run as their owner (postgres), so they can JOIN profiles even
--   though research_readonly / scott_research cannot read profiles directly.
--   The restricted role still only needs SELECT on the views.
--
-- CREATE OR REPLACE preserves each view's column list: SELECT s.* / sc.* / m.*
-- yields exactly the base table's columns (same names/order/types as the 023
-- `SELECT *`), so the replace is in-place and the existing grants survive.
-- =====================================================================

-- Consenting full sessions — only users who explicitly consented to research.
CREATE OR REPLACE VIEW public.consenting_sessions AS
  SELECT s.*
  FROM public.sessions s
  JOIN public.profiles p ON p.user_id = s.user_id
  WHERE p.consent_research IS TRUE;

-- Consenting scores — score's session must belong to a consenting user.
CREATE OR REPLACE VIEW public.consenting_scores AS
  SELECT sc.*
  FROM public.scores sc
  JOIN public.sessions s ON s.session_id = sc.session_id
  JOIN public.profiles p ON p.user_id = s.user_id
  WHERE p.consent_research IS TRUE;

-- Consenting learner memories — learner_memories carries user_id directly.
CREATE OR REPLACE VIEW public.consenting_memories AS
  SELECT m.*
  FROM public.learner_memories m
  JOIN public.profiles p ON p.user_id = m.user_id
  WHERE p.consent_research IS TRUE;

-- Grants carry over from 023 (CREATE OR REPLACE keeps them), but re-assert to
-- be safe / idempotent:
GRANT SELECT ON public.consenting_sessions TO research_readonly;
GRANT SELECT ON public.consenting_scores   TO research_readonly;
GRANT SELECT ON public.consenting_memories TO research_readonly;
