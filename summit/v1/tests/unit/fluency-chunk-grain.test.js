// =====================================================================
// fluency-chunk-grain.test.js — #326, a rep knows what SIZE thing was produced
// =====================================================================
// WHAT THIS PINS. fluency_reps and fluency_speed_items were node-grain: a leaf
// recall and a whole-movement recitation landed as the same shape, so a movement
// win inflated one leaf's retention. Migration 094 adds `level` and the two
// columns a rung above the leaf needs in order to be storable at all.
//
// THE ONE THAT IS EASY TO GET WRONG. A cumulative-SESSION production has no node
// — it spans every trunk and nothing in fluency_nodes represents it — so it
// carries scope_id with a NULL node_id. That NULL is what silently disarms 084's
// dedupe index, because NULLs are DISTINCT in a unique index. If the write keeps
// using the node-keyed conflict target, a resent session turn banks TWICE and the
// system believes the learner recited the whole scope cleanly more often than
// they did. Silent, and it corrupts the exact curve #326 exists to protect.

const test = require('node:test');
const assert = require('node:assert');
const db = require('../../db.js');

// Mirrors the builder shape used by fluency-rep-idempotency.test.js.
function makeClient({ row = { id: 'r1', created_at: 'now' } } = {}) {
  const captured = {};
  const builder = {
    insert(payload) { captured.verb = 'insert'; captured.payload = payload; return builder; },
    upsert(payload, opts) {
      captured.verb = 'upsert'; captured.payload = payload; captured.opts = opts; return builder;
    },
    select() { return builder; },
    single() { return Promise.resolve({ data: row, error: null }); },
    maybeSingle() { return Promise.resolve({ data: row, error: null }); },
    // The post-write sharpen_due clear (#195 item 7) rides on the same client and
    // is best-effort; it must be answerable or the mock fails the write for a
    // reason that has nothing to do with what these tests are about.
    update() { return chain; },
  };
  // The clear is `.update().eq().eq()` — a thenable chain, so every link must
  // return something that is both chainable and awaitable.
  const chain = { eq: () => chain, then: (res) => res({ error: null }) };
  return { client: { from(t) { captured.table = t; return builder; } }, captured };
}

test.afterEach(() => db.__setMockClient(null));

// ---------------------------------------------------------------------
// the grain rides on the row
// ---------------------------------------------------------------------

// CE: fails if `level` is dropped on the floor by appendFluencyRep. The column
// would exist and every row would be NULL — read as a legacy leaf — so movement
// reps would go on inflating leaf retention exactly as before, with a migration
// applied and nothing to show it did not work.
test('a movement rep records its grain and its trunk node', async () => {
  const { client, captured } = makeClient();
  db.__setMockClient(client);

  await db.appendFluencyRep({
    nodeId: 'trunk1', drillSessionId: 's1', outcome: 'pass', level: 'movement', scopeId: 'sc1',
  });

  assert.strictEqual(captured.payload.level, 'movement');
  assert.strictEqual(captured.payload.node_id, 'trunk1');
  assert.strictEqual(captured.payload.scope_id, 'sc1');
});

// CE: fails if a caller that passes no level starts inventing one. Pins that the
// legacy leaf path is untouched and still writes the row it always did.
test('a legacy leaf rep is unchanged — no level, no scope', async () => {
  const { client, captured } = makeClient();
  db.__setMockClient(client);

  await db.appendFluencyRep({ nodeId: 'n1', drillSessionId: 's1', outcome: 'pass' });

  assert.strictEqual(captured.payload.node_id, 'n1');
  assert.ok(!('level' in captured.payload), 'level must not be invented for a leaf caller');
  assert.ok(!('scope_id' in captured.payload), 'scope_id must not be invented for a leaf caller');
});

// ---------------------------------------------------------------------
// the node-less rung
// ---------------------------------------------------------------------

// CE: fails if node_id is left required. The cumulative-session rung then cannot
// be recorded at all and #324's third rung has nowhere to write.
test('a session rep needs no node, but does need a scope', async () => {
  const { client, captured } = makeClient();
  db.__setMockClient(client);

  await db.appendFluencyRep({
    drillSessionId: 's1', outcome: 'pass', level: 'session', scopeId: 'sc1',
  });

  assert.strictEqual(captured.payload.node_id, null);
  assert.strictEqual(captured.payload.scope_id, 'sc1');
  assert.strictEqual(captured.payload.level, 'session');
});

// CE: fails if the nodeId guard is relaxed to a bare `if (!nodeId && !scopeId)`.
// A leaf caller that lost its node would then land as a scope-wide row instead of
// throwing — an unattributable rep that still counts toward something.
test('a NON-session rep with no node is still refused', async () => {
  db.__setMockClient(makeClient().client);
  await assert.rejects(
    () => db.appendFluencyRep({ drillSessionId: 's1', outcome: 'pass', scopeId: 'sc1' }),
    /nodeId required/,
  );
});

// CE: fails if a session rep is allowed through with neither node nor scope. The
// row would be an orphan: attributable to no leaf, no trunk and no scope.
test('a session rep with no scope either is refused', async () => {
  db.__setMockClient(makeClient().client);
  await assert.rejects(
    () => db.appendFluencyRep({ drillSessionId: 's1', outcome: 'pass', level: 'session' }),
    /requires scopeId/,
  );
});

// ---------------------------------------------------------------------
// TD14 — one rep per production, at the new grain too
// ---------------------------------------------------------------------

// THE LOAD-BEARING ONE. CE: fails if onConflict stays hardcoded to the node-keyed
// target. Postgres treats NULLs as distinct in a unique index, so the node-keyed
// index cannot see a node-less row — the upsert would find no conflict, insert a
// second row, and the resent session recitation would bank twice.
test('a session rep dedupes on SCOPE, because the node-keyed index cannot see it', async () => {
  const { client, captured } = makeClient();
  db.__setMockClient(client);

  await db.appendFluencyRep({
    drillSessionId: 's1', outcome: 'pass', level: 'session', scopeId: 'sc1', turnIndex: 4,
  });

  assert.strictEqual(captured.verb, 'upsert');
  assert.strictEqual(captured.opts.onConflict, 'drill_session_id,scope_id,turn_index');
  assert.strictEqual(captured.opts.ignoreDuplicates, true);
});

// CE: fails if the new scope-keyed target is applied to every row. Leaf and
// movement reps must keep using 084's index, whose behaviour this change is not
// allowed to disturb.
test('leaf and movement reps still dedupe on the NODE key from 084', async () => {
  for (const level of [undefined, 'leaf', 'movement']) {
    const { client, captured } = makeClient();
    db.__setMockClient(client);
    // eslint-disable-next-line no-await-in-loop
    await db.appendFluencyRep({
      nodeId: 'n1', drillSessionId: 's1', outcome: 'pass', level, turnIndex: 2,
    });
    assert.strictEqual(
      captured.opts.onConflict, 'drill_session_id,node_id,turn_index',
      `level=${level} must keep the node-keyed target`,
    );
  }
});

// ---------------------------------------------------------------------
// speed items — the other end Scott certifies on
// ---------------------------------------------------------------------

// CE: fails if the timed whole-session production has nowhere to land. #324
// certifies at TWO ends and this is the second one.
test('a timed session production records as a scope-level speed item', async () => {
  const { client, captured } = makeClient();
  db.__setMockClient(client);

  await db.appendFluencySpeedItem({
    speedRoundId: 'sr1', latencyMs: 91000, correct: true, level: 'session', scopeId: 'sc1',
  });

  assert.strictEqual(captured.table, 'fluency_speed_items');
  assert.strictEqual(captured.payload.node_id, null);
  assert.strictEqual(captured.payload.level, 'session');
  assert.strictEqual(captured.payload.latency_ms, 91000);
});

// CE: fails if the leaf speed round starts requiring a level it never had.
test('the existing leaf speed round is unchanged', async () => {
  const { client, captured } = makeClient();
  db.__setMockClient(client);

  await db.appendFluencySpeedItem({ nodeId: 'n1', speedRoundId: 'sr1', latencyMs: 1200, correct: true });

  assert.strictEqual(captured.payload.node_id, 'n1');
  assert.ok(!('level' in captured.payload));
});
