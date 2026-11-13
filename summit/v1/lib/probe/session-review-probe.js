// ==== Session Review — the probe path's input (item 7, S3) ====
// PUBLIC API
//   probeReviewInput({ sessionId, transcript, payload }) -> reviewSession input | null
// The probe's carve becomes the reference sheet: each unit's label, canonical text, seed (problem, code, answer,
// rubric) and extensions. The principles are the carve's units (Taylor Q3a: ids come from the decomposed material).
// Null when the payload has no units, so the caller skips the review instead of grading against nothing.
// NOT included: decomposed_source_material (the whole source, ~100 KB; the reviewer grades against the keys).
// Intake turns in a first-session probe need no cut here: they touch no principle, so reviewSession lists them
// in `unscored` (Taylor Q3b [ASSUMED-pending-Scott]).
// TO CHANGE: SCORING_INSTRUCTIONS is PROMPT CONTENT, approved by Taylor 2026-11-13.
'use strict';

// PROMPT CONTENT — approved by Taylor 2026-11-13 (notes/session_review_wording_2026-11-13.md). Change only with his approval.
const SCORING_INSTRUCTIONS = 'You grade a placement probe: a short scan where the prober asks one or two questions per principle.';
const ROLES = { asker: 'PROBER', learner: 'STUDENT' };

const line = (label, v) => (typeof v === 'string' && v.trim() ? `${label}: ${v.trim()}` : null);

function unitSheet(u) {
  const seed = u.seed || {};
  const parts = [
    `## ${u.unit_id} — ${u.label || u.unit_id}`,
    line('Principle', u.canonical_branch && u.canonical_branch.canonical_text),
    line('Seed problem', seed.problem),
    line('Seed code', seed.code),
    line('Seed answer', seed.answer),
    line('Seed rubric', seed.rubric),
  ];
  (Array.isArray(seed.extensions) ? seed.extensions : []).forEach((e, i) => {
    if (!e) return;
    parts.push(line(`Extension ${i + 1}`, e.condition), line(`Extension ${i + 1} answer`, e.answer), line(`Extension ${i + 1} rubric`, e.rubric));
  });
  return parts.filter(Boolean).join('\n');
}

function probeReviewInput({ sessionId, transcript, payload }) {
  const units = payload && Array.isArray(payload.decomposition) ? payload.decomposition.filter((u) => u && typeof u.unit_id === 'string') : [];
  if (!units.length) return null;
  return {
    mode: 'probe',
    sessionId,
    transcript,
    reference: units.map(unitSheet).join('\n\n'),
    scoring: { instructions: SCORING_INSTRUCTIONS, roles: ROLES },
    principles: units.map((u) => ({ id: u.unit_id, label: u.label || u.unit_id })),
  };
}

module.exports = { probeReviewInput };
