-- =====================================================================
-- Migration 035 — Durable dev-prompt drafts
-- Date: 2026-06-23
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Dev drafts (the admin prompt editor's "Save dev draft") were written to
--   prompts/<agent>.dev.md on the app filesystem. On Render that directory is
--   EPHEMERAL — every restart/redeploy/idle-spin-down wipes it, so a draft
--   saved at night was gone by morning (Scott, 2026-06-23). This table makes
--   drafts durable: the server upserts here on save and rehydrates an in-memory
--   cache from it at boot, so drafts survive any restart.
--
-- Read path note:
--   The server keeps an in-memory Map mirror of this table (rehydrated at boot,
--   updated on every save/delete) so readDevDraft() stays SYNCHRONOUS and the
--   hot chat path / probe pipeline are untouched. This table is the durable
--   source of truth; the cache is the fast read.
--
-- Per-browser usage scoping (shipped 2026-06-23) is unaffected: a draft row
-- here is served ONLY to a browser carrying the summit_draft_optin cookie;
-- everyone else gets the live prompts/<agent>.md.
--
-- GRANTs:
--   The server uses the service_role key. New tables need an explicit GRANT or
--   supabase-js returns 42501 (per the 2026-10-30 data-API grant change).
--
-- Apply via the Supabase Dashboard SQL Editor (MCP is read-only). Until applied,
-- db.upsertDraft/getAllDrafts/deleteDraft fail safe (save surfaces a 500; reads
-- fall back to the live prompt).
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.prompt_drafts (
  agent      text PRIMARY KEY,                     -- one draft per agent (matches VALID_AGENTS)
  content    text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text                                  -- optional admin label; nullable
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.prompt_drafts TO service_role;
