-- =====================================================================
-- Migration 056 — probe-mode config + per-mode message labels (#184/#185)
-- Date: 2026-07-27
-- Author: Taylor (design) / Claude (SQL drafting)
-- Refs: shared-todo #184/#185 W21 / W22a / W22b + per-mode analytics.
-- =====================================================================
-- Two additive changes for the probe-mode enhancements (Gap-Finder + Pre-Test
-- already live). Both ship DARK — nothing keys off them until Scott's prompts
-- read the config and the persist path writes the new labels.
--
-- PART 1 — probe_materials.probe_config (jsonb, nullable)
--   A per-material bag of prof-set probe-mode configuration. One column holds all
--   of it so we don't churn a migration per setting. Keys (all optional):
--     • gapfinder_target_areas (int)   — W22a: how many areas the Gap-Finder scans
--     • gapfinder_priority     (text)  — W22a+: free-text "focus on X, Y" hint
--     • gapfinder_answer_mode  (text)  — 'process' | 'production'; process = accept
--                                        an explained method + hand the value, faster
--                                        (Gap-Finder only; Pre-Test ignores it)
--     • assessment_format      (text)  — W21: the exam's format/register, fed to the
--                                        Decomposer so Pre-Test seeds mirror the exam
--                                        (the exam itself is NEVER an input)
--   NULL / absent = no config → every mode behaves exactly as today (fail-soft).
--   Read-only for the code today; the prof-facing config UI is a follow-up. Scott's
--   prompts must read the injected markers before any of this changes behavior.
--
-- PART 2 — widen messages_agent_check to add 'gapfinder' and 'pretest'
--   The probe persist path currently labels every mode's exchange agent='prober'.
--   To tell the modes apart in analytics we write mode-distinct labels — but the
--   messages.agent CHECK does not allow them, so an INSERT would VIOLATE the
--   constraint and the transcript row would be lost. This is the exact
--   messages_agent_check drift that silently lost transcripts before (033/047),
--   so the constraint is widened HERE, migration-first, BEFORE any code writes the
--   new labels. The full existing allowed set is preserved verbatim + the two new
--   values appended; NULL stays allowed.
--
-- GRANTs:
--   None — PART 1 is a new COLUMN on the EXISTING probe_materials table (inherits
--   its grants; the 2026-10-30 rule is about new TABLES returning 42501). PART 2 is
--   a CHECK constraint change. No RLS change.
-- =====================================================================

-- PART 1 --------------------------------------------------------------
ALTER TABLE public.probe_materials
  ADD COLUMN IF NOT EXISTS probe_config jsonb;

COMMENT ON COLUMN public.probe_materials.probe_config IS
  '#184/#185: prof-set probe-mode config (all optional keys): gapfinder_target_areas '
  '(int, scan size), gapfinder_priority (text, focus hint), gapfinder_answer_mode '
  '(''process''|''production''), assessment_format (text, Pre-Test exam format fed to '
  'the Decomposer). NULL = no config → modes behave as today. Ships dark until Scott''s '
  'prompts read the injected markers.';

-- PART 2 --------------------------------------------------------------
ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_agent_check;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_agent_check CHECK (
    agent IS NULL OR agent = ANY (ARRAY[
      'agent1'::text,
      'agent2'::text,
      'agent3'::text,
      'prober'::text,
      'scorer'::text,
      'agent1_why_summit'::text,
      'agent2_why_summit'::text,
      'agent3_why_summit'::text,
      'master_intake'::text,
      'master_architect'::text,
      'fluency_drill'::text,
      'gapfinder'::text,   -- new (#185): Gap-Finder probe-mode exchange label
      'pretest'::text      -- new (#185): Pre-Test probe-mode exchange label
    ])
  );
