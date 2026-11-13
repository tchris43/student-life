// ==== Session Review — the project path's input (item 7, S7) ====
// PUBLIC API
//   projectReviewInput({ sessionId, transcript, master, sessionIndex }) -> reviewSession input | null
// A project session has no per-turn seed or rubric, so the reference is THIS session's units from the plan
// (curriculum[sessionIndex].units): each unit's canonical text and leaves, plus the plan's transfer problem
// when the plan supplies one. The principles are those units. Null when the plan has no units for the session.
// NOT included: other sessions' units, decomposed_source_material.
// Turns about no principle (the interest question, intake, "ok" inside teaching) are not cut here: they touch
// no principle, so reviewSession lists them in `unscored` (Taylor Q3b [ASSUMED-pending-Scott]).
// The caller passes the transcript it already scores (scoreSession drops the Indictment Close, A22).
// TO CHANGE: SCORING_INSTRUCTIONS is PROMPT CONTENT, approved by Taylor 2026-11-13.
'use strict';

// PROMPT CONTENT — approved by Taylor 2026-11-13 (notes/session_review_wording_2026-11-13.md). Change only with his approval.
const SCORING_INSTRUCTIONS = 'You grade one teaching session of a course: the tutor teaches, asks, and closes with a transfer problem.';
const ROLES = { asker: 'TUTOR', learner: 'STUDENT' };

function unitSheet(u) {
  const parts = [`## ${u.unit_id} — ${u.label || u.unit_id}`];
  const canon = u.canonical_branch && u.canonical_branch.canonical_text;
  if (canon) parts.push(`Principle: ${canon}`);
  for (const leaf of Array.isArray(u.leaves) ? u.leaves : []) {
    if (leaf && leaf.label && leaf.canonical_text) parts.push(`${leaf.label}: ${leaf.canonical_text}`);
  }
  return parts.join('\n');
}

function transferSheet(tp) {
  if (!tp || typeof tp !== 'object') return null;
  const parts = ['## Transfer problem (from the plan)'];
  if (Array.isArray(tp.items)) parts.push(`Items: ${tp.items.join(', ')}`);
  if (tp.capacity != null) parts.push(`Capacity: ${tp.capacity}`);
  if (tp.ask) parts.push(`Ask: ${tp.ask}`);
  if (tp.verified) parts.push(`Checked answer: ${tp.verified}`);
  return parts.join('\n');
}

function projectReviewInput({ sessionId, transcript, master, sessionIndex }) {
  if (!master || !Array.isArray(master.decomposition) || !Array.isArray(master.curriculum)) return null;
  const entry = master.curriculum.find((c) => c && c.session_index === sessionIndex);
  const ids = entry && Array.isArray(entry.units) ? entry.units : [];
  const units = ids.map((id) => master.decomposition.find((u) => u && u.unit_id === id)).filter(Boolean);
  if (!units.length) return null;
  return {
    mode: 'project',
    sessionId,
    transcript,
    reference: [...units.map(unitSheet), transferSheet(entry.transfer_problem)].filter(Boolean).join('\n\n'),
    scoring: { instructions: SCORING_INSTRUCTIONS, roles: ROLES },
    principles: units.map((u) => ({ id: u.unit_id, label: u.label || u.unit_id })),
  };
}

module.exports = { projectReviewInput };
