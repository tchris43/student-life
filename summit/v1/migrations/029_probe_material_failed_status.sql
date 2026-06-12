-- Migration 029 — probe_materials: add 'failed' payload_status
-- ============================================================
-- The Decomposer became an ASYNC job (POST /api/probe/v2/configure returns 202
-- immediately; decompose runs in the background ~100s). A failed decompose must
-- be distinguishable from an in-flight one so the prof's status poll can stop —
-- otherwise a failure looks identical to 'decomposing' and the poll never ends.
--
-- Widens the payload_status CHECK from ('decomposing','ready','published') to
-- also allow 'failed'. Additive + backward-compatible (no existing row uses it).
--
-- Apply via Supabase Dashboard SQL Editor (MCP is read-only), same as 028.

ALTER TABLE public.probe_materials DROP CONSTRAINT IF EXISTS probe_materials_payload_status_check;
ALTER TABLE public.probe_materials ADD CONSTRAINT probe_materials_payload_status_check
  CHECK (payload_status IN ('decomposing', 'ready', 'published', 'failed'));
