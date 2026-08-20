-- Migration 090 — probe_materials: scanned-source OCR review stop
-- ==============================================================
--
-- IN ONE LINE
-- A professor can upload a photographed/scanned chapter, pick which pages
-- matter, and read the text Summit OCR'd out of them before the carve runs.
--
-- WHY A NEW STATUS
-- Today a material goes 'decomposing' the instant it is created, because the
-- carve fires immediately (server.js /api/probe/v2/configure). OCR is lossy,
-- so the professor has to see the text BEFORE it is carved — a correction that
-- arrives after the carve protects nothing. That needs a state the lifecycle
-- did not have: uploaded and read, but not yet carving, waiting on him.
--
-- WHY A NEW COLUMN
-- Source text is not persisted anywhere today — it is passed to runDecomposeJob
-- in memory and forgotten. A material parked at the review stop must survive the
-- professor closing the tab, so the text needs somewhere to live.
--
-- LIFECYCLE AFTER THIS
--   awaiting_text -> decomposing -> ready -> published
--                                        \-> failed
-- Clean-text uploads skip 'awaiting_text' entirely and behave exactly as today.
--
-- BACKWARD COMPATIBLE
-- Additive on both counts. No existing row uses 'awaiting_text'; source_text is
-- nullable and every existing row keeps NULL. The default stays 'decomposing',
-- so every current caller is unaffected.
--
-- AUDIT: source_text stores the professor's uploaded course material — including
-- OCR'd text of copyrighted textbook chapters. The pasted-text path already put
-- this class of content in the database, but page-selected OCR makes it routine
-- and larger. Worth a conversation with the professor before the pilot.
--
-- Apply via Supabase Dashboard SQL Editor (MCP is read-only), same as 029.

ALTER TABLE public.probe_materials
  ADD COLUMN IF NOT EXISTS source_text text;

ALTER TABLE public.probe_materials
  ADD COLUMN IF NOT EXISTS ocr_attempts integer NOT NULL DEFAULT 0;

ALTER TABLE public.probe_materials DROP CONSTRAINT IF EXISTS probe_materials_payload_status_check;
ALTER TABLE public.probe_materials ADD CONSTRAINT probe_materials_payload_status_check
  CHECK (payload_status IN ('awaiting_text', 'decomposing', 'ready', 'published', 'failed'));

COMMENT ON COLUMN public.probe_materials.source_text IS
  'Extracted/OCR''d source text for the selected pages. Written at extraction, '
  'updated by the professor''s corrections at the review stop, and read by '
  'runDecomposeJob when he accepts it. NULL for every material created before '
  'migration 090 and for clean-text uploads that never park.';

COMMENT ON COLUMN public.probe_materials.ocr_attempts IS
  'How many times OCR has run over this material''s pages. Bounds retry spend at '
  'the review stop — see OCR_MAX_ATTEMPTS in lib/ocr.js.';
