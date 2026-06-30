// Unit tests for the Probe v2 Prober (handleProbeV2Chat) — the streaming
// diagnostic turn handler. Mirrors probe-chat.js's phase handlers.
//
// Load-bearing pieces under test:
//   - buildProberMessages: the ANSWER-KEY FIREWALL — payload is the model's
//     first user message, server-injected; never from/to the client.
//   - persist gets the CLIENT messages + prober response, NEVER the payload.
//   - end_probe fired → runScoringTrigger (reuse the back-half) + phase_transition.
//   - gates: 404 (owner), 409 (non-active phase), probe_not_ready (null payload).
//
// Streaming (callModel/streamTokens) + persist are injected, so the handler is
// testable with a fake SSE-capturing res.
//
// Run: node --test tests/unit/probe-v2-prober.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handleProbeV2Chat, buildProberMessages, END_PROBE_TOOL, PROBE_V2_PHASES } = require('../../lib/probe-v2.js');

// Fake res that captures SSE writes (parses `data: {...}\n\n`) + status/json.
function makeRes() {
  const res = {
    statusCode: null,
    _json: null,
    _sse: [],
    ended: false,
    writeHead(code) { res.statusCode = code; return res; },
    write(chunk) {
      const m = /^data: (.*)\n\n$/s.exec(chunk);
      if (m) { try { res._sse.push(JSON.parse(m[1])); } catch (_) { /* non-JSON */ } }
      return true;
    },
    end() { res.ended = true; },
    status(c) { res.statusCode = c; return res; },
    json(b) { res._json = b; return res; },
  };
  return res;
}

function makeDeps(overrides = {}) {
  const calls = { callModel: [], persist: [], runScoringTrigger: [] };
  const deps = Object.assign(
    {
      isValidSessionId: () => true,
      getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_active', materialId: 'm1' }),
      getPayload: async () => ({ seeds: [{ answer: 'A' }] }),
      loadProberPrompt: () => 'PROBER PROMPT',
      callModel: async (sys, messages, opts) => { calls.callModel.push({ sys, messages, opts }); return { __stream: true }; },
      streamTokens: async () => ({ fullResponse: 'agent text', toolDetected: false }),
      persist: async (args) => { calls.persist.push(args); },
      runScoringTrigger: async (sd, args) => { calls.runScoringTrigger.push(args); return { scored: true }; },
      scoringDeps: { S: 1 },
      newEndId: () => 'end-1',
    },
    overrides,
  );
  return { deps, calls };
}

function makeReq({ userId = 'u1', sessionId = 'probe-v2-session-001', messages = [{ role: 'user', content: 'my answer' }] } = {}) {
  return { user_id: userId, body: { sessionId, messages } };
}

// ── buildProberMessages (firewall) ────────────────────────────────────
test('buildProberMessages prepends the payload as the FIRST user message (firewall)', () => {
  const out = buildProberMessages({ seeds: [{ answer: 'A' }] }, [{ role: 'assistant', content: 'open' }, { role: 'user', content: 'ans' }]);
  assert.equal(out[0].role, 'user');
  // Payload is a content BLOCK with a cache_control breakpoint (prompt-cached
  // across the session's turns) — not a bare string.
  const block = out[0].content[0];
  assert.equal(block.type, 'text');
  assert.ok(block.text.includes('answer') || block.text.includes('seeds'));
  assert.deepEqual(block.cache_control, { type: 'ephemeral' });
  assert.deepEqual(out.slice(1), [{ role: 'assistant', content: 'open' }, { role: 'user', content: 'ans' }]);
});

// ── ANSWER-SEAL (AC2) — the Prober must NEVER receive the answer key ──
// The neutrality guarantee is enforced by ABSENCE: buildProberMessages strips
// every seed/extension `answer` before the payload reaches the model. The rubric
// + problem + hierarchy + depth_target STAY (the Prober steers by them). The
// Scorer is unaffected — it builds its own message in runScorer, never via
// buildProberMessages, so it still grades against the full answer key.
// Counter-example: revert buildProberMessages to feed the raw payload → the
// answer sentinels reach the model → this test fails.
test('buildProberMessages SEALS the answer key — seed + extension answers never reach the Prober (AC2)', () => {
  const payload = {
    principle_hierarchy: [{ id: 'p1', label: 'Tax incidence', kind: 'conceptual', depends_on: [] }],
    seeds: [{
      problem: 'A 10% tax is imposed on sellers in a competitive market.',
      answer: 'ANSWER_SENTINEL_SEED',
      rubric: 'A strong answer reasons through who bears the burden via relative elasticities.',
      extensions: [{
        condition: 'Now make demand perfectly inelastic.',
        answer: 'ANSWER_SENTINEL_EXTENSION',
        rubric: 'Note the full burden shifts to buyers.',
      }],
    }],
    depth_target: 'Compute incidence from elasticities.',
  };
  const text = buildProberMessages(payload, [])[0].content[0].text;

  // The answers must be ABSENT — enforced by what is assembled, not by instruction.
  assert.ok(!text.includes('ANSWER_SENTINEL_SEED'), 'seed answer leaked to the Prober');
  assert.ok(!text.includes('ANSWER_SENTINEL_EXTENSION'), 'extension answer leaked to the Prober');

  // The steering material the Prober NEEDS must remain.
  assert.ok(text.includes('A 10% tax is imposed'), 'seed problem missing from Prober payload');
  assert.ok(text.includes('relative elasticities'), 'seed rubric missing from Prober payload');
  assert.ok(text.includes('perfectly inelastic'), 'extension condition missing from Prober payload');
  assert.ok(text.includes('Tax incidence'), 'principle hierarchy missing from Prober payload');
  assert.ok(text.includes('Compute incidence'), 'depth_target missing from Prober payload');
});

// ── gates ─────────────────────────────────────────────────────────────
test('chat: wrong phase (scoring) → 409, no SSE', async () => {
  const { deps } = makeDeps({ getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_scoring', materialId: 'm1' }) });
  const res = makeRes();
  await handleProbeV2Chat(makeReq(), res, deps);
  assert.equal(res.statusCode, 409);
});

test('chat: cross-user → 404 (no leak)', async () => {
  const { deps } = makeDeps({ getSessionMeta: async () => ({ userId: 'owner', phase: 'probe_v2_active', materialId: 'm1' }) });
  const res = makeRes();
  await handleProbeV2Chat(makeReq({ userId: 'attacker' }), res, deps);
  assert.equal(res.statusCode, 404);
});

test('chat: no auth → 401', async () => {
  const { deps } = makeDeps();
  const res = makeRes();
  await handleProbeV2Chat(makeReq({ userId: null }), res, deps);
  assert.equal(res.statusCode, 401);
});

test('chat: payload missing → SSE probe_not_ready, no model call', async () => {
  const { deps, calls } = makeDeps({ getPayload: async () => null });
  const res = makeRes();
  await handleProbeV2Chat(makeReq(), res, deps);
  assert.ok(res._sse.some((e) => e.type === 'error' && e.error === 'probe_not_ready'));
  assert.equal(calls.callModel.length, 0);
});

// ── happy path: firewall on persist ───────────────────────────────────
test('chat: payload injected to the MODEL but NOT to persist (firewall both ways)', async () => {
  const { deps, calls } = makeDeps();
  const res = makeRes();
  const req = makeReq();
  await handleProbeV2Chat(req, res, deps);
  // payload IS the model's first message
  const modelMsgs = calls.callModel[0].messages;
  assert.equal(modelMsgs[0].role, 'user');
  assert.ok(modelMsgs[0].content[0].text.includes('seeds') || modelMsgs[0].content[0].text.includes('answer'));
  // persist got the CLIENT messages (no payload) + the prober response
  assert.equal(calls.persist.length, 1);
  assert.deepEqual(calls.persist[0].messages, req.body.messages);
  assert.equal(calls.persist[0].fullResponse, 'agent text');
  // no end_probe → no scoring
  assert.equal(calls.runScoringTrigger.length, 0);
});

// ── end_probe → scoring handoff ───────────────────────────────────────
test('chat: end_probe fires → runScoringTrigger called + phase_transition SSE', async () => {
  const { deps, calls } = makeDeps({ streamTokens: async () => ({ fullResponse: 'closing', toolDetected: true }) });
  const res = makeRes();
  await handleProbeV2Chat(makeReq(), res, deps);
  assert.equal(calls.runScoringTrigger.length, 1);
  assert.deepEqual(calls.runScoringTrigger[0], { sessionId: 'probe-v2-session-001', userId: 'u1', endId: 'end-1' });
  assert.ok(res._sse.some((e) => e.type === 'phase_transition' && e.to === 'scoring'));
});

test('PROBE_V2_PHASES includes the four probe-v2 phases', () => {
  for (const p of ['probe_v2_active', 'probe_v2_scoring', 'probe_v2_report', 'probe_v2_incomplete']) {
    assert.ok(PROBE_V2_PHASES.has(p));
  }
});
