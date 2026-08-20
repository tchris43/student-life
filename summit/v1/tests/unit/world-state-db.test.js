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

// SUPERSEDED 2026-08-20 by the #305 widening (migration 086). This used to assert
// "an object is not a valid world_state" — true when the column was text, false
// now that A5 writes a structured world_state into jsonb.
//
// ⚠ It did not go RED when the contract flipped: makeFake() with no result
// resolves {data:null}, so `updated:!!data` was false whatever the guard did. The
// test passed for a reason unrelated to its own name. Rewritten to assert the
// property that is still true and is still load-bearing — a value that carries no
// world never reaches the database.
test('setProjectWorldState: a value carrying no world never reaches the DB', async () => {
  const fake = makeFake({ result: { data: { id: 'proj-1' }, error: null } });
  db.__setMockClient(fake);
  assert.deepEqual(await db.setProjectWorldState('proj-1', 42), { updated: false });
  assert.equal(fake.updateCalled, false);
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

// =====================================================================
// The jsonb widening (#305, migration 086) — CONTRACT
// =====================================================================
// world_state became jsonb when Agent 5 took over as the project's sole outbound
// writer in project mode. Two writers now exist with different value shapes:
// Agent 3's original free-form note (a string) and A5's per-archetype structure
// (an object). This block pins that BOTH are accepted and that the empty shapes
// are still rejected.
//
// Why it matters that the rejects stay rejects: a missed write leaves the last
// good world in place, which is fine. An accepted EMPTY write overwrites a good
// world with nothing — and the next session then opens against a world that
// silently forgot everything, with no error anywhere.

test('setProjectWorldState: an A5 OBJECT is written (the #305 widening)', async () => {
  // Counter-example: leaving the original `typeof worldState !== 'string'` guard
  // in place after the column became jsonb. Every A5 write would return
  // {updated:false} and be logged as a benign fail-soft miss — so world_state
  // would simply never be written again, and the Architect would author every
  // episode against a stale world. Nothing would error.
  const fake = makeFake({ result: { data: { id: 'proj-1' }, error: null } });
  db.__setMockClient(fake);
  const worldState = { artifact_stretch: 'ch. 3 drafted', open_threads: ['the index'] };
  const r = await db.setProjectWorldState('proj-1', worldState);
  assert.equal(r.updated, true);
  assert.deepEqual(fake.payload, { world_state: worldState });
});

test('setProjectWorldState: the legacy STRING note still works', async () => {
  // The W3 path is not retired — every pre-cutover close still writes a note.
  const fake = makeFake({ result: { data: { id: 'proj-1' }, error: null } });
  db.__setMockClient(fake);
  const r = await db.setProjectWorldState('proj-1', 'the archive is still flooded');
  assert.equal(r.updated, true);
  assert.deepEqual(fake.payload, { world_state: 'the archive is still flooded' });
});

test('setProjectWorldState: empty shapes are STILL rejected, no write attempted', async () => {
  // Counter-example: widening the guard to a bare `if (!worldState)` — `{}` and
  // `[]` are both truthy in JS, so an A5 turn that produced nothing would
  // overwrite a good world with an empty object.
  for (const empty of ['', {}, [], null, undefined, 0, 42, true]) {
    const fake = makeFake({ result: { data: { id: 'proj-1' }, error: null } });
    db.__setMockClient(fake);
    const r = await db.setProjectWorldState('proj-1', empty);
    assert.equal(r.updated, false, `${JSON.stringify(empty)} must not write`);
    assert.equal(fake.updateCalled, false, `${JSON.stringify(empty)} must not reach the DB`);
  }
});

test('setProjectWorldState: an object write is still FAIL-SOFT on a DB error', async () => {
  // The W3 invariant must survive the widening: a miss can never block the close.
  const fake = makeFake({ result: { data: null, error: { message: 'db down' } } });
  db.__setMockClient(fake);
  const r = await db.setProjectWorldState('proj-1', { a: 1 });
  assert.equal(r.updated, false);
});
