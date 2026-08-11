// Contract test for the LEAF KIND surface — fluency_nodes.kind (migration 069,
// shared-todo #249, Scott 2026-08-05). Pins ONE invariant across every consumer:
//
//   the Master Decomposer's per-leaf `kind` ('conceptual'|'recall') survives the
//   whole trip — store (writeCanonicalFluencyNodes) → read (listFluencyNodes) →
//   the DRILL'S RUNTIME PAYLOAD (the rendered queue line the agent actually sees).
//
// Why a contract test and not just unit coverage: the expensive failure here is
// SILENT. `input: true` is authored by the Decomposer, stored nowhere, and reaches
// the drill never — so a non-derivable leaf still gets a "take your best guess"
// cue and nothing errors. Scott named that failure explicitly on #249. A column
// that lands in the DB but not in the rendered string is inert in exactly the same
// way, and no existing test would notice: the write test asserts the row, the
// drill test asserts the queue, and neither asserts they carry the same field.
// This test is the one that fails when a future edit breaks the LAST hop.
//
// Honest floor: this pins the KNOWN consumers (the two db mappers + the drill
// renderer). It cannot cover a consumer nobody grepped, and it does NOT prove the
// drill PROMPT reads the field — as of 2026-08-06 neither the published prompt nor
// Scott's draft mentions `kind`. Transport is provably here; behavior is Scott's half.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');
const { buildDrillContext } = require('../../lib/fluency-drill.js');

// ---------------------------------------------------------------------------
// Hop 1 — STORE. The Decomposer's leaf.kind lands on the row, verbatim.
// ---------------------------------------------------------------------------

function makeClient() {
  const calls = [];
  const client = {
    from(table) {
      const ctx = { table, op: null, rows: null, opts: null, cols: null };
      const builder = {
        upsert(rows, opts) { ctx.op = 'upsert'; ctx.rows = rows; ctx.opts = opts; calls.push(ctx); return builder; },
        select(cols) { ctx.cols = cols; if (!ctx.op) { ctx.op = 'select'; calls.push(ctx); } return builder; },
        eq() { return builder; },
        order() { return Promise.resolve({ data: [], error: null }); },
        single() { return Promise.resolve({ data: { id: 'n1' }, error: null }); },
        then(f, r) { return Promise.resolve({ data: null, error: null }).then(f, r); },
      };
      return builder;
    },
    async rpc() { return { data: null, error: null }; },
  };
  return { client, calls };
}

test.afterEach(() => db.__setMockClient(null));

const DECOMP = [{
  unit_id: 'p1',
  label: 'Sennacherib falls',
  canonical_branch: { label: 'Sennacherib falls', canonical_text: 'the siege breaks' },
  leaves: [
    { leaf_key: 'p1.why', label: 'why the garden image fits', canonical_text: 'besieged, isolated Zion', kind: 'conceptual' },
    { leaf_key: 'p1.nisroch', label: 'Nisroch', canonical_text: 'the god in whose house he died', kind: 'recall' },
    { leaf_key: 'p1.old', label: 'legacy leaf', canonical_text: 'unmarked' }, // Decomposer not yet published
  ],
}];

test('store: leaf.kind is written verbatim; unmarked → null; a trunk never carries kind', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);

  await db.writeCanonicalFluencyNodes({
    userId: 'u1', scopeId: 'proj1', projectId: 'proj1', decomposition: DECOMP,
  });

  const call = calls.find((c) => c.table === 'fluency_nodes' && c.op === 'upsert');
  const byKey = Object.fromEntries(call.rows.map((r) => [r.node_key, r]));

  assert.equal(byKey['p1.why'].kind, 'conceptual', 'a conceptual leaf stores conceptual');
  assert.equal(byKey['p1.nisroch'].kind, 'recall', 'a recall leaf stores recall');
  assert.equal(byKey['p1.old'].kind, null, 'an unmarked leaf stores NULL, not a defaulted value — provenance survives');
  assert.equal(byKey.p1.kind, null, 'branches are conceptual by definition and carry no kind');
  // CE: fails if writeCanonicalFluencyNodes drops `kind` from the leaf row (the
  // #249 failure), or defaults NULL → 'conceptual' at write time (which would make
  // "authored conceptual" and "never authored" indistinguishable in the table).
});

// #251: the vocabulary moved to conceptual|recall on 2026-08-07. #249's
// 'reasoned' is REMOVED, not aliased (Taylor 2026-08-07) — the schema enum
// rejects it outright so a stale Decomposer fails loudly, and normalizeLeafKind
// is the second gate that keeps an unrecognized value from reaching a reader.
test('store: the retired #249 spelling is NOT accepted; any unknown value → null', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);

  await db.writeCanonicalFluencyNodes({
    userId: 'u1',
    scopeId: 'proj1',
    projectId: 'proj1',
    decomposition: [{
      unit_id: 'p2',
      label: 'unit',
      leaves: [
        { leaf_key: 'p2.legacy', label: 'legacy spelling', kind: 'reasoned' },
        { leaf_key: 'p2.junk', label: 'typo', kind: 'Recall ' },
      ],
    }],
  });

  const call = calls.find((c) => c.table === 'fluency_nodes' && c.op === 'upsert');
  const byKey = Object.fromEntries(call.rows.map((r) => [r.node_key, r]));

  assert.equal(byKey['p2.legacy'].kind, null, "the retired 'reasoned' is not silently accepted — it stores NULL");
  assert.equal(byKey['p2.junk'].kind, null, 'an unrecognized value stores NULL → the safe generate-it default');
  // CE: fails if 'reasoned' is re-aliased to 'conceptual' — the retired vocabulary
  // would then keep working silently, which is exactly what Taylor ruled against on
  // 2026-08-07 (a loud failure Scott can see beats a stale word nobody notices).
  // Also fails if normalizeLeafKind is dropped and kind is stored raw, or if the
  // fallback flips to 'recall' — which would start handing learners answers on any
  // leaf whose kind was mistyped.
});

// The schema enum is the FIRST gate and the one that fails loudly. normalizeLeafKind
// only ever sees a value that got past it (or a legacy row); it must never be the
// thing that quietly rescues a retired word.
test('schema: the leaf kind enum is exactly conceptual|recall', () => {
  const schema = require('../../schemas/master_gameplan.json');
  const leafKind = schema.properties.decomposition.items.properties.leaves.items.properties.kind;
  assert.deepEqual(leafKind.enum, ['conceptual', 'recall']);
  // CE: fails if 'reasoned' is added back to the enum — a stale Decomposer would
  // then validate clean and the cutover would silently never finish.
});

// ---------------------------------------------------------------------------
// Hop 2 — READ. Both fluency-node mappers must SELECT the column, or every
// downstream read silently sees undefined.
// ---------------------------------------------------------------------------

test('read: both fluency_nodes selects request the kind column', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);

  await db.listFluencyNodes({ scopeId: 'proj1' });
  await db.listFluencyScopesForUser('u1');

  const selects = calls.filter((c) => c.table === 'fluency_nodes' && c.cols);
  assert.equal(selects.length, 2, 'both reads ran');
  for (const s of selects) {
    assert.match(s.cols, /\bkind\b/, 'the select list must name kind or the mapper reads undefined');
  }
  // CE: fails if a future column edit rewrites either select list and drops kind —
  // the exact way a stored field goes inert without any error.
});

// ---------------------------------------------------------------------------
// Hop 3 — THE DRILL PAYLOAD. The load-bearing hop: the rendered queue line IS
// what the agent sees. A field absent here is inert no matter what the DB holds.
// ---------------------------------------------------------------------------

function ctxDb(nodes) {
  return {
    async listFluencyNodes() { return nodes; },
    async getFluencyRepsByNodeIds() { return []; },
    async getFluencySpeedItemsByNodeIds() { return []; },
    async getSharpSentences() { return []; },
    // every node built (has a trace) so all of them reach the rendered queue
    async getFluencyTracesByNodeIds(ids) {
      return Object.fromEntries(ids.map((id) => [id, { verbatimSnippet: 'built it', reasoningTrace: null }]));
    },
  };
}

// canonicalText on every node: since #267 a node with none is not drillable at all, so
// a fixture without it never reaches the rendered queue line these tests read.
const NODES = [
  { id: 1, nodeKey: 'p1', type: 'trunk', parentNodeKey: null, label: 'Sennacherib falls', kind: null, canonicalText: 'the boast becomes the indictment' },
  { id: 2, nodeKey: 'p1.why', type: 'leaf', parentNodeKey: 'p1', label: 'why the image fits', kind: 'conceptual', canonicalText: 'the image fits because...' },
  { id: 3, nodeKey: 'p1.nisroch', type: 'leaf', parentNodeKey: 'p1', label: 'Nisroch', kind: 'recall', canonicalText: 'Nisroch — the temple of his god' },
  { id: 4, nodeKey: 'p1.old', type: 'leaf', parentNodeKey: 'p1', label: 'legacy leaf', kind: null, canonicalText: 'a legacy kernel' },
];

function lineFor(contextText, nodeKey) {
  return contextText.split('\n').find((l) => l.includes(`key: ${nodeKey} `));
}

test('drill payload: kind reaches the rendered queue line for every leaf', async () => {
  const { contextText } = await buildDrillContext({ db: ctxDb(NODES) }, { scope: { projectId: 'proj1' } });

  assert.match(lineFor(contextText, 'p1.why'), /kind: conceptual/, 'a conceptual leaf is marked conceptual');
  assert.match(lineFor(contextText, 'p1.nisroch'), /kind: recall/, 'a recall leaf is marked recall — the whole point of #249');
  // CE: fails if renderNodeItem stops emitting kind — i.e. the column is stored,
  // read, and STILL never reaches the agent. That is the `input: true` failure
  // Scott flagged, and it is invisible to every other test in the suite.
});

test('drill payload: an unmarked leaf renders the safe default conceptual', async () => {
  const { contextText } = await buildDrillContext({ db: ctxDb(NODES) }, { scope: { projectId: 'proj1' } });

  assert.match(lineFor(contextText, 'p1.old'), /kind: conceptual/,
    'a leaf the Decomposer never marked degrades to generate-it, never to hand-it-over');
  // CE: fails if the default flips to 'recall' or renders 'null'/'undefined' — a
  // forgotten mark would then start SHOWING learners answers they should generate.
});

test('drill payload: a trunk renders no kind at all', async () => {
  const { contextText } = await buildDrillContext({ db: ctxDb(NODES) }, { scope: { projectId: 'proj1' } });

  assert.ok(!/kind:/.test(lineFor(contextText, 'p1')), 'branches are conceptual by definition — no kind on the line');
  // CE: fails if the render stops being leaf-gated and starts stamping kind on
  // branches, which would invite the drill to run a branch as a recall item.
});

// =================================================================
// #266 — `input: true`, the NON-DERIVABLE GIVEN
// =================================================================
// The Decomposer has authored this mark since #195 item 6, but it was stored nowhere
// and never reached the drill, so a leaf with nothing to reason TO still got a "take
// your best guess" cue. Migration 072 gives it a column; the drill renderer is the
// consumer. Taylor ruled 2026-08-11: the leaf is still DRILLED, but the drill HANDS
// the given rather than asking the learner to mine it.
//
// This is the same end-to-end shape as `kind`: authored → stored raw → rendered with
// the default applied at the renderer. A column that never lands in the queue line is
// inert, which is precisely the failure being closed.

const INPUT_NODES = [
  { id: 1, nodeKey: 'q1', type: 'trunk', parentNodeKey: null, label: 'The siege', canonicalText: 'the trunk kernel', isInput: null },
  { id: 2, nodeKey: 'q1.given', type: 'leaf', parentNodeKey: 'q1', label: '185,000', kind: 'recall', canonicalText: '185,000 fell in the night', isInput: true },
  { id: 3, nodeKey: 'q1.derive', type: 'leaf', parentNodeKey: 'q1', label: 'why the boast fails', kind: 'conceptual', canonicalText: 'the boast names the fall', isInput: false },
  { id: 4, nodeKey: 'q1.legacy', type: 'leaf', parentNodeKey: 'q1', label: 'legacy leaf', kind: null, canonicalText: 'a legacy kernel', isInput: null },
];

test('#266: an input leaf renders GIVEN — the drill hands it, never asks for it', async () => {
  const { contextText } = await buildDrillContext({ db: ctxDb(INPUT_NODES) }, { scope: { projectId: 'proj1' } });
  const line = lineFor(contextText, 'q1.given');
  assert.match(line, /input: GIVEN/);
  assert.match(line, /HAND this to the learner/);
  // CE: fails if the renderer stops emitting the mark — the column would then be
  // stored, read, and STILL invisible to the agent, which is the exact pre-#266 state.
});

// The default is "derive as usual" in BOTH the false and the never-authored case. CE:
// fails if the default flips — a forgotten mark would start handing learners answers
// they were supposed to build, the silent-loss direction.
test('#266: false and unmarked leaves render no GIVEN mark', async () => {
  const { contextText } = await buildDrillContext({ db: ctxDb(INPUT_NODES) }, { scope: { projectId: 'proj1' } });
  assert.doesNotMatch(lineFor(contextText, 'q1.derive'), /GIVEN/);
  assert.doesNotMatch(lineFor(contextText, 'q1.legacy'), /GIVEN/);
});

// A branch is a principle to build, never a handed given — the mark is leaf-level only.
test('#266: a trunk never renders the GIVEN mark', async () => {
  const nodes = [{ ...INPUT_NODES[0], isInput: true }, INPUT_NODES[1]];
  const { contextText } = await buildDrillContext({ db: ctxDb(nodes) }, { scope: { projectId: 'proj1' } });
  assert.doesNotMatch(lineFor(contextText, 'q1'), /GIVEN/);
});

// An input leaf STAYS in the queue (Taylor's ruling: handed, not skipped). CE: fails if
// someone implements #266 as an exclusion — the learner would never revisit a fact they
// are expected to hold.
test('#266: an input leaf is still drillable, not excluded', async () => {
  const { nodeIndex } = await buildDrillContext({ db: ctxDb(INPUT_NODES) }, { scope: { projectId: 'proj1' } });
  assert.ok(nodeIndex.get('q1.given'), 'a given is drilled for retention, not dropped');
});
