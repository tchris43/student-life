// ==== Jev report cards — the click-through gap report's data (DARK) ====
// PUBLIC API
//   buildReportCards(principleResults, nodes) → { student: [card], professor: [card] }
//     student card:   { principle_id, name, status: clear | building | not_yet | different_question }
//     professor card: { principle_id, name, status, k, n, score, label, links: [{ step_key, element, verdict, p }] }
// USED BY: nothing live yet (the Jev report page, when it is wired).
// HIDES: how a scored principle becomes a status, and what each audience may see.
// =====================================================================
//
// FIREWALL: a student card never carries a number or a link name. A link name such as
// "lower-order terms drop" can hand over the answer to the very gap it marks, so link-level
// detail is professor-only. Built from the record alone: no model call, same input → same cards.
'use strict';

const PARTIAL_LABEL = 'different question asked — partial evidence';

function _status(r) {
  if (r.partial === true) return 'different_question';
  if (r.gapClass === 'none') return 'clear';
  return r.k > 0 ? 'building' : 'not_yet';
}

function buildReportCards(principleResults, nodes) {
  const byId = new Map((nodes || []).map((n) => [n.unit_id, n]));
  const student = [];
  const professor = [];
  for (const r of principleResults) {
    const node = byId.get(r.unit_id);
    if (!node || (r.omitted && !r.partial)) continue;
    const name = node.name || r.unit_id;
    const status = _status(r);
    const element = new Map((node.scoring_path || []).map((s) => [s.step_key, s.element]));
    student.push({ principle_id: r.unit_id, name, status });
    professor.push({
      principle_id: r.unit_id, name, status, k: r.k, n: r.n, score: r.score,
      label: r.partial ? PARTIAL_LABEL : null,
      links: r.stepVerdicts.map((v) => ({ step_key: v.step_key, element: element.get(v.step_key) || v.step_key, verdict: v.verdict, p: v.p })),
    });
  }
  return { student, professor };
}

module.exports = { buildReportCards };
