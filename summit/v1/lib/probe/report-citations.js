// ==== Report citations — the writer cites, code quotes (#394 change 4, DARK) ====
// PUBLIC API
//   resolveCitations(reportText, transcript) → { segments, rejected }
//     segments: [{ text } | { quote, turnId }] in order. The learner's exact words only ever
//               appear as a { quote } segment, so a caller cannot render them as HTML by accident.
//     rejected: ids the writer cited that are not a learner turn in this session. A caller
//               must not show a report with any rejected id.
// USED BY: nothing live yet (the Jev report writer, when it is wired).
// HIDES: the citation syntax and which turns may be cited.
// =====================================================================
//
// WHY: the writer never quotes the learner. A model that quotes can paraphrase, merge two
// answers, or attribute the Prober's words to the student. The writer writes [turn N]; this
// file puts the real words there, and refuses ids that are not a learner turn.
// BORDER: pure and idempotent; only the exact form "[turn N]" counts as a citation.
'use strict';

const CITATION = /\[turn (\d+)\]/g;

function resolveCitations(reportText, transcript) {
  const learner = new Map((transcript || [])
    .filter((m) => m && m.role === 'user' && typeof m.content === 'string' && m.id != null)
    .map((m) => [Number(m.id), m.content]));
  const text = String(reportText);
  const segments = [];
  const rejected = [];
  let last = 0;
  for (const m of text.matchAll(CITATION)) {
    const id = Number(m[1]);
    if (m.index > last) segments.push({ text: text.slice(last, m.index) });
    if (learner.has(id)) segments.push({ quote: learner.get(id), turnId: id });
    else { rejected.push(id); segments.push({ text: m[0] }); }
    last = m.index + m[0].length;
  }
  if (last < text.length || !segments.length) segments.push({ text: text.slice(last) });
  return { segments, rejected };
}

module.exports = { resolveCitations };
