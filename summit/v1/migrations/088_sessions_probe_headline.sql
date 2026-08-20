-- =====================================================================
-- 088 — sessions.probe_headline: the one sentence the report opens on
-- =====================================================================
-- IN ONE LINE: the probe report's new arrival screen leads with a sentence
-- naming what this learner can do and what they can't, and nothing the Scorer
-- emits today can fill that slot.
--
-- CONTEXT (2026-08-20). The report used to open on note 1 of N. It now opens on
-- an ARRIVAL SCREEN — the score, the read, and the whole principle map — before
-- handing off to the note stepper. The largest thing on that screen is one
-- sentence, and it is the line every learner reads whether or not they read
-- anything else.
--
-- WHAT WAS THERE INSTEAD. The slot fell back to gvBand().desc (probe.html):
-- fixed band text, the SAME sentence for every learner in the band —
--   "The understanding is forming — real in places, with holes still to close."
-- Honest, and useless as a read. The Scorer already writes a per-learner
-- headline well one level down (`belief_short` on each misconception card, at
-- most 9 words, in the learner's own vocabulary); this asks for the same craft
-- once at the top of the report.
--
-- WHY A COLUMN AND NOT A PARSE. The old gap view got its per-principle labels by
-- REGEX-SCRAPING the Scorer's markdown for headings shaped `**P1 — Name**`. A
-- report worded differently matched nothing and rendered as an unstructured wall
-- with every stored score unused (live: probe-v2-fc41a329 — 8 scores, none
-- reached the screen). That is exactly why `name`/`blurb` became FIELDS. A
-- headline scraped out of prose would re-introduce the same failure on the most
-- visible line in the product. So: a field, stored.
--
-- SCHEMA-CHOICE NOTES
--   - text, NULLABLE, no default, no backfill. NULL = scored before this shipped,
--     or the Scorer emitted none. The renderer falls back to the band sentence,
--     so NULL costs the personalisation and nothing else. Additive posture, same
--     as 069/072/076/078/080.
--   - No length CHECK. The cap belongs at write time in code, where an over-long
--     headline can be trimmed to a readable one, not at the constraint layer
--     where it would fail the whole close path on a cosmetic overrun. Same
--     reasoning as 075/078/079/080.
--   - OPTIONAL IN THE TOOL SCHEMA TOO. `lecture_score` has sat NULL since #51
--     because a required field the prompt does not emit writes NO score at all
--     (record_score is a forced tool call). A headline is worth less than a
--     report, so it must never be able to cost one.
--   - No new GRANT: service_role already holds the sessions grants and a new
--     column inherits the table's. The consenting_* research views are SELECT
--     s.*, so they pick it up on their next rebuild. (The 2026-10-30 rule is
--     about new TABLES.)
--
-- FIREWALL: learner-facing, like probe_student_report. It carries no answer key
-- and no mechanism — it names where the learner stands, not what the material
-- says. It must never be sourced from the prof_report.
--
-- NUMBERING — this was authored as 087 and renumbered to 088 on 2026-08-20: a
-- concurrent agent had already taken 087 for canonical_nodes (#128), which is
-- referenced from db.js and canonical-shared-layer.test.js. Both were applied to
-- the live DB under their original names; they touch different tables, so nothing
-- clashed there. Renumbering here is a repo-ordering fix only — there is no
-- migration ledger, and ADD COLUMN IF NOT EXISTS makes a re-run a no-op.
--
-- DEPLOY ORDER — apply BEFORE the code lands. A missing column makes the close
-- path's UPDATE fail, which costs the learner the whole report.
-- =====================================================================

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_headline text;  -- Scorer writes; arrival screen reads (088)

COMMENT ON COLUMN public.sessions.probe_headline IS
  'The one learner-facing sentence the probe report''s arrival screen opens on (migration 088, '
  '2026-08-20): what this learner can do, and what they cannot do yet. Written by the Scorer as '
  'an OPTIONAL field on its report tool, read by the arrival screen in public/probe.html. '
  'Deliberately optional — a required field the prompt does not emit writes no report at all '
  '(see lecture_score / shared-todo #51). NULL = scored before this shipped, or none emitted; '
  'the renderer falls back to fixed band text. Learner-facing: never sourced from prof_report.';
