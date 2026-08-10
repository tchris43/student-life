-- =====================================================================
-- Migration 071 — Fluency material uploads (isolated drill scopes)
-- Date: 2026-08-10
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Let a learner upload material STRAIGHT INTO Fluency Mode and drill it,
--   without first running a Summit session on it.
--
--   Taylor ruled 2026-08-10 that such material gets its OWN fluency scope —
--   it is never mixed into an existing project or standalone-session queue.
--   That isolation is the whole safety story:
--
--     fluency_nodes.scope_id is already polymorphic (project uuid::text for a
--     project, session_id for a standalone — see migration 036 lines 74 + the
--     AUDIT at 036:36-42). This migration adds a THIRD scope kind whose ids are
--     minted here and are namespaced 'fu_<uuid>', so they cannot collide with
--     either existing kind.
--
--   ⚠ THE PREFIX IS A CONVENTION, NOT AN ENFORCED BOUNDARY. Nothing in the DB
--     constrains scope_id, and the isolation does NOT hold for every reader.
--     Verified 2026-08-10, before any upload node exists:
--       - db.js listFluencyScopesForUser (the cross-project "Drill everything"
--         planner) enumerates by USER_ID, not by a held scope_id, so it WILL
--         pick up 'fu_' scopes the moment nodes exist — and classifies anything
--         with a null project_id as scopeType 'session' (db.js:3131-3132).
--       - That makes the planner emit an upload as a card labelled "A session"
--         linking to ?sessionId=fu_..., which ownsScope then rejects
--         (lib/fluency-scope.js:24-26 → getSessionMeta('fu_...') finds nothing).
--       - lib/fluency-cards.js makes the same project-or-session assumption.
--     So the NODE-MINTING pass owes an explicit third scopeType ('upload') that
--     the planner and cards opt into or out of deliberately. Until it lands, no
--     upload nodes exist, so none of the above can fire.
--
--   Why that matters: the drill's BUILT-GATE (lib/fluency-drill.js:323-339)
--   refuses any node with no encoding trace, because surfacing never-built
--   canonical nodes cold was the #124 generation->exposure inversion. Uploaded
--   nodes are unbuilt BY DEFINITION, so the gate has to relax for them — and
--   confining them to their own scope is what keeps that relaxation from ever
--   reaching a project/session queue where the #124 fix must still hold.
--
-- Schema-choice notes:
--   - scope_id is UNIQUE and minted by the app (lib/fluency-upload.js), not a
--     generated column: it is a foreign identity that fluency_nodes.scope_id
--     stores as free text, so it must be stable and readable in isolation.
--     It is deliberately NOT an FK in either direction — fluency_nodes.scope_id
--     cannot carry an FK at all (it is polymorphic), which is the same
--     compromise migration 036 already made for standalone sessions.
--   - parsed_text NOT NULL: a row with no text is the scanned-PDF failure, and
--     that is rejected at upload time by unusableSourceReason() rather than
--     persisted. A NULL here would be an invisible empty scope on the picker.
--   - Raw file bytes are NOT stored, matching project_source_files
--     (migration 012:66-74). Only the extracted text survives.
--   - ON DELETE CASCADE from auth.users: an account deletion takes its uploads.
--     AUDIT: it does NOT take the fluency_nodes rows minted from this upload —
--     those cascade on their own user_id FK (036:72), so the two stay in step
--     only because both hang off the same user. Deleting a single UPLOAD row
--     does not clean up its nodes; the wiring pass owes a delete path that
--     removes both (tracked with the endpoint work, not assumed here).
--
-- ⚠ GRANTs are REQUIRED on this project. Since 2026-10-30 new tables on
--   Summit's Supabase project need explicit GRANTs or supabase-js returns
--   42501 on every call. Existing tables were unaffected, so this is easy to
--   forget on a NEW table specifically.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.fluency_uploads (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scope_id     text NOT NULL UNIQUE,          -- 'fu_<uuid>' — the fluency scope this upload owns
  title        text,                          -- display label on the Fluency picker; NULL -> fall back to filename
  filename     text NOT NULL,
  mime_type    text,
  parsed_text  text NOT NULL,                 -- extracted text only; raw bytes discarded
  char_count   integer,                       -- post-truncation length, for the picker's meta line
  truncated    boolean NOT NULL DEFAULT false,-- true = text was cut at a boundary to fit the cap
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- The picker lists a user's uploads newest-first; the drill resolves one scope.
CREATE INDEX IF NOT EXISTS fluency_uploads_user_created_idx
  ON public.fluency_uploads (user_id, created_at DESC);

-- Service-role grant, matching fluency_nodes (036) and project_source_files (012).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fluency_uploads TO service_role;

ALTER TABLE public.fluency_uploads ENABLE ROW LEVEL SECURITY;
-- ⚠ RLS IS THE ONLY GATE HERE — do not disable it.
--   Verified post-apply 2026-08-10: this project's DEFAULT PRIVILEGES hand anon
--   AND authenticated full arwdDxtm on every new public table, so the relacl on
--   fluency_uploads is identical to fluency_nodes' — the explicit GRANT above
--   adds service_role, it does NOT restrict anyone. What actually keeps a
--   browser holding the anon key out is RLS-enabled-with-zero-policies (default
--   deny), which service_role bypasses.
--   So: turning RLS off "because the server is the only caller" would instantly
--   expose every learner's uploaded material to anyone with the anon key.
--   Same posture as fluency_nodes (RLS on, 0 policies) — confirmed by query.
