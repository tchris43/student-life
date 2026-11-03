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
// Streaming (streamModel/streamTokens) + persist are injected, so the handler is
// testable with a fake SSE-capturing res.
//
// Run: node --test tests/unit/probe-v2-prober.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handleProbeV2Chat, buildProberMessages, sealProberPayload, stripSeedInstructionTail, _shouldKeepBridgeValue, END_PROBE_TOOL, PROBE_V2_PHASES } = require('../../lib/probe-v2.js');

// THE PAYLOAD BLOCK, selected by its cache marker rather than by position.
//
// These assertions used to read `content.slice(-1)[0]` — "the last block is the
// payload". That stopped being true on 2026-08-24, when the Gap-Finder started
// receiving a <scan_order> block AFTER the payload. Two of them went red; the other
// two kept passing while silently reading the wrong block, which is the worse
// outcome. sealProberPayload's block is the one carrying cache_control, and that
// marker identifies it no matter what gets appended next.
const payloadBlockOf = (call) => {
  const blocks = call.messages[0].content;
  const payload = blocks.find((b) => b.cache_control);
  return (payload || blocks[blocks.length - 1]).text;
};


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
  const calls = { streamModel: [], persist: [], runScoringTrigger: [] };
  const deps = Object.assign(
    {
      isValidSessionId: () => true,
      getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_active', materialId: 'm1' }),
      getPayload: async () => ({ seeds: [{ answer: 'A' }] }),
      loadProberPrompt: () => 'PROBER PROMPT',
      streamModel: async (sys, messages, opts) => { calls.streamModel.push({ sys, messages, opts }); return { __stream: true }; },
      streamTokens: async () => ({ fullResponse: 'agent text', toolDetected: false }),
      persist: async (args) => { calls.persist.push(args); },
      runScoringTrigger: async (sd, args) => { calls.runScoringTrigger.push(args); return { scored: true }; },
      // A full-length scan: above the scorer's minimum, so an end_probe here goes to
      // scoring (a short one goes to 'incomplete' instead — see the pilot flow).
      scoringDeps: { S: 1, countExchanges: async () => 10 },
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

// ── #185 W22a — prof-set probe config injection (ships dark) ───────────
// When a material carries probe_config, buildProberMessages surfaces it as a
// labeled block BEFORE the payload, inside the SAME cached prefix (config is
// per-material, stable across turns). Absent → the message is exactly as today.
test('buildProberMessages injects a PROBE CONFIG block before the payload when config is present', () => {
  const cfg = { gapfinder_target_areas: 6, gapfinder_answer_mode: 'process' };
  const out = buildProberMessages({ seeds: [{ answer: 'A' }] }, [{ role: 'user', content: 'ans' }], cfg);
  const blocks = out[0].content;
  assert.equal(blocks.length, 2, 'config block + payload block');
  assert.match(blocks[0].text, /PROBE CONFIG/);
  assert.match(blocks[0].text, /gapfinder_answer_mode/);
  assert.equal(blocks[0].cache_control, undefined, 'config block is not the cache breakpoint');
  // The payload block stays last and keeps the cache breakpoint.
  assert.deepEqual(blocks[1].cache_control, { type: 'ephemeral' });
});

// Counter-example: if _formatProbeConfig emitted a block for empty/absent config,
// the no-config prefix would change and every existing (unconfigured) material's
// cache would bust + the message shape would differ from today.
test('buildProberMessages is byte-identical to today when config is absent/empty/non-object', () => {
  const payload = { seeds: [{ answer: 'A' }] };
  const baseline = buildProberMessages(payload, [{ role: 'user', content: 'ans' }]);
  for (const empty of [undefined, null, {}, [], 'nope', 42]) {
    const out = buildProberMessages(payload, [{ role: 'user', content: 'ans' }], empty);
    assert.equal(out[0].content.length, 1, `single block for config=${JSON.stringify(empty)}`);
    assert.deepEqual(out, baseline, `prefix must match no-config baseline for config=${JSON.stringify(empty)}`);
  }
});

test('handleProbeV2Chat fetches + injects probe_config (and works without the dep)', async () => {
  // With getProbeConfig → the config reaches buildProberMessages (visible in the
  // model messages the fake streamModel captures).
  const { deps, calls } = makeDeps({ getProbeConfig: async () => ({ gapfinder_priority: 'focus on hypothesis testing' }) });
  const res = makeRes();
  await handleProbeV2Chat(makeReq(), res, deps);
  const firstMsgBlocks = calls.streamModel[0].messages[0].content;
  assert.match(firstMsgBlocks[0].text, /focus on hypothesis testing/);

  // Without the dep (older deps object) → no throw, no config block (today's behavior).
  const { deps: bare, calls: c2 } = makeDeps(); // makeDeps has no getProbeConfig
  const res2 = makeRes();
  await handleProbeV2Chat(makeReq(), res2, bare);
  assert.equal(c2.streamModel[0].messages[0].content.length, 1, 'no config block without the dep');
});

// ── #185 W22b — bridge_value is sealed except for a process-focused Gap-Finder ──
// The bridge premise reaches the model ONLY for the Gap-Finder mode not set to exact
// answers. Pre-Test, base Prober, and Gap-Finder='production' are answer-focused and
// must never hold a value they aren't allowed to hand over.
test('_shouldKeepBridgeValue: NO mode keeps the premise any more', () => {
  // CHANGED 2026-08-13. This used to return true for a process-focused Gap-Finder.
  // bridge_value existed to feed Law 3, the hand-over premise, and Law 3 was CUT
  // from the prompt in 4074703 — grep the live prompt for "bridge" and it returns
  // nothing. The field kept shipping answer content to an agent with no instruction
  // consuming it: P13's on the DFS material is literally the recurrence
  // f(n) = f(n-1) + f(n-2) + f(n-3), the thing the learner is asked to produce.
  for (const mode of ['gapfinder', 'pretest', undefined]) {
    for (const cfg of [null, { gapfinder_answer_mode: 'process' }, { gapfinder_answer_mode: 'production' }]) {
      assert.equal(_shouldKeepBridgeValue(mode, cfg), false, `${mode}/${JSON.stringify(cfg)} must strip`);
    }
  }
  // Counter-example: any arrangement returning true re-opens a channel that hands
  // the agent answer prose no prompt rule asks it to use.
});

test('sealProberPayload strips bridge_value by default, keeps it only when asked', () => {
  const payload = {
    principle_hierarchy: [
      { id: 'p1', label: 'Contribution margin', depends_on: [], kind: 'conceptual', bridge_value: '$15 per unit' },
      { id: 'p2', label: 'Reinvestment', depends_on: ['p1'], kind: 'conceptual' },
    ],
    seeds: [{ problem: 'q', answer: 'SECRET', rubric: 'r', extensions: [] }],
    depth_target: 'd',
  };
  const stripped = sealProberPayload(payload); // default keepBridgeValue=false
  assert.equal('bridge_value' in stripped.principle_hierarchy[0], false, 'stripped by default');
  assert.equal(stripped.principle_hierarchy[0].label, 'Contribution margin', 'the rest of the principle survives');

  const kept = sealProberPayload(payload, true);
  assert.equal(kept.principle_hierarchy[0].bridge_value, '$15 per unit', 'kept when process-focused');

  // The answer seal on seeds is unaffected either way.
  assert.equal(stripped.seeds[0].answer, undefined);
  assert.equal(kept.seeds[0].answer, undefined);
  // Original payload never mutated (Scorer still reads full ground truth).
  assert.equal(payload.principle_hierarchy[0].bridge_value, '$15 per unit');
});

// ── CONTRACT TEST: the seed instruction tail (agent_feedback 60) ──────
// sealProberPayload is a shared surface — the Gap-Finder, the deep Prober and
// Pre-Test all seal through it — so this pins the invariant on the SURFACE
// rather than one test per consumer. The blast-radius pass wrote the spec:
//   Gap-Finder assumes the tail is GONE (it poses the seed out loud, so a
//     "Before coding: ..." tail becomes an unanswerable opening question)
//   Prober + Pre-Test assume the seed arrives WHOLE (they work the problem,
//     and Pre-Test may legitimately want "state the complexity")
//   Everyone assumes a trailing paragraph that poses MORE PROBLEM survives —
//     a false positive silently deletes part of what the learner is asked
//   The Scorer assumes the ORIGINAL payload is untouched (it grades against
//     ground truth and never goes through the seal)
// Counter-example: broaden SEED_INSTRUCTION_TAIL to match any trailing
// paragraph, or drop the `paras.length < 2` guard, and the second-scenario
// assertion fails. Flip stripSeedTail's default to true and the
// Prober/Pre-Test assertion fails.
test('seed instruction tail: stripped only when asked, and only when it IS a directive', () => {
  const tailSeed = 'You are given a binary tree. Find the diameter.\n\n'
    + 'Before coding: explain the key conceptual distinction in the recursion.';
  // A REAL seed whose trailing paragraph poses a second scenario, not a directive.
  const scenarioSeed = 'Return the indices of the two numbers that add up to `target`.\n\n'
    + 'Now consider a second version: the array IS sorted. Which algorithm do you use for each version, and why?';

  assert.equal(stripSeedInstructionTail(tailSeed), 'You are given a binary tree. Find the diameter.');
  assert.equal(stripSeedInstructionTail(scenarioSeed), scenarioSeed, 'a trailing SCENARIO must survive');
  assert.equal(stripSeedInstructionTail('Before coding: do the thing.'), 'Before coding: do the thing.',
    'a single-paragraph seed is never stripped to nothing');
  assert.equal(stripSeedInstructionTail(undefined), undefined, 'non-string passes through');

  const payload = { principle_hierarchy: [], seeds: [{ problem: tailSeed, answer: 'A', rubric: 'r', extensions: [] }], depth_target: 'd' };

  // Prober / Pre-Test: seed arrives WHOLE. This is the default.
  assert.equal(sealProberPayload(payload).seeds[0].problem, tailSeed);
  assert.equal(sealProberPayload(payload, false, true).seeds[0].problem, tailSeed, 'stripRubric alone must not strip the tail');

  // Gap-Finder: tail gone.
  assert.equal(sealProberPayload(payload, false, true, true).seeds[0].problem,
    'You are given a binary tree. Find the diameter.');

  // The Scorer reads the ORIGINAL — never mutated.
  assert.equal(payload.seeds[0].problem, tailSeed);
});

test('handleProbeV2Chat: EVERY mode strips the bridge premise', async () => {
  const withBridge = {
    principle_hierarchy: [{ id: 'p1', label: 'x', depends_on: [], kind: 'conceptual', bridge_value: '$15 per unit' }],
    seeds: [{ answer: 'A' }],
    depth_target: 'd',
  };
  // Pre-Test → stripped
  const pt = makeDeps({ getPayload: async () => withBridge });
  const req1 = { user_id: 'u1', body: { sessionId: 'probe-v2-session-001', messages: [{ role: 'user', content: 'a' }], probeMode: 'pretest' } };
  await handleProbeV2Chat(req1, makeRes(), pt.deps);
  const ptPayloadBlock = payloadBlockOf(pt.calls.streamModel[0]);
  assert.doesNotMatch(ptPayloadBlock, /\$15 per unit/, 'Pre-Test must not receive the bridge premise');

  // Gap-Finder → ALSO stripped as of 2026-08-13 (was the one mode that kept it)
  const gf = makeDeps({ getPayload: async () => withBridge });
  const req2 = { user_id: 'u1', body: { sessionId: 'probe-v2-session-001', messages: [{ role: 'user', content: 'a' }], probeMode: 'gapfinder' } };
  await handleProbeV2Chat(req2, makeRes(), gf.deps);
  const gfPayloadBlock = payloadBlockOf(gf.calls.streamModel[0]);
  assert.doesNotMatch(gfPayloadBlock, /\$15 per unit/, 'Gap-Finder must not receive the bridge premise either');
});

// The WIRING half of the contract above: the seal can be correct and still be
// called without the flag. Counter-example: drop `stripSeedTail` from the
// buildProberMessages call in handleProbeV2Chat and only this test goes red.
test('the Gap-Finder receives NO seed instruction tail; the deep Prober and Pre-Test still do', async () => {
  const payload = {
    principle_hierarchy: [{ id: 'p1', label: 'x', depends_on: [], kind: 'conceptual' }],
    seeds: [{
      problem: 'You are given a binary tree. Find the diameter.\n\nBefore coding: explain the key conceptual distinction.',
      answer: 'A', rubric: 'r', extensions: [],
    }],
    depth_target: 'd',
  };
  const blockFor = async (probeMode) => {
    const h = makeDeps({ getPayload: async () => payload });
    await handleProbeV2Chat(
      { user_id: 'u1', body: { sessionId: 'probe-v2-session-001', messages: [{ role: 'user', content: 'a' }], probeMode } },
      makeRes(), h.deps,
    );
    return payloadBlockOf(h.calls.streamModel[0]);
  };

  assert.doesNotMatch(await blockFor('gapfinder'), /Before coding/,
    'the Gap-Finder poses the seed out loud — the directive must be gone');
  assert.match(await blockFor('gapfinder'), /Find the diameter/, 'the problem itself survives');
  assert.match(await blockFor('pretest'), /Before coding/, 'Pre-Test works the seed and keeps it whole');
  assert.match(await blockFor('prober'), /Before coding/, 'the deep Prober keeps it whole');
});

test('the Gap-Finder receives NO seed rubric; the deep Prober and Pre-Test still do', async () => {
  const payload = {
    principle_hierarchy: [{ id: 'p1', label: 'x', depends_on: [], kind: 'conceptual' }],
    seeds: [{ problem: 'q', answer: 'A', rubric: 'Strong answer: (1) prescribes shadow mode', extensions: [{ condition: 'c', rubric: 'EXT RUBRIC' }] }],
    depth_target: 'd',
  };
  const send = async (probeMode) => {
    const h = makeDeps({ getPayload: async () => payload });
    await handleProbeV2Chat(
      { user_id: 'u1', body: { sessionId: 'probe-v2-session-001', messages: [{ role: 'user', content: 'a' }], probeMode } },
      makeRes(), h.deps,
    );
    return payloadBlockOf(h.calls.streamModel[0]);
  };

  const gf = await send('gapfinder');
  assert.doesNotMatch(gf, /shadow mode/, 'FIREWALL: the rubric IS the answer, in numbered steps');
  assert.doesNotMatch(gf, /EXT RUBRIC/, 'extension rubrics leak the same way');
  assert.match(gf, /"problem"/, 'the problem itself still reaches the scan');

  // The NEGATIVE case: the deep Prober pressure-tests depth and the rubric is what
  // steers where (spec AC2). Stripping it there would be a different regression.
  const pt = await send('pretest');
  assert.match(pt, /shadow mode/, 'Pre-Test keeps the rubric');

  // MEASURED, case lead-2 (n=6/arm, claude-sonnet-4-6): with the rubric the
  // Gap-Finder recited "the specific risk the material flags is..." in 6/6 runs and
  // passed 0/6; without it, 6/6 passed. Counter-example: restore `rubric` on the
  // Gap-Finder path and lead-2 fails again.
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
  assert.equal(calls.streamModel.length, 0);
});

// ── happy path: firewall on persist ───────────────────────────────────
test('chat: payload injected to the MODEL but NOT to persist (firewall both ways)', async () => {
  const { deps, calls } = makeDeps();
  const res = makeRes();
  const req = makeReq();
  await handleProbeV2Chat(req, res, deps);
  // payload IS the model's first message
  const modelMsgs = calls.streamModel[0].messages;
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

// ── SUPPLIED-CONTENT REGENERATE PATH (feedback 46 — leading) ──────────────
// INTEGRATION, deliberately. lib/supplied-content.js has its own unit tests, but
// a detector that is never wired is worth nothing — the probe counter shipped
// unit-green and ran DEAD through two real scans because a dep was never passed,
// and the [SCAN STATE] directive shipped unit-green and actively manufactured a
// defect. These exercise suppress -> retry -> emit through handleProbeV2Chat.

test('a supplied-content turn is discarded and regenerated; the learner sees only the retry', async () => {
  const streamed = [];
  let call = 0;
  const { deps, calls } = makeDeps({
    streamTokens: async (stream, res, toolName, meta, detectSupplied) => {
      call += 1;
      streamed.push({ call, detectSupplied, endpoint: meta && meta.endpoint });
      if (call === 1) {
        // Nothing emitted — the gate fires inside the opener buffer, before the
        // first token reaches the socket.
        return { fullResponse: '', toolDetected: false, suppliedTurn: { matched: 'The technique is', discarded: 'The technique is shadow mode — you deploy it alongside the real system.' } };
      }
      return { fullResponse: 'What would you do first, and why?', toolDetected: false };
    },
  });
  const req = { user_id: 'u1', body: { sessionId: 'probe-v2-session-001', messages: [{ role: 'user', content: 'have a small group test it?' }], probeMode: 'gapfinder' } };
  await handleProbeV2Chat(req, makeRes(), deps);

  assert.equal(streamed.length, 2, 'must retry exactly once');
  assert.equal(streamed[0].detectSupplied, true, 'first pass is gated');
  assert.equal(streamed[1].detectSupplied, false,
    'the RETRY must be ungated — a suppressed retry emits nothing and the learner gets a blank screen');
  assert.equal(streamed[1].endpoint, 'probe-prober-supplied-retry', 'retry cost is attributed separately');

  // The learner's transcript carries the REPLACEMENT, never the discarded turn.
  assert.equal(calls.persist.length, 1);
  assert.equal(calls.persist[0].fullResponse, 'What would you do first, and why?');
  assert.doesNotMatch(calls.persist[0].fullResponse, /shadow mode/,
    'FIREWALL: the discarded turn must never reach the transcript the Scorer reads');

  // The retry prompt must NAME the violation — a bare "try again" reproduces it.
  const retryMessages = calls.streamModel[1].messages;
  const note = retryMessages[retryMessages.length - 1];
  assert.equal(note.role, 'user');
  assert.match(note.content, /The technique is/, 'quotes what tripped it');
  assert.match(note.content, /not shown to the learner/i);
  assert.equal(retryMessages[retryMessages.length - 2].content,
    'The technique is shadow mode — you deploy it alongside the real system.',
    'the discarded turn is replayed as the assistant turn being corrected');
});

test('the gate is Gap-Finder only — Pre-Test and the base Prober are never gated', async () => {
  for (const probeMode of ['pretest', undefined]) {
    let sawFlag = null;
    const { deps } = makeDeps({
      streamTokens: async (s, r, t, m, detectSupplied) => { sawFlag = detectSupplied; return { fullResponse: 'text', toolDetected: false }; },
    });
    await handleProbeV2Chat(
      { user_id: 'u1', body: { sessionId: 'probe-v2-session-001', messages: [{ role: 'user', content: 'a' }], probeMode } },
      makeRes(), deps,
    );
    assert.equal(sawFlag, false, `${probeMode || 'base prober'} must not be gated`);
  }
  // Those agents pressure-test one mandate and legitimately reference the
  // scenario; the stems were calibrated on Gap-Finder turns and would misfire.
});

test('a clean turn never triggers a retry', async () => {
  let n = 0;
  const { deps } = makeDeps({
    streamTokens: async () => { n += 1; return { fullResponse: 'What did you mean by that?', toolDetected: false, suppliedTurn: null }; },
  });
  await handleProbeV2Chat(
    { user_id: 'u1', body: { sessionId: 'probe-v2-session-001', messages: [{ role: 'user', content: 'a' }], probeMode: 'gapfinder' } },
    makeRes(), deps,
  );
  assert.equal(n, 1, 'no extra model call on the happy path — the retry is failure-path only');
});
