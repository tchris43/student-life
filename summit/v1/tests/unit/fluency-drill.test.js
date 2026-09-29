// @covers C5 (seeded from risk_register.md — claim not yet confirmed by a human)
// Tests for the Fluency drill runtime (Spec C — Drill Runtime, TD1+TD2).
//
// The module takes INJECTED deps (streamModel, db), so the whole runtime is
// testable in-process with plain fakes — no global mock-anthropic needed. A
// fake Anthropic stream feeds streamDrillTurn / runDrill the exact SDK event
// shapes; a fake res captures SSE writes; a spy db records helper calls.
//
// CHARACTERIZATION discipline: the code is written, so each test documents its
// counter-example (CE) — the code change that would break it.
//
// Run: node --test tests/unit/fluency-drill.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const drill = require('../../lib/fluency-drill.js');
const db = require('../../db.js');

const {
  streamDrillTurn, buildDispatch, buildDrillContext, runDrill, handleFluencyDrill,
  DRILL_TOOLS, TOOL_NAMES, MAX_TOOL_HOPS,
} = drill;

// ---------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------

// Fake Anthropic stream: one JSON event per reader.read(), opened through the REAL
// model-stream border — streamDrillTurn reads turns, not SDK objects, since
// 2026-09-26. The real-SDK version of the drill's streams is in tests/contracts/.
const { openTurn } = require('../../lib/model-stream.js');
function fakeStream(events) {
  const enc = new TextEncoder();
  let i = 0;
  return openTurn({
    toReadableStream() {
      return {
        getReader() {
          return {
            read() {
              if (i >= events.length) return Promise.resolve({ done: true, value: undefined });
              return Promise.resolve({ done: false, value: enc.encode(JSON.stringify(events[i += 1, i - 1])) });
            },
          };
        },
      };
    },
  });
}

// Build the event list for one streamed turn.
// tools: [{ index, id, name, inputStr | inputChunks[] }]. stop_reason is
// 'tool_use' when tools present, else 'end_turn' — unless overridden.
function turnEvents(text, tools = [], stopOverride) {
  const evts = [];
  if (text) {
    evts.push({ type: 'content_block_start', index: 0, content_block: { type: 'text' } });
    evts.push({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
    evts.push({ type: 'content_block_stop', index: 0 });
  }
  for (const t of tools) {
    evts.push({ type: 'content_block_start', index: t.index, content_block: { type: 'tool_use', id: t.id, name: t.name } });
    const chunks = t.inputChunks || [t.inputStr];
    for (const c of chunks) {
      evts.push({ type: 'content_block_delta', index: t.index, delta: { type: 'input_json_delta', partial_json: c } });
    }
    evts.push({ type: 'content_block_stop', index: t.index });
  }
  evts.push({ type: 'message_delta', delta: { stop_reason: stopOverride || (tools.length ? 'tool_use' : 'end_turn') } });
  return evts;
}

function fakeRes() {
  return {
    statusCode: null, jsonBody: null, headers: null, chunks: [], ended: false,
    status(c) { this.statusCode = c; return this; },
    json(o) { this.jsonBody = o; return this; },
    writeHead(c, h) { this.statusCode = c; this.headers = h; },
    write(s) { this.chunks.push(s); },
    end() { this.ended = true; },
  };
}
function sseEvents(res) {
  return res.chunks.map((c) => JSON.parse(c.replace(/^data: /, '').trim()));
}

// Spy db: records every fluency-helper call, resolves ok. Override a helper to
// throw for the fault-isolation test.
function spyDb(overrides = {}) {
  const calls = [];
  const rec = (name) => (arg) => { calls.push({ name, arg }); return Promise.resolve({ ok: true }); };
  return {
    calls,
    appendFluencyRep: overrides.appendFluencyRep || rec('appendFluencyRep'),
    appendFluencySpeedItem: overrides.appendFluencySpeedItem || rec('appendFluencySpeedItem'),
    appendFluencyTrace: overrides.appendFluencyTrace || rec('appendFluencyTrace'),
    appendSharpSentence: overrides.appendSharpSentence || rec('appendSharpSentence'),
    setFluencyNodePartial: overrides.setFluencyNodePartial || rec('setFluencyNodePartial'),
  };
}

// callModel that returns a queued fake stream per call; records args in .seen.
function queuedCallModel(turnList) {
  let i = 0;
  const fn = (systemPrompt, messages, opts) => {
    fn.seen.push({ systemPrompt, messages: messages.map((m) => ({ role: m.role, content: m.content })), opts });
    const evts = turnList[i] || turnEvents('', []);
    i += 1;
    return Promise.resolve(fakeStream(evts));
  };
  fn.seen = [];
  return fn;
}

function muteConsole(fn) {
  const oe = console.error; const ow = console.warn;
  console.error = () => {}; console.warn = () => {};
  return Promise.resolve().then(fn).finally(() => { console.error = oe; console.warn = ow; });
}

// =================================================================
// streamDrillTurn — the fiddly SDK-event parsing (multi-tool, by index)
// =================================================================

test('streamDrillTurn: text + one tool → text forwarded, input parsed, stop read', async () => {
  const res = fakeRes();
  const evts = turnEvents('Nice. ', [{ index: 1, id: 't1', name: 'log_rep', inputStr: '{"node_id":"n1","assistance_level":"none","outcome":"pass"}' }]);
  const out = await streamDrillTurn(fakeStream(evts), res);
  assert.equal(out.fullText, 'Nice. ');
  assert.equal(out.stopReason, 'tool_use');
  assert.equal(out.toolUses.length, 1);
  assert.deepEqual(out.toolUses[0], { id: 't1', name: 'log_rep', input: { node_id: 'n1', assistance_level: 'none', outcome: 'pass' } });
  // text streamed to client as a token event
  assert.deepEqual(sseEvents(res), [{ type: 'token', content: 'Nice. ' }]);
});

// CE: tracking a single expected tool (Probe-style) instead of by index → the
// SECOND tool_use block is silently lost.
test('streamDrillTurn: TWO tools at different indices → BOTH captured', async () => {
  const res = fakeRes();
  const evts = turnEvents('', [
    { index: 0, id: 't1', name: 'log_rep', inputStr: '{"node_id":"n1","assistance_level":"none","outcome":"pass"}' },
    { index: 1, id: 't2', name: 'sharpen', inputStr: '{"node_id":"n1","link_key":"L1","sharp_sentence":"the hut still stands"}' },
  ]);
  const out = await streamDrillTurn(fakeStream(evts), res);
  assert.equal(out.toolUses.length, 2);
  assert.equal(out.toolUses[0].name, 'log_rep');
  assert.equal(out.toolUses[1].name, 'sharpen');
  assert.equal(out.toolUses[1].input.link_key, 'L1');
});

// CE: parsing per-delta instead of accumulating → fragmented JSON fails to parse.
test('streamDrillTurn: input split across deltas is accumulated then parsed', async () => {
  const res = fakeRes();
  const evts = turnEvents('', [{ index: 0, id: 't1', name: 'log_rep', inputChunks: ['{"node_id":"n1","assist', 'ance_level":"none","outcome":"pass"}'] }]);
  const out = await streamDrillTurn(fakeStream(evts), res);
  assert.deepEqual(out.toolUses[0].input, { node_id: 'n1', assistance_level: 'none', outcome: 'pass' });
});

test('streamDrillTurn: text-only end_turn → no tools', async () => {
  const res = fakeRes();
  const out = await streamDrillTurn(fakeStream(turnEvents('done', [])), res);
  assert.equal(out.stopReason, 'end_turn');
  assert.equal(out.toolUses.length, 0);
  assert.equal(out.fullText, 'done');
});

// RULING #64 (2026-09-27, refines #57) CHANGED THIS TEST. It used to assert the
// malformed call ran with input {}. log_rep carries data, so a truncated call is now
// reported as truncated and NOT queued to run (runDrill then fails the turn visibly).
// CE: not guarding JSON.parse → a malformed tool input throws and kills the stream.
test('streamDrillTurn: malformed tool input → reported truncated, not run, no throw (#64)', async () => {
  const res = fakeRes();
  const evts = turnEvents('', [{ index: 0, id: 't1', name: 'log_rep', inputStr: '{"node_id":' }]);
  const out = await muteConsole(() => streamDrillTurn(fakeStream(evts), res));
  assert.deepEqual(out.toolUses, []);
  assert.deepEqual(out.truncated, ['log_rep']);
});

// =================================================================
// buildDispatch — the tool→helper arg mapping (silent no-growth risk)
// =================================================================

test('buildDispatch: log_rep resolves node_key→id + maps every field', async () => {
  const dbSpy = spyDb();
  const nodeIndex = new Map([['p3', { id: 'uuid-3', nodeKey: 'p3' }]]);
  const d = buildDispatch({ db: dbSpy }, { sessionId: 'sess1', nodeIndex });
  await d[TOOL_NAMES.LOG_REP]({ node_key: 'p3', assistance_level: 'conceptual', latency_ms: 800, outcome: 'pass' });
  // CE: dropping assistanceLevel, OR not resolving node_key→id → the scorer sees
  // undefined / a phantom node → the rep silently earns no growth or a bad row.
  assert.deepEqual(dbSpy.calls[0], {
    name: 'appendFluencyRep',
    arg: { nodeId: 'uuid-3', drillSessionId: 'sess1', assistanceLevel: 'conceptual', latencyMs: 800, outcome: 'pass' },
  });
});

test('buildDispatch: the other four verbs resolve node_key + map to their helpers', async () => {
  const dbSpy = spyDb();
  const nodeIndex = new Map([['p1', { id: 'u1', nodeKey: 'p1' }]]);
  const d = buildDispatch({ db: dbSpy }, { sessionId: 's', nodeIndex });
  await d[TOOL_NAMES.EMIT_SPEED_ITEM]({ node_key: 'p1', latency_ms: 300, correct: true });
  await d[TOOL_NAMES.WRITE_TRACE]({ node_key: 'p1', regenerated_reasoning: 'because X' });
  await d[TOOL_NAMES.SHARPEN]({ node_key: 'p1', link_key: 'L', sharp_sentence: 'tight', cue: 'what links X to Y?' });
  await d[TOOL_NAMES.SET_PARTIAL]({ node_key: 'p1' });
  assert.deepEqual(dbSpy.calls.map((c) => c.name), ['appendFluencySpeedItem', 'appendFluencyTrace', 'appendSharpSentence', 'setFluencyNodePartial']);
  assert.equal(dbSpy.calls[0].arg.nodeId, 'u1'); // resolved id, not the key
  assert.equal(dbSpy.calls[0].arg.speedRoundId, 's');
  assert.equal(dbSpy.calls[2].arg.sharpSentence, 'tight');
  assert.equal(dbSpy.calls[2].arg.cue, 'what links X to Y?'); // cue stored at drill-time
  assert.equal(dbSpy.calls[3].arg, 'u1'); // set_partial gets the RESOLVED id
});

// CE: skipping the nodeIndex check → a hallucinated/typo'd key writes a phantom
// or failed row instead of a visible no-op. This is the code-enforced binding.
test('buildDispatch: unknown node_key → {ok:false, unknown_node}, no db write', async () => {
  const dbSpy = spyDb();
  const d = buildDispatch({ db: dbSpy }, { sessionId: 's', nodeIndex: new Map() });
  const r = await d[TOOL_NAMES.LOG_REP]({ node_key: 'ghost', assistance_level: 'none', outcome: 'pass' });
  assert.deepEqual(r, { ok: false, error: 'unknown_node' });
  assert.equal(dbSpy.calls.length, 0);
});

// ---------------------------------------------------------------------------
// #251 follow-up — get_canonical. The canonical is deliberately absent from the
// queue payload (it IS the answer, and the queue carries ~10 nodes the learner
// hasn't been asked about). This tool is the one-node-at-a-time hand-over,
// enforced in code rather than by prompt discipline.
// ---------------------------------------------------------------------------

test('get_canonical: returns the source form for ONE requested node, no db call', async () => {
  const dbSpy = spyDb();
  const nodeIndex = new Map([
    ['p1', { id: 'u1', nodeKey: 'p1', canonicalText: 'the siege breaks' }],
    ['p2', { id: 'u2', nodeKey: 'p2', canonicalText: 'a different answer' }],
  ]);
  const d = buildDispatch({ db: dbSpy }, { sessionId: 's', nodeIndex });

  const r = await d[TOOL_NAMES.GET_CANONICAL]({ node_key: 'p1' });
  assert.deepEqual(r, { ok: true, node_key: 'p1', canonical_text: 'the siege breaks' });
  assert.equal(dbSpy.calls.length, 0, 'served off nodeIndex — no extra round-trip mid-turn');
  // CE: fails if the handler returns the whole node record (which would leak p1's
  // reasoning and flags too) or if it ever returns more than the one node asked
  // for — either turns a scoped reveal back into the bulk hand-over Taylor ruled
  // against on 2026-08-07.
});

test('get_canonical: a node with no canonical → explicit no_canonical, never an empty answer', async () => {
  const d = buildDispatch({ db: spyDb() }, {
    sessionId: 's',
    nodeIndex: new Map([['p1', { id: 'u1', nodeKey: 'p1', canonicalText: null }]]),
  });
  assert.deepEqual(await d[TOOL_NAMES.GET_CANONICAL]({ node_key: 'p1' }), { ok: false, error: 'no_canonical' });
  // CE: fails if a missing canonical falls through as { ok:true, canonical_text:'' }
  // — the agent cannot distinguish "the source has no form for this" from "the form
  // is blank", and v7.0's compare move would quote emptiness back as the answer.
});

test('get_canonical: an unknown node_key is refused like every other verb', async () => {
  const d = buildDispatch({ db: spyDb() }, { sessionId: 's', nodeIndex: new Map() });
  assert.deepEqual(await d[TOOL_NAMES.GET_CANONICAL]({ node_key: 'ghost' }), { ok: false, error: 'unknown_node' });
  // CE: fails if the reveal skips the nodeIndex binding — an agent could then name
  // any key and pull a canonical from outside the learner's own drillable scope.
});

test('DRILL QUEUE payload still carries NO canonical text', async () => {
  const nodes = [{ id: 1, nodeKey: 'p1', type: 'leaf', parentNodeKey: 'p0', label: 'x', canonicalText: 'THE ANSWER' }];
  const { contextText } = await buildDrillContext({
    db: {
      async listFluencyNodes() { return nodes; },
      async getFluencyRepsByNodeIds() { return []; },
      async getFluencySpeedItemsByNodeIds() { return []; },
      async getSharpSentences() { return []; },
      async getFluencyTracesByNodeIds() { return { 1: { verbatimSnippet: 'built', reasoningTrace: null } }; },
    },
  }, { scope: { projectId: 'p' } });

  assert.ok(!contextText.includes('THE ANSWER'), 'the canonical must reach the agent only through get_canonical');
  // CE: fails the moment someone "helpfully" renders canonical_text onto the queue
  // line. That is option 1 (every node's answer in context at once), which Taylor
  // explicitly ruled against — and it would be a silent change, since the drill
  // would keep working, just with the answers pre-loaded.
});

// enum alignment guard — the tool schemas must offer exactly the scorer's keys,
// and reference nodes by node_key (not a raw UUID the agent would mangle).
test('DRILL_TOOLS: enums match the scorer + tools key on node_key', () => {
  const logRep = DRILL_TOOLS.find((t) => t.name === 'log_rep');
  assert.deepEqual(logRep.input_schema.properties.assistance_level.enum, ['none', 'operational', 'conceptual']);
  assert.deepEqual(logRep.input_schema.properties.outcome.enum, ['pass', 'fail']);
  for (const t of DRILL_TOOLS) {
    assert.ok(t.input_schema.required.includes('node_key'), `${t.name} requires node_key`);
    assert.ok(!t.input_schema.properties.node_id, `${t.name} must not expose node_id`);
  }
});

// =================================================================
// buildDrillContext — TD1 input contract (consolidate-only v1)
// =================================================================

function ctxDb({ nodes = [], sharp = {}, traces = {} } = {}) {
  const seen = {};
  return {
    seen,
    async getProject(userId) { return userId === 'u' ? { id: 'p' } : null; }, // 'u' owns the scope
    async getSessionMeta() { return { userId: 'u' }; },
    async listFluencyNodes({ scopeId }) { seen.scopeId = scopeId; return nodes; },
    async getFluencyRepsByNodeIds() { return []; },
    async getFluencySpeedItemsByNodeIds() { return []; },
    async getSharpSentences({ nodeId }) { return sharp[nodeId] || []; },
    async getFluencyTracesByNodeIds(ids) { seen.traceIds = ids; return traces; },
    async mintFluencyDrillSession({ sessionId, userId }) { seen.minted = { sessionId, userId }; },
  };
}

test('buildDrillContext: scope.projectId → listFluencyNodes(scopeId=projectId)', async () => {
  const dbm = ctxDb({ nodes: [] });
  await buildDrillContext({ db: dbm }, { scope: { projectId: 'p1' } });
  assert.equal(dbm.seen.scopeId, 'p1');
});

// CE: reading sessionId when projectId is present (or vice-versa) → wrong scope's queue.
test('buildDrillContext: scope.sessionId → listFluencyNodes(scopeId=sessionId)', async () => {
  const dbm = ctxDb({ nodes: [] });
  await buildDrillContext({ db: dbm }, { scope: { sessionId: 's9' } });
  assert.equal(dbm.seen.scopeId, 's9');
});

test('buildDrillContext: empty scope → no-nodes context + empty nodeIndex', async () => {
  const { contextText, nodeIndex } = await buildDrillContext({ db: ctxDb({ nodes: [] }) }, { scope: { projectId: 'p1' } });
  assert.match(contextText, /No consolidated nodes/);
  assert.equal(nodeIndex.size, 0);
});

test('buildDrillContext: node with bank renders key + link + indexes the node', async () => {
  const nodes = [{ id: 'n1', nodeKey: 'k1', parentNodeKey: 'u1', type: 'leaf', isThin: false, isPartial: false, canonicalText: 'the banked kernel' }];
  const sharp = { n1: [{ linkKey: 'L1', sharpSentence: 'the hut still stands', versionIndex: 2 }] };
  const traces = { n1: { reasoningTrace: 'built it' } }; // built ⟹ drillable (built-gate 2026-07-18)
  const { contextText, nodeIndex } = await buildDrillContext({ db: ctxDb({ nodes, sharp, traces }) }, { scope: { projectId: 'p1' } });
  assert.match(contextText, /DRILL QUEUE/);
  assert.match(contextText, /key: k1/);
  assert.match(contextText, /the hut still stands/);
  // CE: not returning nodeIndex → the dispatch has nothing to bind against.
  assert.equal(nodeIndex.get('k1').id, 'n1');
});

// CE (AC16 — the true #124 fix): the encoding trace must reach the agent's
// context. A populated node whose verbatim words are NOT injected is exactly the
// #124 symptom — the agent has no ground truth and asks the learner to produce
// it cold. This test fails against the pre-fix code (no trace read path existed).
test('buildDrillContext: populated node injects its verbatim + reasoning trace (AC16)', async () => {
  const nodes = [{ id: 'n1', nodeKey: '28.A', type: 'leaf', isThin: false, isPartial: false, canonicalText: 'the banked kernel' }];
  const traces = { n1: { verbatimSnippet: 'the last hut standing after everyone left', reasoningTrace: 'pride closes the feedback loop' } };
  const dbm = ctxDb({ nodes, traces });
  const { contextText } = await buildDrillContext({ db: dbm }, { scope: { projectId: 'p1' } });
  assert.match(contextText, /the last hut standing after everyone left/); // the learner's own words are in context
  assert.match(contextText, /pride closes the feedback loop/);            // their reasoning too
  assert.deepEqual(dbm.seen.traceIds, ['n1']);                            // fetched by node id
});

// CE: rendering a fabricated trace for a node that has none → a faked recall. A
// trace-less-but-drillable node must read as genuinely zero-trace so the agent
// scaffolds cold. Post built-gate (2026-07-18) a lone trace-less LEAF is no longer
// drillable, so the zero-trace RENDER is now exercised on a TRUNK that unlocked via
// a built leaf (E2) — the framework has no own trace yet but is consolidatable.
test('buildDrillContext: trunk unlocked by a built leaf renders zero-trace + is drillable (AC16 + E2)', async () => {
  const nodes = [
    { id: 't1', nodeKey: 'u1', parentNodeKey: null, type: 'trunk', isThin: false, isPartial: false, canonicalText: 'the trunk kernel' },
    { id: 'l1', nodeKey: 'u1_leaf', parentNodeKey: 'u1', type: 'leaf', isThin: false, isPartial: false, canonicalText: 'the leaf kernel' },
  ];
  const traces = { l1: { reasoningTrace: 'built the leaf' } }; // only the leaf is built
  const { contextText, nodeIndex } = await buildDrillContext({ db: ctxDb({ nodes, traces }) }, { scope: { projectId: 'p1' } });
  assert.match(contextText, /zero-trace/);          // the trunk renders zero-trace (no own trace)
  // CE: require an OWN trace for a trunk → the framework is never consolidatable
  // even after the learner built its parts. E2: a built leaf unlocks its trunk.
  assert.ok(nodeIndex.get('u1'), 'trunk is drillable because a leaf under it is built');
});

// CE (F9): fabricating phrasing for a thin/empty node instead of the re-elicit note.
test('buildDrillContext: thin node w/ empty bank → re-elicit note, no fabricated phrasing', async () => {
  const nodes = [{ id: 'n1', nodeKey: 'k1', parentNodeKey: 'u1', type: 'leaf', isThin: true, isPartial: false, canonicalText: 'the banked kernel' }];
  const traces = { n1: { reasoningTrace: 'built it' } }; // built ⟹ drillable (built-gate 2026-07-18)
  const { contextText } = await buildDrillContext({ db: ctxDb({ nodes, sharp: {}, traces }) }, { scope: { projectId: 'p1' } });
  assert.match(contextText, /flags: thin/);
  assert.match(contextText, /none yet/);
  assert.match(contextText, /do NOT invent phrasing/);
});

// =================================================================
// buildDrillContext — the BUILT-GATE (2026-07-18): drillable ⟺ ≥1 trace.
// Canonical word-bank nodes the learner never built are excluded from the queue
// AND the index; a trunk unlocks when any of its leaves is built (E2). This is the
// "fluency memory failing" fix — the drill was surfacing never-built canonical
// nodes at the top and scaffolding them cold (the #124 generation→exposure flaw).
// =================================================================

// CE: drop the built-gate → the canonical-only key reappears in the queue and is
// selectable, and the drill scaffolds it cold (the reported bug).
test('buildDrillContext: built-gate — only traced nodes enter the queue/index (A1/A3/E1)', async () => {
  const nodes = [
    { id: 'n1', nodeKey: 'built', parentNodeKey: 'tX', type: 'leaf', isThin: false, isPartial: false, canonicalText: 'built kernel' },
    { id: 'n2', nodeKey: 'canon_only', parentNodeKey: 'tY', type: 'leaf', isThin: false, isPartial: false, canonicalText: 'canonical kernel' },
  ];
  const traces = { n1: { reasoningTrace: 'the learner built this' } }; // n2 has none
  const { contextText, nodeIndex, drillableCount } = await buildDrillContext({ db: ctxDb({ nodes, traces }) }, { scope: { projectId: 'p1' } });
  assert.equal(drillableCount, 1);
  assert.match(contextText, /key: built/);
  assert.doesNotMatch(contextText, /canon_only/);          // canonical-only node never surfaces (A1)
  assert.ok(nodeIndex.get('built'));
  assert.equal(nodeIndex.get('canon_only'), undefined);    // unbuilt ⟹ not selectable (A3)
});

// CE: keep nodeIndex full on an all-canonical scope → the drill proceeds and
// scaffolds cold on never-built nodes. drillableCount must be 0 so the handler 409s.
test('buildDrillContext: all-canonical scope (no traces anywhere) → drillableCount 0, empty index (A4)', async () => {
  const nodes = [
    { id: 'n1', nodeKey: 'u1', parentNodeKey: null, type: 'trunk', isThin: false, isPartial: false },
    { id: 'n2', nodeKey: 'u1_leaf', parentNodeKey: 'u1', type: 'leaf', isThin: false, isPartial: false },
  ];
  const { nodeIndex, drillableCount } = await buildDrillContext({ db: ctxDb({ nodes, traces: {} }) }, { scope: { projectId: 'p1' } });
  assert.equal(drillableCount, 0);
  assert.equal(nodeIndex.size, 0);
});

// =================================================================
// runDrill — the tool-dispatch loop (the load-bearing core)
// =================================================================

const NIDX = new Map([['p1', { id: 'u1', nodeKey: 'p1' }]]);

test('runDrill: tool turn then end_turn → tool executed (resolved), text concatenated, terminates', async () => {
  const dbSpy = spyDb();
  const callModel = queuedCallModel([
    turnEvents('Good. ', [{ index: 1, id: 't1', name: 'log_rep', inputStr: '{"node_key":"p1","assistance_level":"none","outcome":"pass"}' }]),
    turnEvents('Next?', []),
  ]);
  const res = fakeRes();
  const text = await runDrill({ db: dbSpy, streamModel: callModel }, res, { sessionId: 'sess1', systemPrompt: 'P', messages: [{ role: 'user', content: 'hi' }], nodeIndex: NIDX });
  assert.equal(text, 'Good. Next?');
  assert.equal(dbSpy.calls.length, 1);
  assert.equal(dbSpy.calls[0].name, 'appendFluencyRep');
  assert.equal(dbSpy.calls[0].arg.nodeId, 'u1'); // resolved from node_key
  assert.equal(callModel.seen.length, 2);
});

// CE: splitting tool_results across messages → trains the agent to stop batching.
test('runDrill: all tool_results returned in ONE user message', async () => {
  const dbSpy = spyDb();
  const callModel = queuedCallModel([
    turnEvents('', [
      { index: 0, id: 't1', name: 'log_rep', inputStr: '{"node_key":"p1","assistance_level":"none","outcome":"pass"}' },
      { index: 1, id: 't2', name: 'sharpen', inputStr: '{"node_key":"p1","link_key":"L","sharp_sentence":"x"}' },
    ]),
    turnEvents('ok', []),
  ]);
  await runDrill({ db: dbSpy, streamModel: callModel }, fakeRes(), { sessionId: 's', systemPrompt: 'P', messages: [{ role: 'user', content: 'hi' }], nodeIndex: NIDX });
  const secondCallMsgs = callModel.seen[1].messages;
  const lastUser = secondCallMsgs[secondCallMsgs.length - 1];
  assert.equal(lastUser.role, 'user');
  assert.ok(Array.isArray(lastUser.content));
  assert.equal(lastUser.content.length, 2); // BOTH results in one message
  assert.deepEqual(lastUser.content.map((r) => r.tool_use_id), ['t1', 't2']);
});

// CE (F12): letting a tool error throw → the learner's turn dies on a log write.
test('runDrill: a throwing tool is fault-isolated → drill continues, {ok:false} returned', async () => {
  const dbSpy = spyDb({ appendFluencyRep: () => { throw new Error('db down'); } });
  const callModel = queuedCallModel([
    turnEvents('', [{ index: 0, id: 't1', name: 'log_rep', inputStr: '{"node_key":"p1","assistance_level":"none","outcome":"pass"}' }]),
    turnEvents('kept going', []),
  ]);
  const text = await muteConsole(() => runDrill({ db: dbSpy, streamModel: callModel }, fakeRes(), { sessionId: 's', systemPrompt: 'P', messages: [{ role: 'user', content: 'hi' }], nodeIndex: NIDX }));
  assert.equal(text, 'kept going');
  const lastUser = callModel.seen[1].messages[callModel.seen[1].messages.length - 1];
  assert.equal(lastUser.content[0].content, JSON.stringify({ ok: false }));
});

// CE: no cap → an always-tool-calling agent loops forever.
test('runDrill: MAX_TOOL_HOPS caps a runaway tool loop', async () => {
  const dbSpy = spyDb();
  let calls = 0;
  const callModel = (sp, msgs) => {
    calls += 1;
    return Promise.resolve(fakeStream(turnEvents('', [{ index: 0, id: `t${calls}`, name: 'log_rep', inputStr: '{"node_key":"p1","assistance_level":"none","outcome":"pass"}' }])));
  };
  await muteConsole(() => runDrill({ db: dbSpy, streamModel: callModel }, fakeRes(), { sessionId: 's', systemPrompt: 'P', messages: [{ role: 'user', content: 'hi' }], nodeIndex: NIDX }));
  assert.equal(calls, MAX_TOOL_HOPS); // stops at the ceiling, does not hang
});

// =================================================================
// handleFluencyDrill — validation + the entitlement security boundary
// =================================================================

const FLAG = 'FLUENCY_ENCODING_ENABLED';
let savedFlag;
test.beforeEach(() => { savedFlag = process.env[FLAG]; });
test.afterEach(() => {
  if (savedFlag === undefined) delete process.env[FLAG]; else process.env[FLAG] = savedFlag;
});

function baseDeps(dbm) {
  return { db: dbm || ctxDb({ nodes: [] }), streamModel: queuedCallModel([turnEvents('hello', [])]), isValidSessionId: () => true };
}

test('handleFluencyDrill: missing messages → 400', async () => {
  const res = fakeRes();
  await handleFluencyDrill({ body: { sessionId: 's', scope: { projectId: 'p' } }, user_id: 'u' }, res, baseDeps());
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.jsonBody, { error: 'invalid_request' });
});

test('handleFluencyDrill: no user_id → 401', async () => {
  const res = fakeRes();
  await handleFluencyDrill({ body: { messages: [], sessionId: 's', scope: { projectId: 'p' } }, user_id: null }, res, baseDeps());
  assert.equal(res.statusCode, 401);
});

// CE: reading either scope field independently → both-or-neither slips through.
test('handleFluencyDrill: scope both / neither → 400 (XOR)', async () => {
  const both = fakeRes();
  await handleFluencyDrill({ body: { messages: [], sessionId: 's', scope: { projectId: 'p', sessionId: 's2' } }, user_id: 'u' }, both, baseDeps());
  assert.equal(both.statusCode, 400);
  const neither = fakeRes();
  await handleFluencyDrill({ body: { messages: [], sessionId: 's', scope: {} }, user_id: 'u' }, neither, baseDeps());
  assert.equal(neither.statusCode, 400);
});

// CE: gating AFTER openSse / after a side effect → an un-entitled request can
// still trigger work. The 402 must fire at the head, before streaming.
test('handleFluencyDrill: un-entitled → 402 before any SSE', async () => {
  delete process.env[FLAG];
  const res = fakeRes();
  await handleFluencyDrill({ body: { messages: [{ role: 'user', content: 'hi' }], sessionId: 's', scope: { projectId: 'p' } }, user_id: 'u' }, res, baseDeps());
  assert.equal(res.statusCode, 402);
  assert.deepEqual(res.jsonBody, { error: 'not_entitled' });
  assert.equal(res.chunks.length, 0); // no SSE was opened/written
});

// CE (AC14 — the #124 fix): falling through to a cold "produce it yourself" drill
// on an empty record is the exact #124 symptom. An entitled + owned scope with
// ZERO encoded nodes must refuse BEFORE any SSE — never a faked first-drill.
test('handleFluencyDrill: empty scope (0 nodes) → 409 empty_scope, no SSE', async () => {
  process.env[FLAG] = '1';
  const res = fakeRes();
  // baseDeps() uses ctxDb({ nodes: [] }) — owned by 'u', entitled, but empty.
  await handleFluencyDrill({ body: { messages: [{ role: 'user', content: 'hi' }], sessionId: 's', scope: { projectId: 'p' } }, user_id: 'u' }, res, baseDeps());
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.jsonBody, { error: 'empty_scope' });
  assert.equal(res.chunks.length, 0); // never opened SSE / streamed a cold drill
});

test('handleFluencyDrill: entitled happy path (non-empty scope) → streams to done', async () => {
  process.env[FLAG] = '1';
  const res = fakeRes();
  // AC14 + built-gate: the happy path REQUIRES a BUILT (traced) node in scope — an
  // empty OR all-canonical scope is a 409.
  const dbm = ctxDb({ nodes: [{ id: 'n1', nodeKey: 'k1', parentNodeKey: 'u1', type: 'leaf', isThin: false, isPartial: false, canonicalText: 'the banked kernel' }], traces: { n1: { reasoningTrace: 'built it' } } });
  await handleFluencyDrill({ body: { messages: [{ role: 'user', content: 'hi' }], sessionId: 's', scope: { projectId: 'p' } }, user_id: 'u' }, res, baseDeps(dbm));
  const types = sseEvents(res).map((e) => e.type);
  assert.ok(types.includes('token'));
  assert.equal(types[types.length - 1], 'done');
  assert.equal(res.ended, true);
});

// CE (todo #134): drop the mintFluencyDrillSession call → the drill's client-minted
// sessionId has no sessions row → the transcript INSERT fails the user_id NOT NULL
// FK and is silently dropped. Mint must run (with the caller's id) before persist.
test('handleFluencyDrill: happy path mints the drill session row with the owner id', async () => {
  process.env[FLAG] = '1';
  const dbm = ctxDb({ nodes: [{ id: 'n1', nodeKey: 'k1', parentNodeKey: 'u1', type: 'leaf', isThin: false, isPartial: false, canonicalText: 'the banked kernel' }], traces: { n1: { reasoningTrace: 'built it' } } });
  await handleFluencyDrill({ body: { messages: [{ role: 'user', content: 'hi' }], sessionId: 's', scope: { projectId: 'p' } }, user_id: 'u' }, fakeRes(), baseDeps(dbm));
  assert.deepEqual(dbm.seen.minted, { sessionId: 's', userId: 'u' });
});

// CE (A4 — built-gate): a scope whose canonical map exists but where NOTHING is
// built must 409 before SSE and mint nothing — the old behavior surfaced those
// never-built nodes and scaffolded them cold ("fluency memory failing").
test('handleFluencyDrill: canonical map but zero built nodes → 409 empty_scope, no SSE, no mint', async () => {
  process.env[FLAG] = '1';
  const res = fakeRes();
  const dbm = ctxDb({
    nodes: [
      { id: 'n1', nodeKey: 'u1', parentNodeKey: null, type: 'trunk', isThin: false, isPartial: false },
      { id: 'n2', nodeKey: 'u1_leaf', parentNodeKey: 'u1', type: 'leaf', isThin: false, isPartial: false },
    ],
    traces: {},
  });
  await handleFluencyDrill({ body: { messages: [{ role: 'user', content: 'hi' }], sessionId: 's', scope: { projectId: 'p' } }, user_id: 'u' }, res, baseDeps(dbm));
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.jsonBody, { error: 'empty_scope' });
  assert.equal(res.chunks.length, 0);
  assert.equal(dbm.seen.minted, undefined);
});

// CE: minting before the empty-scope guard → a refused (0-node) drill leaves an
// orphan session row. The mint must sit AFTER the 409, so empty scopes mint nothing.
test('handleFluencyDrill: empty scope does NOT mint a drill session', async () => {
  process.env[FLAG] = '1';
  const dbm = ctxDb({ nodes: [] });
  await handleFluencyDrill({ body: { messages: [{ role: 'user', content: 'hi' }], sessionId: 's', scope: { projectId: 'p' } }, user_id: 'u' }, fakeRes(), baseDeps(dbm));
  assert.equal(dbm.seen.minted, undefined);
});

// CE (IDOR): without the ownership gate a signed-in user could drill another user's scope.
test('handleFluencyDrill: caller does not own the scope → 403', async () => {
  process.env[FLAG] = '1';
  const res = fakeRes();
  await handleFluencyDrill({ body: { messages: [{ role: 'user', content: 'hi' }], sessionId: 's', scope: { projectId: 'p' } }, user_id: 'intruder' }, res, baseDeps());
  assert.equal(res.statusCode, 403);
});

// =================================================================
// setFluencyNodePartial (db.js) — UPDATE-only, is_partial=true by id
// =================================================================

test.afterEach(() => { db.__setMockClient(null); });

// CE: an UPSERT that also writes is_thin/false would flip a thin node; the seam
// must ONLY set is_partial (mirrors the upsert that deliberately omits it).
test('setFluencyNodePartial: UPDATE fluency_nodes SET is_partial=true WHERE id', async () => {
  let cap;
  db.__setMockClient({
    from(table) {
      return {
        update(args) {
          cap = { table, args };
          return { eq(col, val) { cap.eq = [col, val]; return Promise.resolve({ error: null }); } };
        },
      };
    },
  });
  const r = await db.setFluencyNodePartial('n1');
  assert.deepEqual(r, { ok: true });
  assert.equal(cap.table, 'fluency_nodes');
  assert.equal(cap.args.is_partial, true);
  assert.ok(!('is_thin' in cap.args)); // never touches is_thin
  assert.ok(cap.args.updated_at); // bumps updated_at
  assert.deepEqual(cap.eq, ['id', 'n1']);
});

test('setFluencyNodePartial: DB error throws', async () => {
  db.__setMockClient({
    from() { return { update() { return { eq() { return Promise.resolve({ error: { message: 'boom' } }); } }; } }; },
  });
  await muteConsole(async () => {
    await assert.rejects(() => db.setFluencyNodePartial('n1'), /setFluencyNodePartial failed: boom/);
  });
});

// =================================================================
// getFluencyTracesByNodeIds (db.js) — latest-trace-per-node read (AC16)
// =================================================================

// Mock the .select().in().order() chain, returning a fixed rows/error.
function traceClient(rows, error = null) {
  return {
    from(table) {
      traceClient.table = table;
      return {
        select() {
          return { in(col, ids) { traceClient.eq = [col, ids]; return { order() { return Promise.resolve({ data: rows, error }); } }; } };
        },
      };
    },
  };
}

// CE: not deduping by version (or ascending order) → an OLD trace overrides the
// repaired latest one, and the agent nudges from superseded / wrong words.
test('getFluencyTracesByNodeIds: latest version wins per node, keyed by node_id', async () => {
  db.__setMockClient(traceClient([
    // returned version-desc (order desc) — first seen per node is the latest
    { node_id: 'n1', verbatim_snippet: 'v2', reasoning_trace: 'r2', version_index: 2 },
    { node_id: 'n1', verbatim_snippet: 'v1', reasoning_trace: 'r1', version_index: 1 },
    { node_id: 'n2', verbatim_snippet: 'a', reasoning_trace: 'b', version_index: 0 },
  ]));
  const out = await db.getFluencyTracesByNodeIds(['n1', 'n2']);
  assert.equal(out.n1.verbatimSnippet, 'v2');   // latest, not v1
  assert.equal(out.n1.reasoningTrace, 'r2');
  assert.equal(out.n2.verbatimSnippet, 'a');
  assert.equal(traceClient.table, 'fluency_node_traces');
  assert.deepEqual(traceClient.eq, ['node_id', ['n1', 'n2']]);
});

test('getFluencyTracesByNodeIds: empty nodeIds → {} without a query', async () => {
  db.__setMockClient(traceClient([])); // would throw if the chain were entered wrong
  assert.deepEqual(await db.getFluencyTracesByNodeIds([]), {});
});

// CE: throwing on read error → a trace-table hiccup kills the whole drill turn.
// Fail-soft: return {} so the drill still runs (degraded to cold-leaf tiering).
test('getFluencyTracesByNodeIds: DB error → {} (fail-soft, drill survives)', async () => {
  db.__setMockClient(traceClient(null, { message: 'boom' }));
  await muteConsole(async () => {
    assert.deepEqual(await db.getFluencyTracesByNodeIds(['n1']), {});
  });
});

// =================================================================
// CANONICAL-GATE — shared-todo #267 (Scott ruled 2026-08-11)
// =================================================================
// "Fluency Mode must NOT fire on a node without canonical text." A node with
// nothing banked to drill toward is NOT DRILLABLE — it is skipped, not drilled
// against a no_canonical fallback. The live population this removes is standalone
// sessions: no source ⇒ no Decomposer ⇒ no authored canonical (#128 Q4).
//
// COUNTER-EXAMPLE for the whole block: drop `hasCanonical` from isDrillable and the
// first two tests fail — which is the pre-#267 behavior where a canonical-less node
// entered the queue and get_canonical returned {ok:false,no_canonical} mid-drill.

test('#267: a BUILT node with no canonical is not drillable', async () => {
  const nodes = [
    { id: 'n1', nodeKey: 'has_canon', parentNodeKey: 't1', type: 'leaf', canonicalText: 'the kernel' },
    { id: 'n2', nodeKey: 'no_canon', parentNodeKey: 't2', type: 'leaf', canonicalText: null },
  ];
  const traces = { n1: { reasoningTrace: 'built' }, n2: { reasoningTrace: 'also built' } };
  const { nodeIndex, drillableCount, contextText } = await buildDrillContext(
    { db: ctxDb({ nodes, traces }) }, { scope: { projectId: 'p1' } },
  );
  assert.equal(drillableCount, 1);
  assert.ok(nodeIndex.get('has_canon'));
  assert.equal(nodeIndex.get('no_canon'), undefined);
  assert.doesNotMatch(contextText, /no_canon/);
});

// Whitespace-only is the same as absent — a canonical of '   ' gives the drill
// nothing to grade against, and the speed round would grade every answer against ''.
test('#267: whitespace-only canonical counts as no canonical', async () => {
  const nodes = [{ id: 'n1', nodeKey: 'blank', parentNodeKey: 't1', type: 'leaf', canonicalText: '   ' }];
  const { drillableCount } = await buildDrillContext(
    { db: ctxDb({ nodes, traces: { n1: { reasoningTrace: 'built' } } }) }, { scope: { projectId: 'p1' } },
  );
  assert.equal(drillableCount, 0);
});

// The honest empty state (Taylor ruled 2026-08-11). A learner whose nodes ARE built
// but carry no canonical must NOT be told to go run a session — no number of sessions
// mints one for source-less material, so that advice is a loop they can repeat forever.
test('#267: built-but-uncanonical reports no_canonical, never "run a session first"', async () => {
  const nodes = [{ id: 'n1', nodeKey: 'no_canon', parentNodeKey: 't1', type: 'leaf', canonicalText: null }];
  const { emptyReason, contextText } = await buildDrillContext(
    { db: ctxDb({ nodes, traces: { n1: { reasoningTrace: 'built' } } }) }, { scope: { projectId: 'p1' } },
  );
  assert.equal(emptyReason, 'no_canonical');
  assert.doesNotMatch(contextText, /run a Summit session first/);
  assert.match(contextText, /no banked canonical/);
});

// The other empty state is unchanged: nothing built yet → running a session IS the fix.
test('#267: nothing-built still says run a session first', async () => {
  const nodes = [{ id: 'n1', nodeKey: 'k1', parentNodeKey: 't1', type: 'leaf', canonicalText: 'the kernel' }];
  const { emptyReason, contextText } = await buildDrillContext(
    { db: ctxDb({ nodes, traces: {} }) }, { scope: { projectId: 'p1' } },
  );
  assert.equal(emptyReason, 'nothing_built');
  assert.match(contextText, /run a Summit session first/);
});

// =================================================================
// Research consent — oracle C-2, risk-register row C1
// =================================================================
// THE PROPERTY (oracles_v1.md C-1): research consent is per account and there is
// exactly ONE source of truth, `profiles.consent_research`. Any surface deciding
// what may be studied reads that column and not a local flag.
//
// WHAT WAS WRONG. This file passed a hardcoded `consent: false` into
// persistDrillExchange, with its own AUDIT calling it a follow-up. Nothing leaked
// — false is the safe direction — but the drill had become a SECOND surface
// deciding consent for itself, which is precisely how C-1 stops being true. It was
// the only violated property of the five with no test of any kind.
//
// Taylor ruled 2026-09-08: read the real column. These three tests are what stop
// it drifting back.
//
// WHY THESE ARE BEHAVIORAL AND NOT A GREP. The nearest precedent in this repo is
// generation-failures.test.js, which stayed green for weeks while the instrument
// it guarded was dead — because it grepped the lib files for the CALL, and the
// call was never the problem. So these drive the real handler through the real
// fake-deps harness and assert on what reaches recordChatExchange.

// A ctxDb with the three members persistDrillExchange actually needs. Without
// isEnabled the persist returns early and every assertion below passes vacuously.
function consentDb({ profile, profileThrows = false } = {}) {
  const dbm = ctxDb({
    nodes: [{
      id: 'n1', nodeKey: 'k1', parentNodeKey: 'u1', type: 'leaf',
      isThin: false, isPartial: false, canonicalText: 'the banked kernel',
    }],
    traces: { n1: { reasoningTrace: 'built it' } },
  });
  dbm.isEnabled = () => true;
  dbm.getProfile = async () => {
    if (profileThrows) throw new Error('profiles read failed');
    return profile;
  };
  dbm.recordChatExchange = (row) => { dbm.seen.exchange = row; };
  return dbm;
}

async function drillOnce(dbm) {
  process.env[FLAG] = '1';
  await handleFluencyDrill(
    { body: { messages: [{ role: 'user', content: 'hi' }], sessionId: 's', scope: { projectId: 'p' } }, user_id: 'u' },
    fakeRes(),
    baseDeps(dbm),
  );
  return dbm.seen.exchange;
}

// CE: restoring the literal `consent: false` at the persist call site — the exact
// edit that would silently re-open the gap — makes this go red and the next two
// stay green, which is why the consenting case is asserted first.
test('a consenting learner\'s drill exchange is recorded as consenting', async () => {
  const dbm = consentDb({ profile: { consentResearch: true } });
  const row = await drillOnce(dbm);
  assert.ok(row, 'the exchange was persisted at all');
  assert.equal(row.consent, true);
});

// CE: coercing with a truthy check on the profile object rather than on the flag
// (`!!prof`) → every learner with a profile row reads as consenting.
test('a non-consenting learner is recorded as non-consenting', async () => {
  const dbm = consentDb({ profile: { consentResearch: false } });
  assert.equal((await drillOnce(dbm)).consent, false);
});

// CE: removing the try/catch, or defaulting the variable to true, turns a database
// wobble into an over-collection. The asymmetry is deliberate and load-bearing: an
// over-collected row is an unrecoverable consent breach, an under-collected one is
// a lost research row. This is oracle C-2 stated as a test.
test('a failed consent read defaults to NOT consented, and the drill still runs', async () => {
  const dbm = consentDb({ profileThrows: true });
  const row = await drillOnce(dbm);
  assert.equal(row.consent, false, 'fails closed');
  assert.ok(row.assistantContent !== undefined, 'and the learner still got their drill');
});

// CE: a profile row that simply does not exist (a first-run account) must land on
// false, not undefined — undefined would record a non-answer as consent once the
// column is written.
test('a missing profile row is not consent', async () => {
  const dbm = consentDb({ profile: null });
  assert.equal((await drillOnce(dbm)).consent, false);
});
