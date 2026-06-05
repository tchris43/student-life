-- =====================================================================
-- Migration 023 — Consent-filtered research views + restricted read role
-- Date: 2026-06-04
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Give Taylor AND Scott a research-query surface that CANNOT return
--   non-consenting learner data, replacing the current "discipline only"
--   posture (everyone runs Claude+MCP against the raw tables and is trusted
--   to remember `WHERE consent = true`). Closes the queued
--   project_scott_research_view.md item.
--
--   The boundary is built in two independent layers:
--     Tier 1 (views)  — a clean, consent-filtered read surface. Query the
--                       view instead of the base table and the filter is
--                       applied for you. Enforcement here is still by
--                       discipline (you have to CHOOSE the view).
--     Tier 2 (role)   — a `research_readonly` Postgres role that can SELECT
--                       ONLY the views, with NO grant on the base tables or
--                       on token_usage. A token minted for this role makes
--                       the consent filter UNAVOIDABLE — the raw rows are
--                       simply unreachable. This is Scott's research token.
--
-- What is deliberately NOT in the research surface:
--   - token_usage / cost data — operational/financial, not learner content.
--     Financial analytics stays on Taylor's full-access (service_role) key.
--     It is unaffected by this migration: the views do not intercept any
--     existing read of the base tables.
--   - profiles, auth.users, bypass_codes, stripe tables — not research data.
--
-- CONSENT SEMANTICS (intent decision — Taylor 2026-06-04):
--   Views filter on the PER-ROW `consent` boolean captured at write time
--   (sessions.consent / scores.consent / learner_memories.consent). This is
--   a POINT-IN-TIME snapshot. A user who later revokes research consent in
--   Settings does NOT have their already-written rows retroactively hidden.
--   Rationale: every table was designed to carry this snapshot, and joining
--   to the live profiles.consent_research would drop all pre-migration-018
--   consenting sessions (consent_research left NULL for backfilled users).
--   If retroactive revocation is required later, replace each WHERE clause
--   with a JOIN to profiles + `profiles.consent_research = true` and accept
--   the NULL-backfill tradeoff.
--
-- Views use the DEFAULT (definer's-rights) execution — security_invoker is
-- left OFF on purpose. The view runs as its owner (postgres), which can read
-- the base tables; research_readonly only needs SELECT on the VIEW. That is
-- exactly what makes the base tables unreachable for the restricted role.
-- =====================================================================


-- =====================================================
-- TIER 1 — consent-filtered views
-- =====================================================

-- Consenting full sessions (transcripts + metadata). SELECT * so Scott can
-- query any column ad-hoc; the filter is the only thing the view enforces.
CREATE OR REPLACE VIEW public.consenting_sessions AS
  SELECT * FROM public.sessions
  WHERE consent = true;

-- Consenting Agent 4 scores (score jsonb + gaps + reasoning).
CREATE OR REPLACE VIEW public.consenting_scores AS
  SELECT * FROM public.scores
  WHERE consent = true;

-- Consenting cross-session learner memories (global + project-scoped).
CREATE OR REPLACE VIEW public.consenting_memories AS
  SELECT * FROM public.learner_memories
  WHERE consent = true;


-- =====================================================
-- TIER 2 — restricted research role (full enforcement)
-- =====================================================
-- A NOLOGIN role granted to `authenticator` so PostgREST can SET ROLE into
-- it when a JWT carries `"role": "research_readonly"`. It can read the three
-- views and nothing else.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'research_readonly') THEN
    CREATE ROLE research_readonly NOLOGIN;
  END IF;
END
$$;

-- Let PostgREST switch into the role.
GRANT research_readonly TO authenticator;

-- Schema visibility (needed to resolve the view names) — but NO table grants.
GRANT USAGE ON SCHEMA public TO research_readonly;

-- The ONLY data grants this role gets: SELECT on the three views.
GRANT SELECT ON public.consenting_sessions TO research_readonly;
GRANT SELECT ON public.consenting_scores   TO research_readonly;
GRANT SELECT ON public.consenting_memories TO research_readonly;

-- Defense in depth: make sure the role did NOT inherit any base-table or
-- token_usage access from PUBLIC/default grants. These are no-ops if nothing
-- was granted, and a safety net if some default-privilege rule had.
REVOKE ALL ON public.sessions          FROM research_readonly;
REVOKE ALL ON public.scores            FROM research_readonly;
REVOKE ALL ON public.learner_memories  FROM research_readonly;
REVOKE ALL ON public.token_usage       FROM research_readonly;
REVOKE ALL ON public.profiles          FROM research_readonly;


-- =====================================================
-- 3. Verification (run after applying)
-- =====================================================
-- (a) Views exist and filter:
--   SELECT count(*) FROM public.consenting_sessions;          -- consenting only
--   SELECT count(*) FROM public.sessions WHERE consent IS NOT TRUE;  -- excluded
--
-- (b) Role can read the views but NOT the base tables:
--   SET ROLE research_readonly;
--   SELECT count(*) FROM public.consenting_sessions;          -- OK
--   SELECT count(*) FROM public.sessions;                     -- ERROR: permission denied
--   SELECT count(*) FROM public.token_usage;                  -- ERROR: permission denied
--   RESET ROLE;
--
-- =====================================================
-- 4. Minting Scott's research token (NOT in SQL — done once, off-DB)
-- =====================================================
-- The token is a JWT signed with the project's JWT secret
-- (Supabase Dashboard → Settings → API → JWT Secret), carrying:
--   { "role": "research_readonly", "iss": "supabase", "iat": <now>,
--     "exp": <now + long horizon> }
-- Node one-liner (run locally, never commit the secret or the token):
--   const jwt = require('jsonwebtoken');
--   console.log(jwt.sign(
--     { role: 'research_readonly', iss: 'supabase' },
--     process.env.SUPABASE_JWT_SECRET,
--     { expiresIn: '365d' }
--   ));
-- Scott uses that string as the apikey / Bearer in his Claude+MCP (or
-- supabase-js) config. Taylor uses it too when in "research mode"; Taylor
-- keeps the service_role key for ops/financial/admin work.
-- =====================================================
