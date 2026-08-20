// Unit tests for runEncodingRecord — the Fluency encoding-record emitter (A5),
// Spec A. db + callModelWithTool are INJECTED, so these run fully in-process
// with an in-memory fake db — no server, no Supabase, no real Anthropic call.
// Each test maps to a spec acceptance criterion.
//
// Run: node --test tests/unit/encoding-record.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { runEncodingRecord, buildA5Messages, loadA5Prompt } = require('../../lib/encoding-record.js');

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
        .map((n) => ({ id: n.nodeId, nodeKey: n.nodeKey, parentNodeKey: n.parentNodeKey, type: n.type, label: n.label ?? null, canonicalText: n.canonicalText ?? null, isCanonical: !!n.isCanonical, isThin: n.isThin, isPartial: !!n.isPartial }));
    },
    async upsertFluencyNode(args) {
      const key = `${args.scopeId}::${args.nodeKey}`;
      let n = nodes.get(key);
      if (!n) {
        // Fresh node: real DB defaults the structure/canonical columns
        // (type, parent_node_key, canonical_text → null; is_canonical → false).
        n = { nodeId: `node_${++nodeSeq}`, _scopeId: args.scopeId, nodeKey: args.nodeKey,
              type: null, parentNodeKey: null, isCanonical: false, canonicalText: null };
        nodes.set(key, n);
      }
      // A5 attach writes ONLY the learner-engagement column — it never clobbers
      // the Architect-owned structure/canonical columns (mirrors the real
      // upsertFluencyNode payload, which omits them so an attach preserves them).
      n.isThin = args.isThin; n._args = args;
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

// Batch 3 (2026-07-17, option A): buildA5Messages must surface each canonical
// node's canonical_text + label so A5 matches productions BY CONTENT (branch AND
// leaf), independent of whether session-gameplan ids equal master unit_ids.
// CE: fails if buildA5Messages drops canonical_text/label from the existing block.
test('buildA5Messages: canonical word bank surfaced with canonical_text + label (branch + leaf)', () => {
  const existing = [
    { nodeKey: 'p1', type: 'trunk', parentNodeKey: null, label: 'Reversal of reputation', canonicalText: 'reversal of reputation', isCanonical: true },
    { nodeKey: 'p1.l1', type: 'leaf', parentNodeKey: 'p1', label: 'liberal', canonicalText: 'confident / secure', isCanonical: true },
  ];
  const [msg] = buildA5Messages([{ role: 'user', content: 'hi' }], { principle_hierarchy: [] }, existing);
  assert.match(msg.content, /reversal of reputation/, 'branch canonical_text present');
  assert.match(msg.content, /confident \/ secure/, 'leaf canonical_text present');
  assert.match(msg.content, /"canonical_text"/, 'the field is labeled so A5 knows what to match on');
  assert.match(msg.content, /"node_key": "p1\.l1"/, 'leaf node is offered for attach too');
});

// New contract (2026-07-17): the Architect's canonical word-bank write owns
// structure (type / parent_node_key / canonical_text); A5 only ATTACHES. So A5
// must NOT pass structure columns, and a fresh off-map node (plan F1: the learner
// produced something with no canonical node) is created BARE + non-canonical.
// Counter-example: fails if the A5 call re-adds type/parentNodeKey, or if
// upsertFluencyNode defaults is_canonical true.
test('A5 attach passes no structure; off-map node created bare + non-canonical (F1)', async () => {
  const db = makeFakeDb(PROJECT_META);
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  for (const n of db._nodes.values()) {
    assert.equal(n.type, null, 'off-map node: type null (DB default)');
    assert.equal(n.parentNodeKey, null, 'off-map node: parent null');
    assert.equal(n.isCanonical, false, 'off-map node: is_canonical false (F1)');
    assert.ok(n._args && !('type' in n._args) && !('parentNodeKey' in n._args),
      'A5 must not pass structure columns to upsertFluencyNode');
  }
});

// A5 attaching to a PRE-WRITTEN canonical node (the Architect's word bank) must
// not clobber its structure — and the learner's production still attaches as a
// trace. Counter-example: fails if upsertFluencyNode writes type/canonical on
// conflict (the old behavior would have nulled type='trunk').
test('A5 attach preserves a pre-written canonical node (no clobber)', async () => {
  const db = makeFakeDb(PROJECT_META);
  const canonKey = TWO_NODES[0].node_key;                 // 'p1' — the Architect's branch
  db._nodes.set(`${PROJECT_META.projectId}::${canonKey}`, {
    nodeId: 'canon_1', _scopeId: PROJECT_META.projectId, nodeKey: canonKey,
    type: 'trunk', parentNodeKey: null, isCanonical: true,
    canonicalText: 'reversal of reputation', isThin: false,
  });
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });
  const canon = db._nodes.get(`${PROJECT_META.projectId}::${canonKey}`);
  assert.equal(canon.type, 'trunk', 'canonical type preserved');
  assert.equal(canon.isCanonical, true, 'is_canonical preserved');
  assert.equal(canon.canonicalText, 'reversal of reputation', 'canonical_text preserved');
  assert.ok(db._traces.some((t) => t.nodeId === 'canon_1'), 'production attached to the canonical node');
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

// #171: the SAME flag that gates whether A5 fires also selects WHICH published
// prompt it serves — flag ON → agent5_v2.md (Scott's attach-or-omit rework),
// flag OFF/absent → agent5.md (the v1 serving copy, kept for instant rollback).
// Counter-example: fails if the flag branch is dropped (always v1), inverted, or
// the wrong filename is read.
test('#171 loadA5Prompt: flag ON → agent5_v2.md, OFF/absent → agent5.md', () => {
  const v1 = fs.readFileSync(path.join(__dirname, '../../prompts/agent5.md'), 'utf8');
  const v2 = fs.readFileSync(path.join(__dirname, '../../prompts/agent5_v2.md'), 'utf8');
  assert.notEqual(v1, v2, 'guard: the two prompt files must differ or this test proves nothing');
  const prev = process.env.FLUENCY_ENCODING_ENABLED;
  try {
    process.env.FLUENCY_ENCODING_ENABLED = '1';
    assert.equal(loadA5Prompt(), v2, 'flag ON → v2 attach-or-omit prompt');
    process.env.FLUENCY_ENCODING_ENABLED = '0';
    assert.equal(loadA5Prompt(), v1, 'flag OFF → v1 serving copy (rollback path)');
    delete process.env.FLUENCY_ENCODING_ENABLED;
    assert.equal(loadA5Prompt(), v1, 'flag ABSENT → v1 (default; byte-identical to pre-#171)');
  } finally {
    if (prev === undefined) delete process.env.FLUENCY_ENCODING_ENABLED;
    else process.env.FLUENCY_ENCODING_ENABLED = prev;
  }
});

// =====================================================================
// A5 must never be shown the answer key (#276 item 3 residue, 2026-08-20)
// =====================================================================
// Since 9ad25ab the session brief carries each principle's `scoring_path`, and
// its derivable steps each hold a `canonical` — the correct produced relation
// Agent 4's correctness gate reads against. Agent 3 and Agent 4 are supposed to
// see it. Agent 5 is not: its job is to record what the LEARNER produced, and
// those productions are what Fluency drills afterwards.
//
// Every failure here is silent. A leaked answer key does not throw, does not
// fail anything downstream, and does not look wrong in the stored record — the
// node has a production, it simply isn't the learner's. It would surface only as
// a learner drilling words they never said.
test('A5 prompt: the scoring answer key is stripped from the principle list', () => {
  const gameplan = {
    principle_hierarchy: [
      {
        id: 'p1',
        label: 'Fixed vs variable costs',
        depends_on: [],
        analogical_rating: 'strong',
        type: 'trunk',
        unit_id: 'u1',
        scoring_n: 2,
        scoring_path: [
          { step_key: 's1', kind: 'derivable', prompt: 'q1', canonical: 'THE_SECRET_ANSWER' },
          { step_key: 's2', kind: 'derivable', prompt: 'q2', canonical: 'ANOTHER_SECRET' },
        ],
      },
    ],
  };
  const [msg] = buildA5Messages([{ role: 'user', content: 'hi' }], gameplan, []);

  assert.ok(!msg.content.includes('THE_SECRET_ANSWER'), 'a step canonical must never reach A5');
  assert.ok(!msg.content.includes('ANOTHER_SECRET'), 'a step canonical must never reach A5');
  assert.ok(!msg.content.includes('scoring_path'), 'the element set must not reach A5 at all');
  assert.ok(!msg.content.includes('scoring_n'), 'the denominator is not A5\'s business either');
});

// CE: fails if the strip is written as a deny-list on the two field names known
// today. The substrate is Scott's and still moving; the day a third
// answer-bearing field is added, a deny-list keeps passing while leaking.
test('A5 prompt: stripping is an allow-list — an unknown substrate field is withheld too', () => {
  const gameplan = {
    principle_hierarchy: [
      {
        id: 'p1',
        label: 'Fixed vs variable costs',
        depends_on: [],
        analogical_rating: 'strong',
        // a field that does not exist yet, carrying an answer
        step_level_canonical: 'FUTURE_LEAK',
      },
    ],
  };
  const [msg] = buildA5Messages([{ role: 'user', content: 'hi' }], gameplan, []);

  assert.ok(!msg.content.includes('FUTURE_LEAK'), 'unknown fields default to withheld, not forwarded');
});

// CE: fails if the strip is over-broad and takes the fields A5 actually needs.
// A5 matches productions to nodes; without label and id it has nothing to match
// against and the encoding record degrades to unattached traces.
test('A5 prompt: the fields A5 actually reads still reach it', () => {
  const gameplan = {
    principle_hierarchy: [
      {
        id: 'p1',
        label: 'Fixed vs variable costs',
        depends_on: ['p0'],
        analogical_rating: 'strong',
        type: 'trunk',
        unit_id: 'u1',
        scoring_path: [{ step_key: 's1', kind: 'derivable', canonical: 'x' }],
      },
    ],
  };
  const [msg] = buildA5Messages([{ role: 'user', content: 'hi' }], gameplan, []);

  for (const kept of ['p1', 'Fixed vs variable costs', 'analogical_rating', 'trunk', 'u1']) {
    assert.ok(msg.content.includes(kept), `A5 still needs ${kept}`);
  }
});

// CE: fails if the strip mutates the gameplan in place. The same object is
// persisted on the session and read by Agent 4 — quietly deleting the substrate
// from it while building an A5 prompt would destroy the score's denominator.
test('A5 prompt: building it does not mutate the stored gameplan', () => {
  const gameplan = {
    principle_hierarchy: [
      {
        id: 'p1',
        label: 'L',
        depends_on: [],
        analogical_rating: 'strong',
        scoring_n: 1,
        scoring_path: [{ step_key: 's1', kind: 'derivable', canonical: 'keep me' }],
      },
    ],
  };
  buildA5Messages([{ role: 'user', content: 'hi' }], gameplan, []);

  assert.strictEqual(gameplan.principle_hierarchy[0].scoring_n, 1);
  assert.strictEqual(gameplan.principle_hierarchy[0].scoring_path[0].canonical, 'keep me');
});

// CE: fails if the strip assumes principle_hierarchy is always a well-formed
// array. Pre-2.2.0 gameplans and the `?? gameplan` fallback both reach here.
test('A5 prompt: a missing or malformed principle list still builds a prompt', () => {
  for (const g of [{}, { principle_hierarchy: null }, { principle_hierarchy: [null, 'x'] }, null]) {
    assert.doesNotThrow(() => buildA5Messages([{ role: 'user', content: 'hi' }], g, []));
  }
});

// =====================================================================
// A5 AS THE PROJECT'S SOLE OUTBOUND WRITER (#305)
// =====================================================================
// In a project, A4 judges only — it stops emitting memory_summary,
// learner_style_ops and fluency_gaps — and A5 writes them instead, plus the new
// world_state. If A5 does not write them, NOBODY does, and the failure is the
// quietest in the system: continuity memory simply stops existing. No error,
// nothing visible until a session opens weeks later without the learner's
// history and nobody can say when it stopped.

const OUTBOUND = {
  memory_summary: 'reasons backwards from the artifact',
  learner_style_ops: [{ op: 'add', node_key: 'style1', style_text: 'verse by verse' }],
  fluency_gaps: [{ term: 'invariant', class: 'term' }],
  world_state: { artifact_stretch: 'ch. 3 drafted' },
};

function a5ReturningFull(extra) {
  return async () => ({
    content: [{ type: 'tool_use', name: 'record_encoding', input: { nodes: TWO_NODES, ...extra } }],
  });
}

function withOutboundSpies(db) {
  db.recordMemory = async (a) => { (db._memory = db._memory || []).push(a); };
  db.applyStyleNodeOps = async (a) => { (db._style = db._style || []).push(a); };
  db.markFluencyNodesSharpenDue = async (a) => { (db._fluency = db._fluency || []).push(a); };
  db.setProjectWorldState = async (pid, ws) => {
    (db._world = db._world || []).push({ pid, ws });
    return { updated: true };
  };
  return db;
}

test('#305: a PROJECT close writes all four outbound fields', async () => {
  // Counter-example: shipping the A4 half of the cut (A4 stops emitting) without
  // this half. Every project session would lose its continuity memory, fluency
  // routing and world state at once, and the encoding record would still report
  // 'complete'.
  const db = withOutboundSpies(makeFakeDb(PROJECT_META));
  await runEncodingRecord(SID, { db, callModelWithTool: a5ReturningFull(OUTBOUND) });

  assert.equal(db._memory.length, 1);
  assert.equal(db._memory[0].memoryText, OUTBOUND.memory_summary);
  assert.equal(db._style.length, 1);
  assert.equal(db._fluency.length, 1);
  assert.deepEqual(db._world[0], { pid: 'proj1', ws: OUTBOUND.world_state });
  assert.equal(db._status[db._status.length - 1], 'complete');
});

test('#305: a STANDALONE close writes none of them', async () => {
  // The relocation is project-only. Counter-example: dropping the `if (projectId)`
  // guard — a standalone session has no project to attach memory or a world to,
  // and world_state would be written against a null project.
  const db = withOutboundSpies(makeFakeDb({
    phase: 'closed', projectId: null, userId: 'user1', gameplan: {},
  }));
  await runEncodingRecord(SID, { db, callModelWithTool: a5ReturningFull(OUTBOUND) });

  assert.equal(db._memory, undefined);
  assert.equal(db._world, undefined);
  assert.equal(db._status[db._status.length - 1], 'complete');
});

test('#305: omitting the outbound fields is a no-op, not a failure', async () => {
  // The standalone A5 prompt emits none of them, and Scott's project prompt is
  // not published yet. Absent must stay a clean no-op.
  const db = withOutboundSpies(makeFakeDb(PROJECT_META));
  await runEncodingRecord(SID, { db, callModelWithTool: a5Returning(TWO_NODES) });

  assert.equal(db._memory, undefined);
  assert.equal(db._world, undefined);
  assert.equal(db._status[db._status.length - 1], 'complete');
  assert.equal(db._traces.length, 2, 'the encoding record itself still landed');
});

test('#305: an EMPTY world_state is rejected rather than overwriting a good one', async () => {
  // A5 emitting {} means it had nothing to say. Writing it would replace the
  // project's real world with nothing, and the Architect would then author the
  // next episode against an empty world — silently.
  const db = withOutboundSpies(makeFakeDb(PROJECT_META));
  await runEncodingRecord(SID, {
    db, callModelWithTool: a5ReturningFull({ ...OUTBOUND, world_state: {} }),
  });

  assert.equal(db._world, undefined, 'no write attempted');
  assert.equal(db._status[db._status.length - 1], 'complete', 'and the record still completes');
});

test('#305: the outbound writes run BEFORE the status flips to complete', async () => {
  // Ordering is what makes the existing retry cover them. Counter-example: writing
  // them after setEncodingStatus('complete') — a crash in between would leave the
  // job marked done with the memory never written, and the retry path only
  // re-fires on 'failed' or never-ran.
  const order = [];
  const db = makeFakeDb(PROJECT_META);
  db.recordMemory = async () => { order.push('memory'); };
  db.applyStyleNodeOps = async () => { order.push('style'); };
  db.markFluencyNodesSharpenDue = async () => { order.push('fluency'); };
  db.setProjectWorldState = async () => { order.push('world'); return { updated: true }; };
  const origStatus = db.setEncodingStatus;
  db.setEncodingStatus = async (sid, s) => { order.push(`status:${s}`); return origStatus(sid, s); };

  await runEncodingRecord(SID, { db, callModelWithTool: a5ReturningFull(OUTBOUND) });

  assert.ok(order.indexOf('memory') < order.indexOf('status:complete'));
  assert.ok(order.indexOf('world') < order.indexOf('status:complete'));
});
