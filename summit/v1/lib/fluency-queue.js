// =====================================================================
// Fluency Mode — the queue / prioritizer (Spec C slice 2, T10). PURE — no DB.
// =====================================================================
// Orders the drillable nodes into a "what's due" recommendation using the two
// slice-1 scores (retention + automaticity), via lean-B buckets:
//   0 Unknown · 1 At-risk · 2 Not-yet-automatic · 3 Done
// A prioritizer, not a gatekeeper — the caller may ignore this order and let
// the learner select any node/group (free selection is the runtime's job).
//
// Scores are computed on read from the logs (full-derive), so config tuning
// re-applies for free. Thresholds live in config.thresholds ([SCOTT]).
// =====================================================================
'use strict';

const { computeRetention, computeAutomaticity, DEFAULT_CONFIG, UNKNOWN } = require('./fluency-strength.js');

const BUCKET = { UNKNOWN: 0, AT_RISK: 1, NOT_AUTOMATIC: 2, DONE: 3 };

// lean-B bucket for a node from its two scores.
function classify(retention, automaticity, config = DEFAULT_CONFIG) {
  const t = config.thresholds;
  if (retention === UNKNOWN) return BUCKET.UNKNOWN;             // never drilled / originate item
  if (retention < t.retentionFloor) return BUCKET.AT_RISK;      // about to forget — the floor
  if (automaticity === UNKNOWN || automaticity < t.automaticityTarget) {
    return BUCKET.NOT_AUTOMATIC;                                // retained but not confirmed automatic
  }
  return BUCKET.DONE;                                           // retained + automatic
}

// Within a bucket, lower key = higher priority.
function withinKey(s) {
  if (s.bucket === BUCKET.AT_RISK) {
    return s.retention === UNKNOWN ? -Infinity : s.retention;          // closest to lost first
  }
  if (s.bucket === BUCKET.NOT_AUTOMATIC) {
    return s.automaticity === UNKNOWN ? -Infinity : s.automaticity;    // least automatic first
  }
  return s.retention === UNKNOWN ? -Infinity : s.retention;            // 0/3: by retention
}

// Orders the drillable nodes by lean-B priority. PURE.
// nodes: [{ id, ... }]; repsByNodeId / speedByNodeId: { [nodeId]: rows[] }.
// Returns [{ node, retention, automaticity, bucket }] top-first. [] if no nodes.
// applySharpenDue (default true): raise a routed term/polish gap's due-ness. The
// speed round passes FALSE — it selects the EXACT NOT_AUTOMATIC bucket, so bumping
// a marked node to At-risk would EJECT it from the speed round (an automaticity
// selection), the opposite of intended. The bump is a due-ness/ordering concern
// (drill queue + planner), not an automaticity-selection one. (#195 item 7)
function buildQueue(nodes, repsByNodeId = {}, speedByNodeId = {}, now, config = DEFAULT_CONFIG, applySharpenDue = true) {
  if (!Array.isArray(nodes) || nodes.length === 0) return [];
  const scored = nodes.map((node) => {
    const retention = computeRetention(repsByNodeId[node.id] || [], now, config);
    const automaticity = computeAutomaticity(speedByNodeId[node.id] || [], now, config);
    let bucket = classify(retention, automaticity, config);
    // #195 item 7: a routed term/polish gap marks the node `sharpenDue` — raise its
    // due-ness so it surfaces even if strength math would call it Done / Not-yet-
    // automatic. PROMOTE-only (never demotes an already-higher Unknown/At-risk).
    // Backward-compatible: a node without the field (a caller that doesn't select
    // sharpen_due) is unaffected.
    if (applySharpenDue && node.sharpenDue && bucket > BUCKET.AT_RISK) bucket = BUCKET.AT_RISK;
    return { node, retention, automaticity, bucket };
  });
  // Sort by bucket; on a tie (same bucket), by the within-bucket score.
  // JS sort is stable, so equal items keep their original order.
  return scored.sort((a, b) => (a.bucket - b.bucket) || (withinKey(a) - withinKey(b)));
}

module.exports = { buildQueue, classify, withinKey, BUCKET };
