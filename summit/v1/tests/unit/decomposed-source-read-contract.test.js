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
