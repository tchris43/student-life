// Characterization tests for db.writeCanonicalFluencyNodes — the Fluency word-
// bank write (2026-07-17). Pins the LOAD-BEARING fan-out: the Master-Architect's
// decomposition → one canonical fluency_nodes row per branch (type='trunk',
// node_key=unit_id) + one per leaf (type='leaf', node_key=leaf_key, parent=unit),
// is_canonical=true, deduped on (scope_id, node_key). A silent regression here
// corrupts the drill target every learner consolidates against.
//
// Own tiny mock client (the shared projects-db mock has no .upsert()). Injected
// via db.__setMockClient. Each test documents its counter-example.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');

// Minimal mock: captures the fluency_nodes upsert payload + onConflict opts.
function makeClient() {
  const calls = [];
  const client = {
    from(table) {
      const ctx = { table, op: null, rows: null, opts: null };
      const builder = {
        upsert(rows, opts) { ctx.op = 'upsert'; ctx.rows = rows; ctx.opts = opts; calls.push(ctx); return builder; },
        select() { return builder; },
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

// p1: full canonical branch + a leaf. p2: a bare unit (Scott's Architect prompt
// not updated yet → no canonical_branch/leaves) — still gets a trunk so the node
// identity (= unit_id, the key A5 attaches on) is ready, canonical_text null.
const DECOMP = [
  {
    unit_id: 'p1', label: 'Reversal of reputation', depends_on: [],
    canonical_branch: { label: 'Reversal of reputation', canonical_text: 'reversal of reputation', reasoning: 'the honored/vile flip', material_type: 'narrative' },
    leaves: [{ leaf_key: 'p1.l1', label: 'liberal', canonical_text: 'confident / secure' }],
  },
  { unit_id: 'p2', label: 'Second unit', depends_on: ['p1'] },
];

test('fans out a trunk per unit + a leaf per leaf, is_canonical, dedup key', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);

  const res = await db.writeCanonicalFluencyNodes({
    userId: 'u1', scopeId: 'proj1', projectId: 'proj1', decomposition: DECOMP,
  });

  assert.equal(res.written, 3, 'p1 trunk + p1.l1 leaf + p2 trunk');
  const call = calls.find((c) => c.table === 'fluency_nodes' && c.op === 'upsert');
  assert.ok(call, 'must upsert fluency_nodes');
  assert.deepEqual(call.opts, { onConflict: 'scope_id,node_key' }, 'dedup on (scope_id,node_key)');

  const byKey = Object.fromEntries(call.rows.map((r) => [r.node_key, r]));

  // branch p1
  assert.equal(byKey.p1.type, 'trunk');
  assert.equal(byKey.p1.parent_node_key, null);
  assert.equal(byKey.p1.canonical_text, 'reversal of reputation');
  assert.equal(byKey.p1.canonical_reasoning, 'the honored/vile flip');
  assert.equal(byKey.p1.material_type, 'narrative', '#144: branch carries its cue direction');
  assert.equal(byKey.p1.is_canonical, true);
  assert.equal(byKey.p1.scope_id, 'proj1');
  assert.equal(byKey.p1.project_id, 'proj1');

  // leaf p1.l1
  assert.equal(byKey['p1.l1'].type, 'leaf');
  assert.equal(byKey['p1.l1'].parent_node_key, 'p1', 'leaf parents to its unit');
  assert.equal(byKey['p1.l1'].label, 'liberal');
  assert.equal(byKey['p1.l1'].canonical_text, 'confident / secure');
  assert.equal(byKey['p1.l1'].canonical_reasoning, null, 'leaves carry no branch reasoning');
  assert.equal(byKey['p1.l1'].material_type, null, '#144: cue direction is branch-level, leaves stay null');
  assert.equal(byKey['p1.l1'].is_canonical, true);

  // bare unit p2 (no canonical_branch yet) still gets a trunk, text null, label fallback
  assert.equal(byKey.p2.type, 'trunk');
  assert.equal(byKey.p2.canonical_text, null, 'canonical_text null until Scott emits it');
  assert.equal(byKey.p2.label, 'Second unit', 'falls back to unit.label');
  assert.equal(byKey.p2.is_canonical, true);
  // CE: fails if the fan-out drops leaves, mislabels type, forgets parent, or
  // omits is_canonical / the onConflict key.
});

test('empty decomposition → no upsert, written 0', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);
  const res = await db.writeCanonicalFluencyNodes({
    userId: 'u1', scopeId: 'proj1', projectId: 'proj1', decomposition: [],
  });
  assert.equal(res.written, 0);
  assert.equal(calls.length, 0, 'no upsert when there are no rows to write');
});

test('requires userId, scopeId, decomposition[]', async () => {
  const { client } = makeClient();
  db.__setMockClient(client);
  await assert.rejects(
    () => db.writeCanonicalFluencyNodes({ scopeId: 'proj1', decomposition: [] }),
    /userId, scopeId, decomposition/,
    'missing userId must throw, not silently no-op',
  );
});

// #266 — the `input: true` WRITE path. The Decomposer authors the mark per leaf; this
// is where it lands in the column (migration 072). Round-trip proof, same shape as the
// `kind` contract: authored true → stored true; authored false → stored false; absent →
// NULL, so "never authored" stays distinguishable from "authored false".
test('#266: writeCanonicalFluencyNodes stores is_input true/false/null distinctly', async () => {
  const captured = [];
  db.__setMockClient({
    from() { return this; },
    upsert(rows) { captured.push(...rows); return { error: null }; },
  });
  await db.writeCanonicalFluencyNodes({
    userId: 'u1',
    scopeId: 's1',
    decomposition: [{
      unit_id: 'u1',
      label: 'Unit',
      canonical_branch: { label: 'Unit', canonical_text: 'kernel' },
      leaves: [
        { leaf_key: 'u1.given', label: '185,000', kind: 'recall', input: true },
        { leaf_key: 'u1.derive', label: 'why', kind: 'conceptual', input: false },
        { leaf_key: 'u1.legacy', label: 'legacy', kind: 'conceptual' },
      ],
    }],
  });
  const byKey = Object.fromEntries(captured.map((r) => [r.node_key, r]));
  assert.equal(byKey['u1.given'].is_input, true);
  assert.equal(byKey['u1.derive'].is_input, false);
  assert.equal(byKey['u1.legacy'].is_input, null);
  // A branch is a principle to build, never a handed given.
  assert.equal(byKey.u1.is_input, null);
  // CE: fails if the write coerces with `!!leaf.input` — absent would become false,
  // erasing the provenance that proves the Decomposer actually authored the mark.
});

// CE: fails if a truthy non-boolean reaches the column. The schema gates it at
// master-write time, but the write boundary must not depend on that.
test('#266: a stray truthy value never becomes true in the column', async () => {
  const captured = [];
  db.__setMockClient({
    from() { return this; },
    upsert(rows) { captured.push(...rows); return { error: null }; },
  });
  await db.writeCanonicalFluencyNodes({
    userId: 'u1',
    scopeId: 's1',
    decomposition: [{
      unit_id: 'u1',
      label: 'Unit',
      leaves: [{ leaf_key: 'u1.odd', label: 'odd', input: 'yes' }],
    }],
  });
  assert.equal(captured.find((r) => r.node_key === 'u1.odd').is_input, null);
});
