// ==== Jev slice — each principle's learner turns, for the Jev scorer (#378) ====
// PUBLIC API
//   sliceLearnerTurns(transcript, payload) → {
//     byUnit: { [unit_id]: { turns: [{ id, content }], turnIds: [id] } },
//     untagged: number,   // learner turns that went into EVERY slice
//     wholeTranscript: boolean,  // true when no turn could be attributed at all
//   }
// USED BY: the Jev scorer replay harness (dark). Nothing live.
// =====================================================================
//
// IN ONE LINE: a learner turn belongs to the principle the PROBER's previous
// question was about; a turn we can't attribute goes into every principle's slice.
//
// WHY THE PREVIOUS PROBER TURN. One stored exchange is (learner reply, prober's next
// question), and the classifier tags the prober row with the principle THAT question
// probes (migration 115). The learner's reply in that same exchange answers the
// question BEFORE it — so attribution walks the transcript in order and carries the
// last prober tag forward.
//
// WHY UNTAGGED GOES EVERYWHERE (ruling #178). Sessions before migration 115 have no
// tags at all, and a tag write can fail. A wider slice can only let Jev credit a step
// the learner really stated somewhere; a wrong narrow slice silently marks it absent
// and lowers the score. So: never guess, widen.
//
// AUDIT: the Gap-Finder classifier may name a LEAF (the prober's legacy view lists
// leaves as principles, lib/probe-legacy-view.js). A leaf maps to its parent node.
// An id that is neither a node nor a leaf counts as untagged.
'use strict';

const { _stripFailedTurns } = require('./modes/gapfinder/grading.js');

function _unitIndex(payload) {
  const nodes = payload && Array.isArray(payload.decomposition) ? payload.decomposition : [];
  const units = [];
  const toUnit = new Map();
  for (const node of nodes) {
    if (!node || typeof node.unit_id !== 'string') continue;
    units.push(node.unit_id);
    toUnit.set(node.unit_id, node.unit_id);
    for (const leaf of Array.isArray(node.leaves) ? node.leaves : []) {
      if (leaf && typeof leaf.leaf_key === 'string' && !toUnit.has(leaf.leaf_key)) toUnit.set(leaf.leaf_key, node.unit_id);
    }
  }
  return { units, toUnit };
}

function sliceLearnerTurns(transcript, payload) {
  const { units, toUnit } = _unitIndex(payload);
  const byUnit = Object.fromEntries(units.map((u) => [u, { turns: [], turnIds: [] }]));
  let current = null;
  let untagged = 0;
  let tagged = 0;

  for (const m of _stripFailedTurns(transcript)) {
    if (!m) continue;
    if (m.role === 'assistant') {
      current = (typeof m.principleId === 'string' && toUnit.get(m.principleId)) || null;
      continue;
    }
    if (m.role !== 'user' || typeof m.content !== 'string' || !m.content.trim()) continue;
    const turn = { id: m.id ?? null, content: m.content };
    const targets = current ? [current] : units;
    if (current) tagged += 1; else untagged += 1;
    for (const u of targets) {
      byUnit[u].turns.push(turn);
      if (turn.id != null) byUnit[u].turnIds.push(turn.id);
    }
  }
  return { byUnit, untagged, wholeTranscript: tagged === 0 };
}

module.exports = { sliceLearnerTurns };
