// =====================================================================
// Fluency Mode — speed-round item selection (Spec C, TD6). PURE — no DB, no I/O.
// =====================================================================
// Chooses WHICH items go into a timed round. Draws the nodes where automaticity
// is the live question — the queue's NOT-automatic bucket (well-retained but not
// yet automatic; a fading node is a RETENTION problem, handled in the drill
// queue, not here) — and turns each node into conceptual speed items.
//
// TWO SOURCES for an item's (cue, target), in priority order:
//   1. THE SHARP BANK (legacy). A node's CUED sharp links, one item each. The
//      target is the learner's own crystallized sentence. A link with no stored
//      cue is skipped (no question, no item).
//   2. THE CANONICAL (#251, Scott 2026-08-07). Fluency drill v7.0 retires the
//      per-learner `sharpen` tool, so `sharp_sentence` stops being written and
//      source 1 goes dry for every node built from here on. The round now falls
//      back to the node's RECEIVED CANONICAL — cue = the node's label, target =
//      canonical_text — which is also what v7.0's drill targets, so the timed
//      round asks for the same thing the drill trained. One item per node,
//      under the reserved link key CANONICAL_LINK_KEY.
// Priority, not merge: a node that HAS cued sharp links keeps them (existing
// learners lose nothing), and only a node with none falls through to canonical.
//
// The checker (lib/fluency-speed-checker.js) decides correctness at run time.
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

// #251: reserved link_key for a canonical-sourced item. The round is stateless —
// submit re-resolves the target from (node_key, link_key) — so a canonical item
// needs a stable key that can never collide with a real sharp link_key. The
// double-underscore form is not a shape the drill agent emits.
const CANONICAL_LINK_KEY = '__canonical__';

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
    if (cued.length) {
      for (const s of cued.slice(0, cfg.maxLinksPerNode)) {
        items.push({
          nodeId: q.node.id,
          nodeKey: q.node.nodeKey,
          linkKey: s.linkKey,
          cue: s.cue,
          target: s.sharpSentence,
          kind: 'conceptual',
          source: 'sharp', // → the STRICT coverage bar: the target is their own sentence
        });
      }
    } else if (q.node.canonicalText && q.node.label) {
      // #251: no cued sharp link → ask for the canonical. Both parts are required:
      // canonicalText is what gets SCORED and label is the only question we have,
      // so a node missing either yields no item rather than an unanswerable one
      // (same F10 rule as an uncued sharp link — no question, no item).
      items.push({
        nodeId: q.node.id,
        nodeKey: q.node.nodeKey,
        linkKey: CANONICAL_LINK_KEY,
        cue: q.node.label,
        target: q.node.canonicalText,
        // Graded as conceptual regardless of the leaf's own kind. NOT an oversight:
        // wiring node.kind into the checker is a separate pedagogy call — the
        // checker's vocabulary is conceptual|terminal, so a 'recall' leaf would
        // fall through to the conceptual grader anyway (the collision Scott flagged
        // on #249). #251 asks for the read-path repoint only.
        kind: 'conceptual',
        // → the LOOSER coverage bar. The target here is authored source prose the
        // learner never wrote, so the strict "every content word" rule Scott set for
        // their own crystallized sentence does not transfer (see fluency-speed-checker).
        source: 'canonical',
      });
    }
  }
  return items;
}

module.exports = { buildSpeedRound, DEFAULT_SELECTION, CANONICAL_LINK_KEY };
