// Unit tests for runEncodingRecord — the Fluency encoding-record emitter (A5),
// Spec A. db + callModelWithTool are INJECTED, so these run fully in-process
// with an in-memory fake db — no server, no Supabase, no real Anthropic call.
// Each test maps to a spec acceptance criterion.
//
// Run: node --test tests/unit/encoding-record.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { runEncodingRecord } = require('../../lib/encoding-record.js');

const SID = 'sess_test_0001';

// The two canned nodes A5 emits (mirrors the server TEST_MOCK_ANTHROPIC branch):
// one rich (p1, with analogy) + one thin (p2).
const TWO_NODES = [
  { node_key: 'p1', verbatim_snippet: 'the last hut standing', reasoning_trace: 'r1', is_thin: false, analogy_landed: 'garden of cucumbers', correction: 'thought it meant abundance → it means isolation' },
  { node_key: 'p2', verbatim_snippet: null, reasoning_trace: null, is_thin: true, analogy_landed: null, correction: null },
];

function a5Returning(nodes) {
  return async () => ({ content: [{ type: 'tool_use', name: 'record_encoding', input: { nodes } }] });
}
function a5Throwing() {
  return async () => { throw new Error('boom'); };
}

// In-memory fake db that simulates the real upsert (dedup on scope_id+node_key)
// and append-only trace (version_index = max+1) semantics.
function makeFakeDb(meta, messages = []) {
  const nodes = new Map();   // key: `${scopeId}::${nodeKey}`
  const traces = [];         // { nodeId, versionIndex, ...args }
  const statusBySession = new Map();
  const statusLog = [];
  let nodeSeq = 0;
  return {
    _nodes: nodes, _traces: traces, _status: statusLog,
    isEnabled: () => true,
    async getSession() { return { meta, messages }; },
    async listFluencyNodes({ scopeId }) {
      return [...nodes.values()]
        .filter((n) => n._scopeId === scopeId)
        .map((n) => ({ id: n.nodeId, nodeKey: n.nodeKey, parentNodeKey: n.parentNodeKey, type: n.type, isThin: n.isThin, isPartial: !!n.isPartial }));
    },
    async upsertFluencyNode(args) {
      const key = `${args.scopeId}::${args.nodeKey}`;
      let n = nodes.get(key);
      if (!n) { n = { nodeId: `node_${++nodeSeq}`, _scopeId: args.scopeId, nodeKey: args.nodeKey }; nodes.set(key, n); }
      n.parentNodeKey = args.parentNodeKey; n.type = args.type; n.isThin = args.isThin; n._args = args;
      return { nodeId: n.nodeId };
    },
    async appendFluencyTrace(args) {
      const versionIndex = traces.filter((t) => t.nodeId === args.nodeId).length + 1;
      traces.push({ ...args, versionIndex });
      return { traceId: `t${traces.length}`, versionIndex };
    },
    // Atomic claim: only claimable from null/'failed'; mirrors the conditional UPDATE.
    async claimEncodingJob(sessionId) {
      const cur = statusBySession.has(sessionId) ? statusBySession.get(sessionId) : null;
      if (cur === null || cur === 'failed') {
        statusBySession.set(sessionId, 'pending');
        statusLog.push('pending');
        return true;
      }
      return false;
    },
    async setEncodingStatus(sessionId, status) {
      statusBySession.set(sessionId, status);
      statusLog.push(status);
    },
  };
}

const PROJECT_META = {
  phase: 'closed', projectId: 'proj1', userId: 'user1',
  gameplan: { principle_hierarchy: [{ id: 'p1', depends_on: [] }, { id: 'p2', depends_on: ['p1'] }] },
};

// AC1 + AC3: closed session → a record per engaged node, with the v1 payload.
test('AC1/AC3: writes one node per engaged node with snippet + metadata; status pending→complete', async () => {
  const db = makeFakeDb(PROJECT_META);
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  assert.equal(db._nodes.size, 2, 'two engaged nodes recorded');
  assert.deepEqual(db._status, ['pending', 'complete']);
  assert.equal(db._traces.length, 2);
});

// Decision B: A5 does NOT classify — type + parent_node_key ship null.
test('decision B: type and parent_node_key are written null', async () => {
  const db = makeFakeDb(PROJECT_META);
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  for (const n of db._nodes.values()) {
    assert.equal(n.type, null, 'type null until A2');
    assert.equal(n.parentNodeKey, null, 'parent null until A2');
  }
});

// AC4 metadata (Scott v1): { analogy_landed, correction } stored; thin node → null.
test('metadata: rich node gets {analogy_landed, correction}; thin node gets null', async () => {
  const db = makeFakeDb(PROJECT_META);
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  const p1Trace = db._traces.find((t) => t.verbatimSnippet === 'the last hut standing');
  assert.deepEqual(p1Trace.encodingMetadata, {
    analogy_landed: 'garden of cucumbers',
    correction: 'thought it meant abundance → it means isolation',
  });
  const thinTrace = db._traces.find((t) => t.verbatimSnippet === null);
  assert.equal(thinTrace.encodingMetadata, null, 'no metadata → null, not {a:null,c:null}');
});

// AC9: engaged-but-no-phrasing → is_thin true.
test('AC9: no-phrasing node flagged is_thin=true', async () => {
  const db = makeFakeDb(PROJECT_META);
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  const p2 = db._nodes.get('proj1::p2');
  assert.equal(p2.isThin, true);
});

// AC2 + AC7 + AC15: a LATER session in the same project → no duplicate node,
// version 2 appended, v1 retained.
test('AC2/AC7/AC15: a later session (same project) dedups the node and appends a new trace version', async () => {
  const db = makeFakeDb(PROJECT_META);
  const SID2 = 'sess_test_0002';
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  await runEncodingRecord(SID2, { db, callModelWithTool: a5Returning(TWO_NODES) }); // later session, same project
  assert.equal(db._nodes.size, 2, 'still two nodes — no duplicates');
  const p1Id = db._nodes.get('proj1::p1').nodeId;
  const p1Versions = db._traces.filter((t) => t.nodeId === p1Id).map((t) => t.versionIndex);
  assert.deepEqual(p1Versions, [1, 2], 'version 2 appended, version 1 retained');
});

// Atomic claim: re-running the SAME already-complete session is rejected — the
// guard against the close-path fire racing the status-endpoint retry.
test('atomic claim: re-running the same completed session is a no-op (no duplicate version)', async () => {
  const db = makeFakeDb(PROJECT_META);
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) }); // same SID, already 'complete'
  const p1Id = db._nodes.get('proj1::p1').nodeId;
  const versions = db._traces.filter((t) => t.nodeId === p1Id).map((t) => t.versionIndex);
  assert.deepEqual(versions, [1], 'claim blocked the re-run — no version 2');
});

// AC10: first-ever session in a project → all creates (empty existing).
test('AC10: first session → all nodes created fresh', async () => {
  const db = makeFakeDb(PROJECT_META);
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  assert.equal(db._nodes.size, 2);
});

// AC11: A5 fails every retry → status 'failed', no nodes written (retry path re-fires later).
test('AC11: A5 failure → status failed, no nodes written', async () => {
  const db = makeFakeDb(PROJECT_META);
  await runEncodingRecord(SID, { db, callModelWithTool: a5Throwing() });
  assert.deepEqual(db._status, ['pending', 'failed']);
  assert.equal(db._nodes.size, 0);
});

// AC13: a session that did NOT reach a clean close → A5 does not run at all.
test('AC13: non-closed session is a no-op (no status, no nodes)', async () => {
  const db = makeFakeDb({ ...PROJECT_META, phase: 'loop' });
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  assert.deepEqual(db._status, [], 'no status writes');
  assert.equal(db._nodes.size, 0);
});

// Standalone (Taylor 2026-06-23): no project → scope_id = sessionId, project_id null.
test('standalone session: scope_id = sessionId, project_id null', async () => {
  const db = makeFakeDb({ ...PROJECT_META, projectId: null });
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  const n = db._nodes.get(`${SID}::p1`);
  assert.ok(n, 'node scoped to the session id');
  assert.equal(n._args.projectId, null, 'project_id null for standalone');
  assert.equal(n._args.scopeId, SID);
});

// Ownerless session can't be scoped (user_id NOT NULL) → no-op.
test('no userId → no-op (cannot scope ownership)', async () => {
  const db = makeFakeDb({ ...PROJECT_META, userId: null });
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  assert.deepEqual(db._status, []);
  assert.equal(db._nodes.size, 0);
});
