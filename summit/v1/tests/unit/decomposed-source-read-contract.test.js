// Contract test for db.getProjectDecomposedSource's READ return contract (#187
// re-decompose cost-loop fix). The invariant every caller relies on:
//
//   - genuine ABSENCE (no row / null column) → returns null
//   - no DB configured / no projectId        → returns null (static, not transient)
//   - a genuine query ERROR                   → THROWS (must be distinguishable)
//
// The whole point of the fix is that error ≠ absence. Three consumers depend on this:
//   1. the decompose gate (curriculum-designer.js) must NOT re-decompose on a read
//      error — collapsing error→null was the forced-32k Opus cost loop;
//   2. approve (server.js) must return a retryable 503 on a read error, not a
//      misleading 'curriculum_invalid' 409;
//   3. PUT /curriculum (server.js) — same.
//
// COUNTER-EXAMPLE: revert the helper to `return null` on error and the
// "throws on query error" test fails — which is exactly the regression that would
// re-open the loop (a read blip once again looks like genuine absence).
//
// Run: node --test tests/unit/decomposed-source-read-contract.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// Minimal fake Supabase client: the terminal .maybeSingle() resolves to a
// configurable {data, error}.
function makeFake(result) {
  const chain = {
    from() { return chain; },
    select() { return chain; },
    eq() { return chain; },
    async maybeSingle() { return result || { data: null, error: null }; },
  };
  return chain;
}

test.afterEach(() => { db.__setMockClient(null); });

test('getProjectDecomposedSource: prose present → returns the string', async () => {
  db.__setMockClient(makeFake({ data: { master_decomposed_source: 'FACTS + TERMS' }, error: null }));
  assert.equal(await db.getProjectDecomposedSource('proj-1'), 'FACTS + TERMS');
});

test('getProjectDecomposedSource: genuine absence (no row) → returns null (NOT a throw)', async () => {
  db.__setMockClient(makeFake({ data: null, error: null }));
  assert.equal(await db.getProjectDecomposedSource('proj-1'), null);
});

test('getProjectDecomposedSource: row present but column null → returns null', async () => {
  db.__setMockClient(makeFake({ data: { master_decomposed_source: null }, error: null }));
  assert.equal(await db.getProjectDecomposedSource('proj-1'), null);
});

test('getProjectDecomposedSource: query ERROR → THROWS (must be distinguishable from absence)', async () => {
  db.__setMockClient(makeFake({ data: null, error: { message: 'read replica lag' } }));
  await assert.rejects(
    () => db.getProjectDecomposedSource('proj-1'),
    /read failed: read replica lag/,
    'a genuine read error must throw, not collapse to null (that was the re-decompose loop)',
  );
});

test('getProjectDecomposedSource: no DB configured → null (static, not a transient error)', async () => {
  db.__setMockClient(null);
  assert.equal(await db.getProjectDecomposedSource('proj-1'), null);
});

test('getProjectDecomposedSource: no projectId → null (never throws)', async () => {
  db.__setMockClient(makeFake({ data: null, error: null }));
  assert.equal(await db.getProjectDecomposedSource(null), null);
});

// ===================================================================
// getProjectDecomposition (#195 item 5) — SAME contract as the prose read.
// ===================================================================

test('getProjectDecomposition: present → returns the decomposition object', async () => {
  const decomp = [{ unit_id: 'p1', label: 'A', depends_on: [] }];
  db.__setMockClient(makeFake({ data: { master_decomposition: decomp }, error: null }));
  assert.deepEqual(await db.getProjectDecomposition('proj-1'), decomp);
});

test('getProjectDecomposition: genuine absence (no row / null column) → returns null', async () => {
  db.__setMockClient(makeFake({ data: null, error: null }));
  assert.equal(await db.getProjectDecomposition('proj-1'), null);
  db.__setMockClient(makeFake({ data: { master_decomposition: null }, error: null }));
  assert.equal(await db.getProjectDecomposition('proj-1'), null);
});

test('getProjectDecomposition: query ERROR → THROWS (error must be distinguishable from absence)', async () => {
  db.__setMockClient(makeFake({ data: null, error: { message: 'read replica lag' } }));
  await assert.rejects(
    () => db.getProjectDecomposition('proj-1'),
    /read failed: read replica lag/,
    'a genuine read error must throw so approve can 503 (retryable) vs 409 (absent)',
  );
});

test('getProjectDecomposition: no DB / no projectId → null (never throws)', async () => {
  db.__setMockClient(null);
  assert.equal(await db.getProjectDecomposition('proj-1'), null);
  db.__setMockClient(makeFake({ data: null, error: null }));
  assert.equal(await db.getProjectDecomposition(null), null);
});

// ===================================================================
// setProjectDecomposeOutput (#195 item 5) — atomic prose+decomposition write.
// ===================================================================

// Records the update payload so we can assert BOTH columns are written in ONE update.
function makeWriteFake(result) {
  const rec = { payload: null };
  const chain = {
    rec,
    from() { return chain; },
    update(p) { rec.payload = p; return chain; },
    eq() { return chain; },
    select() { return chain; },
    async maybeSingle() { return result || { data: { id: 'proj-1' }, error: null }; },
  };
  return chain;
}

test('setProjectDecomposeOutput: writes prose AND decomposition in ONE update', async () => {
  const fake = makeWriteFake({ data: { id: 'proj-1' }, error: null });
  db.__setMockClient(fake);
  const decomp = [{ unit_id: 'p1', label: 'A', depends_on: [] }];
  const r = await db.setProjectDecomposeOutput('proj-1', { prose: 'TEACH', decomposition: decomp });
  assert.deepEqual(r, { updated: true });
  assert.deepEqual(fake.rec.payload, { master_decomposed_source: 'TEACH', master_decomposition: decomp }, 'both columns in one atomic update');
});

test('setProjectDecomposeOutput: empty prose or empty decomposition → throws (never a partial store)', async () => {
  db.__setMockClient(makeWriteFake());
  await assert.rejects(() => db.setProjectDecomposeOutput('proj-1', { prose: '', decomposition: [{ unit_id: 'p1' }] }), /required/);
  await assert.rejects(() => db.setProjectDecomposeOutput('proj-1', { prose: 'TEACH', decomposition: [] }), /required/);
  await assert.rejects(() => db.setProjectDecomposeOutput('proj-1', { prose: 'TEACH', decomposition: null }), /required/);
});

test('setProjectDecomposeOutput: 0 rows matched (bad projectId) → throws (never a silent no-op)', async () => {
  db.__setMockClient(makeWriteFake({ data: null, error: null }));
  await assert.rejects(
    () => db.setProjectDecomposeOutput('proj-x', { prose: 'TEACH', decomposition: [{ unit_id: 'p1' }] }),
    /not found \(0 rows updated\)/,
  );
});
