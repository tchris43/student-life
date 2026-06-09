-- =====================================================================
-- Migration 027 — seed_project_from_probe RPC (atomic paid-project seeding)
-- Date: 2026-06-09
-- Author: Taylor (design — specs/seeded_session_spec.md) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   The atomic core of the Seeded Session / Paid-Project feature
--   (plans/seeded_session_plan.md §2f). Called by db.seedProjectFromProbe,
--   which is called by POST /api/projects/seed-from-probe after checkout.
--
--   In ONE transaction:
--     1. Read the probe session + verify p_user_id OWNS it (privacy boundary,
--        spec clause 2 / AC1 — never another user's probe). Defense in depth:
--        the JS query is already owner-scoped; the RPC re-checks.
--     2. Topic = probe_report->>'topic' (Scott's prompt emits it; see O5),
--        falling back to a generic name until then.
--     3. Idempotency (spec AC1): find-or-return the existing project seeded
--        from this probe. Guarded by idx_projects_seeded_from (migration 026)
--        — a concurrent double-seed hits a unique_violation, which we catch and
--        resolve to the winner's project, so a double-call yields ONE project.
--     4. Create the project (name = topic, provenance set) + the session-1
--        stub (mirrors insertSessionStub; phase is set on the first /api/chat
--        turn). NO gap rows — ALL gap_state comes from session 1's refine
--        (spec clause 4); the carried free-probe gaps are session-1 input only.
--
--   Returns (project_id, session_id, topic). On the supabase-js side this comes
--   back as a one-row array; db.seedProjectFromProbe reads row[0].
--
-- SECURITY DEFINER: runs as the function owner so it can write projects/sessions
--   (both are service_role-only + RLS-enabled). The ownership check in step 1 is
--   what keeps a caller from seeding off a probe they don't own.
-- Atomicity (spec AC-F8): the whole body is one transaction. Any failure rolls
--   back — no orphaned project, no dangling session.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.seed_project_from_probe(
  p_user_id uuid,
  p_probe_session_id text
)
RETURNS TABLE(project_id uuid, session_id text, topic text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner       uuid;
  v_report      jsonb;
  v_topic       text;
  v_project_id  uuid;
  v_session_id  text;
BEGIN
  -- 1. Read probe + OWNERSHIP check (privacy boundary, clause 2 / AC1).
  SELECT s.user_id, s.probe_report
    INTO v_owner, v_report
    FROM public.sessions s
    WHERE s.session_id = p_probe_session_id;

  IF NOT FOUND OR v_owner IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'seed_project_from_probe: probe % not found or not owned by %',
      p_probe_session_id, p_user_id
      USING ERRCODE = 'check_violation';
  END IF;

  -- 2. Topic from the probe report (Scott emits it; fallback until then).
  v_topic := COALESCE(NULLIF(v_report ->> 'topic', ''), 'Your Summit project');

  -- 3. Idempotency: return the existing project if this probe was already seeded.
  SELECT p.id INTO v_project_id
    FROM public.projects p
    WHERE p.seeded_from_probe_session_id = p_probe_session_id;

  IF v_project_id IS NOT NULL THEN
    SELECT s.session_id INTO v_session_id
      FROM public.sessions s
      WHERE s.project_id = v_project_id
      ORDER BY s.created_at ASC
      LIMIT 1;
    project_id := v_project_id;
    session_id := v_session_id;
    topic := (SELECT p.name FROM public.projects p WHERE p.id = v_project_id);
    RETURN NEXT;
    RETURN;
  END IF;

  -- 4. Create project + session-1 stub. On a concurrent double-seed the unique
  --    index fires → catch + resolve to the winner's project (idempotency).
  BEGIN
    INSERT INTO public.projects (user_id, name, seeded_from_probe_session_id)
      VALUES (p_user_id, v_topic, p_probe_session_id)
      RETURNING id INTO v_project_id;
  EXCEPTION WHEN unique_violation THEN
    SELECT p.id INTO v_project_id
      FROM public.projects p
      WHERE p.seeded_from_probe_session_id = p_probe_session_id;
    SELECT s.session_id INTO v_session_id
      FROM public.sessions s
      WHERE s.project_id = v_project_id
      ORDER BY s.created_at ASC
      LIMIT 1;
    project_id := v_project_id;
    session_id := v_session_id;
    topic := (SELECT p.name FROM public.projects p WHERE p.id = v_project_id);
    RETURN NEXT;
    RETURN;
  END;

  -- Session-1 stub (mirrors insertSessionStub; UUID text matches isValidSessionId).
  v_session_id := gen_random_uuid()::text;
  INSERT INTO public.sessions
    (session_id, user_id, project_id, is_bypass_session, message_count, consent, created_at, last_activity)
    VALUES
    (v_session_id, p_user_id, v_project_id, false, 0, false, now(), now());

  -- NO gap rows — all gap_state comes from session 1's refine (clause 4).

  project_id := v_project_id;
  session_id := v_session_id;
  topic := v_topic;
  RETURN NEXT;
END;
$$;

-- The app calls this via supabase-js with the service-role key.
GRANT EXECUTE ON FUNCTION public.seed_project_from_probe(uuid, text) TO service_role;


-- =====================================================================
-- Verification (run after applying)
-- =====================================================================
-- Setup: pick a real probe session you own.
--   SELECT session_id, user_id FROM public.sessions WHERE probe_report IS NOT NULL LIMIT 1;
--
-- (a) Seeds a project + session-1, returns ids + topic:
--   SELECT * FROM public.seed_project_from_probe('<your-user-uuid>', '<probe-session-id>');
--
-- (b) IDEMPOTENT — a second call returns the SAME project_id + session_id:
--   SELECT * FROM public.seed_project_from_probe('<your-user-uuid>', '<probe-session-id>');
--   SELECT count(*) FROM public.projects WHERE seeded_from_probe_session_id = '<probe-session-id>'; -- = 1
--
-- (c) OWNERSHIP — seeding off someone else's probe raises (never seeds):
--   SELECT * FROM public.seed_project_from_probe('<OTHER-user-uuid>', '<probe-session-id>'); -- ERROR
--
-- (d) No gap rows created at seed time (all come from session 1's refine):
--   SELECT count(*) FROM public.project_gap_state
--     WHERE project_id = (SELECT id FROM public.projects WHERE seeded_from_probe_session_id='<probe-session-id>'); -- = 0
-- =====================================================================
