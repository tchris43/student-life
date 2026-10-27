// ==== Evidence record — the one shape every mode's grader hands the rest of Summit ====
// PUBLIC API
//   checkEvidence(record) -> record   throws EvidenceShapeError on any envelope breach
//   STATUSES, LANES
// USED BY: db.persistProbeReports (the only writer of sessions.evidence)
// TO CHANGE: a new status or lane is a ruling (#136) first; then here; consumers branch on these.
// ====
// =====================================================================
// lib/probe/evidence.js — the shared evidence envelope (CM-08, rulings #136, #163)
// =====================================================================
//
// IN ONE LINE: code acts on two fixed fields per finding — `status` (one of four) and
// `lane` (fluency | syllabus) — and everything mode-specific rides inside as text the
// project designer reads, never as fields code branches on.
//
//   { mode: 'challenge',
//     items: [ { status: 'missed', lane: 'syllabus',
//                kind: 'wrong_turn', label: 'Complexity of a DP',     ← the mode's own words
//                said: 'O(n) time and space',                         ← learner words, optional
//                extras: { ... } } ] }                                ← anything else, optional
//
// Stored on sessions.evidence (migration 112). A record that breaks the envelope is
// refused at the write, so no consumer ever sees a fifth status.
// =====================================================================
'use strict';

const STATUSES = Object.freeze(['shown', 'shown_with_help', 'missed', 'not_asked']);
const LANES = Object.freeze(['fluency', 'syllabus']);

class EvidenceShapeError extends Error {
  constructor(message) { super(`evidence record: ${message}`); this.name = 'EvidenceShapeError'; }
}

function checkEvidence(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new EvidenceShapeError('not an object');
  if (typeof record.mode !== 'string' || !record.mode) throw new EvidenceShapeError('no mode');
  if (!Array.isArray(record.items)) throw new EvidenceShapeError('items is not a list');
  record.items.forEach((it, i) => {
    if (!it || typeof it !== 'object') throw new EvidenceShapeError(`item ${i} is not an object`);
    if (!STATUSES.includes(it.status)) throw new EvidenceShapeError(`item ${i} has status ${JSON.stringify(it.status)}`);
    if (!LANES.includes(it.lane)) throw new EvidenceShapeError(`item ${i} has lane ${JSON.stringify(it.lane)}`);
    if (typeof it.kind !== 'string' || typeof it.label !== 'string' || !it.label) throw new EvidenceShapeError(`item ${i} needs a kind and a label`);
    if (it.said != null && typeof it.said !== 'string') throw new EvidenceShapeError(`item ${i} said is not text`);
  });
  return record;
}

module.exports = { checkEvidence, EvidenceShapeError, STATUSES, LANES };
