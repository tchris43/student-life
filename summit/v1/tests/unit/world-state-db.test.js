// Unit tests for the world-state carry-forward plumbing (todo #121 W3).
//
// The load-bearing property is FAIL-SOFT: setProjectWorldState must NEVER throw
// and must never claim success it didn't get — a save miss at close must not be
// able to block the close or the score (spec F2). getProjectWorldState reads
// fail-soft (null on absent/error) so a miss just opens the world fresh (F3).
//
// Run: node --test tests/unit/world-state-db.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// Minimal fake Supabase client: every chained method returns the chain; the
// terminal .maybeSingle() resolves to a configurable {data,error}. Records the
// update payload + eq filters so we can assert the write shape.
function makeFake({ result, throwOnUpdate } = {}) {
  const chain = {
    payload: null,
    filters: {},
    updateCalled: false,
    from() { return chain; },
    select() { return chain; },
    update(p) {
      chain.updateCalled = true;
      chain.payload = p;
      if (throwOnUpdate) throw new Error('simulated sync throw');
      return chain;
    },
    eq(k, v) { chain.filters[k] = v; return chain; },
    async maybeSingle() { return result || { data: null, error: null }; },
  };
  return chain;
}

test.afterEach(() => { db.__setMockClient(null); });

// =====================================================================
// setProjectWorldState — FAIL-SOFT write
// =====================================================================

test('setProjectWorldState: happy path returns {updated:true} + writes the right shape', async () => {
  const fake = makeFake({ result: { data: { id: 'proj-1' }, error: null } });
  db.__setMockClient(fake);
  const r = await db.setProjectWorldState('proj-1', 'the world now: artifact half-built');
  assert.deepEqual(r, { updated: true });
  assert.deepEqual(fake.payload, { world_state: 'the world now: artifact half-built' });
  assert.equal(fake.filters.id, 'proj-1');
});

test('setProjectWorldState: empty note short-circuits — no write, {updated:false}', async () => {
  const fake = makeFake({ result: { data: { id: 'proj-1' }, error: null } });
  db.__setMockClient(fake);
  const r = await db.setProjectWorldState('proj-1', '');
  assert.deepEqual(r, { updated: false });
  assert.equal(fake.updateCalled, false, 'must not attempt a write for an empty note');
  // Counter-example: dropping the `!worldState` guard would call update('') and
  // clobber a real prior world with nothing.
});

test('setProjectWorldState: missing projectId → {updated:false}, no throw', async () => {
  db.__setMockClient(makeFake());
  assert.deepEqual(await db.setProjectWorldState(null, 'note'), { updated: false });
});

test('setProjectWorldState: non-string note → {updated:false}, no throw', async () => {
  db.__setMockClient(makeFake());
  assert.deepEqual(await db.setProjectWorldState('proj-1', { not: 'a string' }), { updated: false });
});

test('setProjectWorldState: DB error is swallowed → {updated:false}, NEVER throws', async () => {
  db.__setMockClient(makeFake({ result: { data: null, error: { message: 'db down' } } }));
  const r = await db.setProjectWorldState('proj-1', 'note');
  assert.deepEqual(r, { updated: false });
  // Counter-example: setProjectDecomposedSource THROWS here; this one must not —
  // a throw would propagate into the close/score path and block it (spec F2).
});

test('setProjectWorldState: 0 rows updated (bad projectId) → {updated:false}', async () => {
  db.__setMockClient(makeFake({ result: { data: null, error: null } }));
  assert.deepEqual(await db.setProjectWorldState('ghost', 'note'), { updated: false });
});

test('setProjectWorldState: a synchronous throw in the chain is caught → {updated:false}', async () => {
  db.__setMockClient(makeFake({ throwOnUpdate: true }));
  const r = await db.setProjectWorldState('proj-1', 'note');
  assert.deepEqual(r, { updated: false });
});

// =====================================================================
// getProjectWorldState — FAIL-SOFT read
// =====================================================================

test('getProjectWorldState: returns the stored note', async () => {
  db.__setMockClient(makeFake({ result: { data: { world_state: 'carried world' }, error: null } }));
  assert.equal(await db.getProjectWorldState('proj-1'), 'carried world');
});

test('getProjectWorldState: absent → null', async () => {
  db.__setMockClient(makeFake({ result: { data: null, error: null } }));
  assert.equal(await db.getProjectWorldState('proj-1'), null);
});

test('getProjectWorldState: DB error → null (fail-soft, opens fresh)', async () => {
  db.__setMockClient(makeFake({ result: { data: null, error: { message: 'read failed' } } }));
  assert.equal(await db.getProjectWorldState('proj-1'), null);
});

test('getProjectWorldState: missing projectId → null', async () => {
  db.__setMockClient(makeFake());
  assert.equal(await db.getProjectWorldState(null), null);
});
