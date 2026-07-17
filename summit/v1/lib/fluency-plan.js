// =====================================================================
// Fluency Mode — Cross-Project Priority Queue (the PLANNER).
// =====================================================================
// The global "GO" queue. Architecture B — domain-blocked walk: this planner is
// READ-ONLY and ranks the user's scopes (projects + standalone sessions) by
// which have nodes due TODAY, so the frontend can walk them one domain at a
// time. The actual drilling reuses the single-scope /api/fluency/drill runtime
// UNTOUCHED — no merged queue, so cross-scope node_key collisions never arise.
//
// "Due today" = queue buckets 0/1/2 (Unknown / At-risk / Not-yet-automatic);
// Done (3) is skipped. Domain order = the EXISTING queue comparator applied to
// each domain's most-urgent due node (bucket, then withinKey) — no new ranking.
//
// Plan: notes/plans/fluency_cross_project_queue_plan.md
// =====================================================================
'use strict';

const { buildQueue, withinKey, BUCKET } = require('./fluency-queue.js');
const { isFluencyEntitled } = require('./fluency-drill.js');

function groupByNodeId(rows) {
  const out = {};
  for (const r of rows || []) {
    (out[r.node_id] = out[r.node_id] || []).push(r);
  }
  return out;
}

// PURE. entries: [{ scopeId, scopeType, queue }] where queue is buildQueue output
// ([{ node, retention, automaticity, bucket }], already sorted per scope). Keeps
// only scopes with ≥1 due node, ranks them by their most-urgent due node using
// the SAME comparator buildQueue uses within a scope. Returns the wire contract
// [{ scopeId, scopeType, dueCount }], most-urgent domain first.
function rankPlan(entries) {
  const candidates = [];
  for (const e of entries || []) {
    // due = buckets 0/1/2 (skip Done). The queue is already sorted, so due[0] is
    // this domain's most-urgent node.
    const due = (e.queue || []).filter((s) => s.bucket <= BUCKET.NOT_AUTOMATIC);
    if (due.length === 0) continue;
    candidates.push({
      scopeId: e.scopeId, scopeType: e.scopeType, dueCount: due.length, top: due[0],
    });
  }
  candidates.sort((a, b) => (a.top.bucket - b.top.bucket) || (withinKey(a.top) - withinKey(b.top)));
  return candidates.map(({ scopeId, scopeType, dueCount }) => ({ scopeId, scopeType, dueCount }));
}

// GET /api/fluency/plan — no scope param. Reads ALL of the user's fluency scopes,
// scores each with the existing queue, returns the domains that have due nodes.
// Auth + entitlement gate at the head, before any read (mirror handleFluencyDrill).
async function handleFluencyPlan(req, res, deps) {
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  // Entitlement — reuse the single-scope gate so there is ONE definition.
  if (!isFluencyEntitled(req, deps)) {
    return res.status(402).json({ error: 'not_entitled' });
  }

  // null (db error) or [] both degrade to an empty plan — never a 500 (F8).
  const scopes = (await deps.db.listFluencyScopesForUser(req.user_id)) || [];
  const allNodeIds = scopes.flatMap((s) => (s.nodes || []).map((n) => n.id));

  // Two reads total regardless of scope count; scores derive on read from the logs.
  const [repsFlat, speedFlat] = await Promise.all([
    deps.db.getFluencyRepsByNodeIds(allNodeIds),
    deps.db.getFluencySpeedItemsByNodeIds(allNodeIds),
  ]);
  const repsByNode = groupByNodeId(repsFlat);
  const speedByNode = groupByNodeId(speedFlat);

  const now = Date.now();
  const entries = scopes.map((s) => ({
    scopeId: s.scopeId,
    scopeType: s.scopeType,
    queue: buildQueue(s.nodes || [], repsByNode, speedByNode, now),
  }));

  return res.status(200).json({ plan: rankPlan(entries) });
}

module.exports = { rankPlan, handleFluencyPlan };
