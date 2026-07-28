// =====================================================================
// Fluency Mode — speed-round item selection (Spec C, TD6). PURE — no DB, no I/O.
// =====================================================================
// Chooses WHICH items go into a timed round. Draws the nodes where automaticity
// is the live question — the queue's NOT-automatic bucket (well-retained but not
// yet automatic; a fading node is a RETENTION problem, handled in the drill
// queue, not here) — and turns each node's CUED sharp links into conceptual
// speed items. A link with no stored cue is skipped (no question, no item).
//
// The scored target for each item is the learner's own sharp sentence; the
// checker (lib/fluency-speed-checker.js) decides correctness at run time.
//
// v1 scope + deferrals (see the plan):
//   - CONCEPTUAL items only. Terminal/recall items need their own (cue, answer)
//     store — deferred.
//   - Rotation is WITHIN-round (each cued link asked once, capped). True
//     cross-session per-link rotation (AC6) needs the speed item to record which
//     link it tested — `fluency_speed_items` has no `link_key` today — so that's
//     a later enhancement (a migration + per-link automaticity).
// =====================================================================
'use strict';

const { buildQueue, BUCKET } = require('./fluency-queue.js');

const DEFAULT_SELECTION = {
  maxNodes: 8, // top-N not-yet-automatic nodes to draw from [SCOTT/#50]
  maxLinksPerNode: 4, // cap conceptual items per node so one node can't dominate [SCOTT/#50]
};

// buildSpeedRound: PURE. Returns the ordered list of speed items for the round.
//   nodes:          [{ id, nodeKey, ... }]  (listFluencyNodes)
//   repsByNodeId:   { [nodeId]: rows[] }    (for retention)
//   speedByNodeId:  { [nodeId]: rows[] }    (for automaticity)
//   sharpByNodeId:  { [nodeId]: [{ linkKey, sharpSentence, cue, ... }] } (getSharpSentences)
// Returns [{ nodeId, nodeKey, linkKey, cue, target, kind: 'conceptual' }].
function buildSpeedRound(nodes, repsByNodeId = {}, speedByNodeId = {}, sharpByNodeId = {}, now, config = {}) {
  const cfg = { ...DEFAULT_SELECTION, ...config };
  // applySharpenDue=false: the speed round selects the EXACT NOT_AUTOMATIC bucket,
  // so a term/polish-gap bump (→ At-risk) must NOT apply here or it would eject the
  // marked node from the round (#195 item 7). The bump belongs to the drill queue +
  // planner (ordering), not automaticity selection.
  const queue = buildQueue(nodes, repsByNodeId, speedByNodeId, now, undefined, false);
  // AC7: well-retained but not-yet-automatic. UNKNOWN-automaticity (never speed-
  // tested) retained nodes fall in this bucket too — exactly the ones to measure.
  const candidates = queue
    .filter((q) => q.bucket === BUCKET.NOT_AUTOMATIC)
    .slice(0, cfg.maxNodes);

  const items = [];
  for (const q of candidates) {
    const bank = sharpByNodeId[q.node.id] || [];
    const cued = bank.filter((s) => s.cue); // F10: a link with no cue is not an item
    for (const s of cued.slice(0, cfg.maxLinksPerNode)) {
      items.push({
        nodeId: q.node.id,
        nodeKey: q.node.nodeKey,
        linkKey: s.linkKey,
        cue: s.cue,
        target: s.sharpSentence,
        kind: 'conceptual',
      });
    }
  }
  return items;
}

module.exports = { buildSpeedRound, DEFAULT_SELECTION };
