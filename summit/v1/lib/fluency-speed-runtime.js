// =====================================================================
// Fluency Mode — speed-round runtime (Spec C, the glue). Server-side handlers.
// =====================================================================
// Wires the three built pieces into a timed round:
//   selection (buildSpeedRound) → present → check (checkSpeedItem) → record
//   (appendFluencySpeedItem).
//
// NO model call anywhere — the checker is deterministic + instant, so these are
// plain JSON endpoints (not SSE like the drill). Two phases, because the timing
// happens on the client between them:
//   1. BUILD  — assemble the round, return items WITHOUT their answers.
//   2. SUBMIT — the client sends back (node_key, link_key, production, latency);
//               the server re-resolves the target, scores it, records it.
//
// STATELESS by design: no in-flight round is held server-side. Submit re-fetches
// the target from the sentence bank, so a restart mid-round loses nothing and
// there's no round-state table to manage. (A short round = a few cheap re-reads.)
//
// ANTI-CHEAT: the build response strips the `target` (the learner's own answer).
// The client only ever gets the cue; the answer it's scored against never leaves
// the server.
//
// D4 (correctness visibility): submit records correctness but returns a bare ack
// — the client shows only the *time*; the close is capacity-language, not grading.
// =====================================================================
'use strict';

const { buildSpeedRound } = require('./fluency-speed-round.js');
const { checkSpeedItem } = require('./fluency-speed-checker.js');

// scope must be exactly one of projectId / sessionId (XOR) — same shape as the drill.
function validScope(scope) {
  const hasProject = !!(scope && scope.projectId);
  const hasSession = !!(scope && scope.sessionId);
  return hasProject !== hasSession;
}

// v1 entitlement gate — mirrors the drill's stub (Spec D replaces it). Refuses at
// the head, before any read/write.
function entitled() {
  return process.env.FLUENCY_ENCODING_ENABLED === '1';
}

// AUDIT (⚠ IDOR — surfaced in cold-read 2026-07-03, fix deferred by Taylor): the
// handlers below gate on signed-in + entitled but do NOT verify the user OWNS the
// scope's project/session — listFluencyNodes filters by scope_id only, so a
// signed-in user could build/submit against another user's scope. LATENT (flag
// off) → not exploitable yet, but MUST be closed before FLUENCY_ENCODING_ENABLED
// flips. Same gap in handleFluencyDrill. Fix: an ownership check at the head
// (getProject(user_id, projectId) / getSessionMeta(sessionId).user_id === user_id).

function groupByNodeId(rows) {
  const out = {};
  for (const r of rows || []) {
    (out[r.node_id] = out[r.node_id] || []).push(r);
  }
  return out;
}

// Assemble a round for a scope: fetch nodes + logs + each node's sharp bank, then
// run the pure selection. Returns the FULL items (targets included — server-side).
async function assembleSpeedRound(deps, scope, now = Date.now()) {
  const scopeId = scope.projectId || scope.sessionId;
  const nodes = (await deps.db.listFluencyNodes({ scopeId })) || [];
  if (!nodes.length) return { items: [] };
  const nodeIds = nodes.map((n) => n.id);
  const [repsFlat, speedFlat] = await Promise.all([
    deps.db.getFluencyRepsByNodeIds(nodeIds),
    deps.db.getFluencySpeedItemsByNodeIds(nodeIds),
  ]);
  const sharpByNodeId = {};
  for (const n of nodes) {
    // eslint-disable-next-line no-await-in-loop
    sharpByNodeId[n.id] = await deps.db.getSharpSentences({ nodeId: n.id });
  }
  const items = buildSpeedRound(
    nodes, groupByNodeId(repsFlat), groupByNodeId(speedFlat), sharpByNodeId, now,
  );
  return { items };
}

// POST /api/fluency/speed-round — build a round. Returns items WITHOUT targets.
async function handleSpeedRoundBuild(req, res, deps) {
  const { scope } = req.body || {};
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  if (!validScope(scope)) return res.status(400).json({ error: 'invalid_request' });
  if (!entitled()) return res.status(402).json({ error: 'not_entitled' });
  try {
    const { items } = await assembleSpeedRound(deps, scope);
    // strip the target — the client must never see the answer it's scored against
    const clientItems = items.map((i) => ({ node_key: i.nodeKey, link_key: i.linkKey, cue: i.cue }));
    return res.json({ items: clientItems });
  } catch (err) {
    console.error(`[fluency-speed] build failed: ${err.message}`);
    return res.status(500).json({ error: 'handler_failed' });
  }
}

// POST /api/fluency/speed-round/submit — score + record one item.
async function handleSpeedRoundSubmit(req, res, deps) {
  const {
    scope, node_key: nodeKey, link_key: linkKey, production, latency_ms: latencyMs,
  } = req.body || {};
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  if (!validScope(scope) || !nodeKey || !linkKey) return res.status(400).json({ error: 'invalid_request' });
  if (!entitled()) return res.status(402).json({ error: 'not_entitled' });
  try {
    const scopeId = scope.projectId || scope.sessionId;
    const nodes = (await deps.db.listFluencyNodes({ scopeId })) || [];
    const node = nodes.find((n) => n.nodeKey === nodeKey);
    if (!node) return res.status(400).json({ error: 'unknown_node' });
    const bank = await deps.db.getSharpSentences({ nodeId: node.id });
    const entry = bank.find((s) => s.linkKey === linkKey);
    if (!entry) return res.status(400).json({ error: 'unknown_link' });

    // Deterministic scoring against the learner's OWN stored sharp link.
    const { correct } = checkSpeedItem(production || '', entry.sharpSentence, { kind: 'conceptual' });
    await deps.db.appendFluencySpeedItem({
      nodeId: node.id,
      // AUDIT: speedRoundId null in v1 — no round-id concept yet; automaticity is
      // recency-weighted over all items and doesn't need round grouping.
      speedRoundId: null,
      latencyMs: latencyMs ?? null,
      correct,
    });
    // D4: correctness stays server-side; the client shows only the time. Bare ack.
    return res.json({ recorded: true });
  } catch (err) {
    console.error(`[fluency-speed] submit failed: ${err.message}`);
    return res.status(500).json({ error: 'handler_failed' });
  }
}

module.exports = {
  handleSpeedRoundBuild,
  handleSpeedRoundSubmit,
  assembleSpeedRound,
  validScope,
};
