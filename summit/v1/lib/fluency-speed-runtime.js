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

const { buildSpeedRound, CANONICAL_LINK_KEY } = require('./fluency-speed-round.js');
const { checkSpeedItem } = require('./fluency-speed-checker.js');
const { ownsScope } = require('./fluency-scope.js');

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

// ✅ IDOR closed (2026-07-03): each handler verifies scope ownership via
// ownsScope (project → getProject filters by user_id; session → user_id match)
// right after the entitlement gate, before any scoped read/write. Same fix in
// handleFluencyDrill.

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
  const speedByNodeId = groupByNodeId(speedFlat);
  const items = buildSpeedRound(nodes, groupByNodeId(repsFlat), speedByNodeId, sharpByNodeId, now);
  // "beat your time": attach each node's fastest CORRECT latency so far (or null).
  return { items: items.map((it) => ({ ...it, prevBestMs: bestCorrectLatency(speedByNodeId[it.nodeId]) })) };
}

// Fastest latency among a node's CORRECT speed items — the time to beat. null if none.
function bestCorrectLatency(rows) {
  let best = null;
  for (const r of rows || []) {
    if (r.correct && typeof r.latency_ms === 'number' && (best === null || r.latency_ms < best)) best = r.latency_ms;
  }
  return best;
}

// POST /api/fluency/speed-round — build a round. Returns items WITHOUT targets.
async function handleSpeedRoundBuild(req, res, deps) {
  const { scope } = req.body || {};
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  if (!validScope(scope)) return res.status(400).json({ error: 'invalid_request' });
  if (!entitled()) return res.status(402).json({ error: 'not_entitled' });
  if (!(await ownsScope(deps, req.user_id, scope))) return res.status(403).json({ error: 'forbidden' });
  try {
    const { items } = await assembleSpeedRound(deps, scope);
    // strip the target — the client must never see the answer it's scored against;
    // carry prev_best_ms so the UI can show "beat your time".
    const clientItems = items.map((i) => ({ node_key: i.nodeKey, link_key: i.linkKey, cue: i.cue, prev_best_ms: i.prevBestMs ?? null }));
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
  if (!(await ownsScope(deps, req.user_id, scope))) return res.status(403).json({ error: 'forbidden' });
  try {
    const scopeId = scope.projectId || scope.sessionId;
    const nodes = (await deps.db.listFluencyNodes({ scopeId })) || [];
    const node = nodes.find((n) => n.nodeKey === nodeKey);
    if (!node) return res.status(400).json({ error: 'unknown_node' });
    // Re-resolve the target the same two ways buildSpeedRound sourced it, in the
    // same priority order: a real sharp link first, then #251's canonical fallback
    // under the reserved key. Bank-first means a (vanishingly unlikely) stored link
    // actually named `__canonical__` still resolves to itself rather than being
    // shadowed — build and submit stay in agreement, which is what makes the
    // stateless round safe.
    const bank = await deps.db.getSharpSentences({ nodeId: node.id });
    const entry = bank.find((s) => s.linkKey === linkKey);
    const target = entry
      ? entry.sharpSentence
      : (linkKey === CANONICAL_LINK_KEY ? node.canonicalText : null);
    // Which bar this is held to. Derived the SAME way the target was, so build and
    // submit can't drift: a bank hit is the learner's own sentence (strict), the
    // reserved key is authored source prose (looser). See fluency-speed-checker.
    const source = entry ? 'sharp' : 'canonical';
    // Null target ⇒ this item was never buildable, so scoring it would record an
    // automaticity data point against nothing. 400 instead (unchanged behavior for
    // a bad link_key; a canonical item whose node lost its canonical_text mid-round
    // now lands here too rather than being silently graded against an empty string,
    // which the checker's empty-target rule would score CORRECT).
    if (!target) return res.status(400).json({ error: 'unknown_link' });

    // Deterministic scoring. Conceptual grading for both sources — see the note in
    // buildSpeedRound: the leaf `kind` is deliberately not wired into the checker here.
    const { correct } = checkSpeedItem(production || '', target, { kind: 'conceptual', source });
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
