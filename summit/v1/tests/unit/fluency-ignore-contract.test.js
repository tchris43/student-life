// Contract tests for the fluency_nodes.ignored SELECTION filter (Card Mode
// item 1 — plan: notes/plans/fluency_card_mode_plan.md, migration 060).
//
// The invariant every Fluency selection surface relies on:
//
//   - db.listFluencyNodes({ scopeId })                → query filters ignored=false
//   - db.listFluencyNodes({ scopeId, includeIgnored: true }) → NO ignored filter
//     (the A5 encoding-attach read: ignore = "don't drill", NOT "stop recording")
//   - db.listFluencyScopesForUser(userId)             → query filters ignored=false
//     (the cross-project "GO" plan must not resurface ignored nodes)
//   - db.setFluencyNodeIgnored writes ignored for exactly (scope_id, node_key)
//
// Consumers that get the exclusion FOR FREE via the db default (and would
// silently regress if the default flipped): drill context (fluency-drill.js
// buildDrillContext), speed round build+submit (fluency-speed-runtime.js),
// card deck (fluency-cards.js).
//
// COUNTER-EXAMPLES (what change makes each test fail):
//   - drop the .eq('ignored', false) default → "default excludes" tests fail →
//     ignored nodes silently reappear in every drill/deck/speed selection;
//   - make includeIgnored:true still filter → the attach test fails → A5 stops
//    recording traces for ignored nodes (the recording-vs-selection seam);
//   - write ignored without the node_key eq → the setter test fails → one
//     Ignore click would ignore the whole scope.
//
// Run: node --test tests/unit/fluency-ignore-contract.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// Fake Supabase client that RECORDS the filter chain. Terminal shapes used by
// the helpers under test: awaiting the chain after .order() / .eq() — so the
// chain is thenable, resolving to the configured {data, error}.
function makeRecordingFake(result) {
  const calls = { eq: [], update: null, from: [] };
  const chain = {
    from(t) { calls.from.push(t); return chain; },
    select() { return chain; },
    order() { return chain; },
    update(payload) { calls.update = payload; return chain; },
    eq(col, val) { calls.eq.push([col, val]); return chain; },
    then(resolve, reject) {
      return Promise.resolve(result || { data: [], error: null }).then(resolve, reject);
    },
  };
  return { chain, calls };
}

test.afterEach(() => { db.__setMockClient(null); });

// ---------------------------------------------------------------------------
// listFluencyNodes
// ---------------------------------------------------------------------------

test('listFluencyNodes: DEFAULT query filters ignored=false', async () => {
  const { chain, calls } = makeRecordingFake({ data: [], error: null });
  db.__setMockClient(chain);
  await db.listFluencyNodes({ scopeId: 'scope-1' });
  assert.deepEqual(
    calls.eq.filter(([col]) => col === 'ignored'),
    [['ignored', false]],
    'default read must carry the ignored=false filter',
  );
});

test('listFluencyNodes: includeIgnored:true does NOT filter ignored (A5 attach read)', async () => {
  const { chain, calls } = makeRecordingFake({ data: [], error: null });
  db.__setMockClient(chain);
  await db.listFluencyNodes({ scopeId: 'scope-1', includeIgnored: true });
  assert.deepEqual(
    calls.eq.filter(([col]) => col === 'ignored'),
    [],
    'includeIgnored:true must not add an ignored filter',
  );
});

test('listFluencyNodes: rows map through with the ignored field exposed', async () => {
  const row = {
    id: 'n1', node_key: 'l_mark', parent_node_key: 'u7', type: 'leaf', label: 'Marking',
    canonical_text: 'x', canonical_reasoning: null, material_type: null,
    is_canonical: true, is_thin: false, is_partial: false, sharpen_due: false,
    ignored: false, created_at: 't0', updated_at: 't1',
  };
  const { chain } = makeRecordingFake({ data: [row], error: null });
  db.__setMockClient(chain);
  const out = await db.listFluencyNodes({ scopeId: 'scope-1' });
  assert.equal(out.length, 1);
  assert.equal(out[0].nodeKey, 'l_mark');
  assert.equal(out[0].ignored, false);
});

// ---------------------------------------------------------------------------
// listFluencyScopesForUser (cross-project plan)
// ---------------------------------------------------------------------------

test('listFluencyScopesForUser: query filters ignored=false', async () => {
  const { chain, calls } = makeRecordingFake({ data: [], error: null });
  db.__setMockClient(chain);
  await db.listFluencyScopesForUser('user-1');
  assert.deepEqual(
    calls.eq.filter(([col]) => col === 'ignored'),
    [['ignored', false]],
    'the GO-plan read must never resurface ignored nodes',
  );
});

// ---------------------------------------------------------------------------
// setFluencyNodeIgnored
// ---------------------------------------------------------------------------

test('setFluencyNodeIgnored: updates ignored=true scoped to (scope_id, node_key)', async () => {
  const { chain, calls } = makeRecordingFake({ data: [{ id: 'n1' }], error: null });
  db.__setMockClient(chain);
  const out = await db.setFluencyNodeIgnored({ scopeId: 'scope-1', nodeKey: 'l_mark', ignored: true });
  assert.equal(out.updated, true);
  assert.equal(calls.update.ignored, true); // updated_at also written (sibling-style) — not pinned
  assert.deepEqual(
    calls.eq.sort(),
    [['node_key', 'l_mark'], ['scope_id', 'scope-1']].sort(),
    'must target exactly one node in one scope — never the whole scope',
  );
});

test('setFluencyNodeIgnored: missing args → {updated:false}, no throw', async () => {
  const { chain } = makeRecordingFake({ data: [], error: null });
  db.__setMockClient(chain);
  assert.deepEqual(await db.setFluencyNodeIgnored({ scopeId: null, nodeKey: 'k' }), { updated: false });
  assert.deepEqual(await db.setFluencyNodeIgnored({ scopeId: 's', nodeKey: null }), { updated: false });
});

test('setFluencyNodeIgnored: db error → {updated:false}, never throws', async () => {
  const { chain } = makeRecordingFake({ data: null, error: { message: 'boom' } });
  db.__setMockClient(chain);
  assert.deepEqual(
    await db.setFluencyNodeIgnored({ scopeId: 's', nodeKey: 'k', ignored: true }),
    { updated: false },
  );
});

test('setFluencyNodeIgnored: 0 rows matched (bad node_key) → {updated:false}', async () => {
  const { chain } = makeRecordingFake({ data: [], error: null });
  db.__setMockClient(chain);
  assert.deepEqual(
    await db.setFluencyNodeIgnored({ scopeId: 's', nodeKey: 'nope', ignored: true }),
    { updated: false },
  );
});
