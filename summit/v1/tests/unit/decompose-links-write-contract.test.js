// Contract test for the decompose-turn WRITE surface after shared-todo #258 added the
// build-layer links. `setProjectDecomposeOutput` has three call sites in
// lib/curriculum-designer.js (single-chunk store, map-reduce reconcile, and — via
// setDecomposeChunk — the per-chunk staging path), and each one now hands it a third
// artifact. The invariant every one of them relies on:
//
//   - prose + decomposition + links land in ONE update (never a partial carve);
//   - an OMITTED links argument writes NOTHING to the links column, so a legacy or
//     flag-off caller cannot blank an already-stored build layer;
//   - an EMPTY array is a real authored value and IS written (the Decomposer saying
//     "no links here" must be distinguishable from "this caller doesn't do links").
//
// COUNTER-EXAMPLE: change the spread guard to `master_decomposition_links: links || []`
// and the "omitted links → column absent from the update" test fails — which is exactly
// the regression that would let a caller that knows nothing about links silently erase
// them on any re-store.
//
// Run: node --test tests/unit/decompose-links-write-contract.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// Fake Supabase client that captures the payload handed to .update().
function makeFake(captured, result) {
  const chain = {
    from() { return chain; },
    update(payload) { captured.payload = payload; return chain; },
    eq() { return chain; },
    select() { return chain; },
    async maybeSingle() { return result || { data: { id: 'proj-1' }, error: null }; },
  };
  return chain;
}

test.afterEach(() => { db.__setMockClient(null); });

const DECOMP = [{ unit_id: 'u1', label: 'One', depends_on: [] }];
const LINKS = [{ from_unit_id: 'u1', to_unit_id: 'u2', statement: 'one grounds two' }];

test('setProjectDecomposeOutput: prose + decomposition + links land in ONE update', async () => {
  const captured = {};
  db.__setMockClient(makeFake(captured));
  await db.setProjectDecomposeOutput('proj-1', { prose: 'PROSE', decomposition: DECOMP, links: LINKS });
  assert.deepEqual(captured.payload, {
    master_decomposed_source: 'PROSE',
    master_decomposition: DECOMP,
    master_decomposition_links: LINKS,
  });
});

test('setProjectDecomposeOutput: an EMPTY links array is written (authored "no links")', async () => {
  const captured = {};
  db.__setMockClient(makeFake(captured));
  await db.setProjectDecomposeOutput('proj-1', { prose: 'PROSE', decomposition: DECOMP, links: [] });
  assert.deepEqual(captured.payload.master_decomposition_links, []);
});

test('setProjectDecomposeOutput: OMITTED links leaves the column out of the update entirely', async () => {
  const captured = {};
  db.__setMockClient(makeFake(captured));
  await db.setProjectDecomposeOutput('proj-1', { prose: 'PROSE', decomposition: DECOMP });
  assert.equal('master_decomposition_links' in captured.payload, false);
  // The other two artifacts are unaffected — the write stays byte-identical to pre-#258.
  assert.equal(captured.payload.master_decomposed_source, 'PROSE');
  assert.deepEqual(captured.payload.master_decomposition, DECOMP);
});

test('setProjectDecomposeOutput: a non-array links value is ignored, not written as garbage', async () => {
  const captured = {};
  db.__setMockClient(makeFake(captured));
  await db.setProjectDecomposeOutput('proj-1', { prose: 'PROSE', decomposition: DECOMP, links: 'nope' });
  assert.equal('master_decomposition_links' in captured.payload, false);
});

// getProjectDecompositionLinks mirrors getProjectDecomposition's read contract:
// absence → null, genuine error → THROW. Approve fails SOFT on the throw (links are
// optional), but the distinction must survive at the db layer so a future consumer can
// tell "no build layer authored" from "the read blipped".
test('getProjectDecompositionLinks: absence → null, query ERROR → throws', async () => {
  const chainOk = {
    from() { return chainOk; },
    select() { return chainOk; },
    eq() { return chainOk; },
    async maybeSingle() { return { data: { master_decomposition_links: null }, error: null }; },
  };
  db.__setMockClient(chainOk);
  assert.equal(await db.getProjectDecompositionLinks('proj-1'), null);

  const chainErr = {
    from() { return chainErr; },
    select() { return chainErr; },
    eq() { return chainErr; },
    async maybeSingle() { return { data: null, error: { message: 'read replica lag' } }; },
  };
  db.__setMockClient(chainErr);
  await assert.rejects(() => db.getProjectDecompositionLinks('proj-1'), /read failed/);
});

// setDecomposeChunk stages links per chunk. A chunk's links may point at units minted in
// a DIFFERENT chunk, so they are only merged + validated at reconcile — but they must
// survive staging, and a caller that supplies none must stage [] rather than undefined
// (the reconcile merge reads `chunk.links || []`, and an undefined that silently became
// a dropped chunk would lose the build layer for that slice with no error anywhere).
test('setDecomposeChunk: links are staged per chunk, defaulting to []', async () => {
  const captured = {};
  const chain = {
    from() { return chain; },
    select() { return chain; },
    eq() { return chain; },
    update(payload) { captured.payload = payload; return chain; },
    async maybeSingle() { return { data: { id: 'proj-1', master_decompose_progress: null }, error: null }; },
  };
  db.__setMockClient(chain);
  await db.setDecomposeChunk('proj-1', {
    chunkIndex: 0, units: DECOMP, prose: 'P', plan: [{ label: 'c1' }, { label: 'c2' }], links: LINKS,
  });
  assert.deepEqual(captured.payload.master_decompose_progress.chunks['0'].links, LINKS);

  await db.setDecomposeChunk('proj-1', {
    chunkIndex: 1, units: DECOMP, prose: 'P', plan: [{ label: 'c1' }, { label: 'c2' }],
  });
  assert.deepEqual(captured.payload.master_decompose_progress.chunks['1'].links, []);
});
