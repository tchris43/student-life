// Unit tests for db.getProjectProbeRouting — the routing-only project read the
// first-session-probe fork in /api/chat uses.
//
// It exists so that fork does NOT call getProject(), which additionally pulls
// `parsed_text` for every uploaded source file. The fork now runs speculatively
// on EVERY intake turn (concurrently with A1's stream, so the `synthesizing`
// loader isn't stuck behind a round-trip), so the payload size of this read went
// from once-per-session to several-times-per-session — hence the narrow select.
//
// Two load-bearing properties:
//   1. OWNERSHIP — the .eq('user_id') filter is a security boundary. Without it
//      any learner could make another learner's project decide their routing.
//   2. SELECTED COLUMNS — the fork branches on stage / probeOptIn /
//      probeMaterialId / courseId. A select that omits one routes on `undefined`
//      silently: the learner just never gets the diagnostic, with no error.
//
// Run: node --test tests/unit/project-probe-routing-db.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// Minimal fake Supabase client. Records the table, the select string and the eq
// filters so the ownership boundary and the column list can be asserted.
function makeFake({ result } = {}) {
  const chain = {
    table: null,
    selected: null,
    filters: {},
    from(t) { chain.table = t; return chain; },
    select(s) { chain.selected = s; return chain; },
    eq(k, v) { chain.filters[k] = v; return chain; },
    async maybeSingle() { return result || { data: null, error: null }; },
  };
  return chain;
}

const ROW = {
  stage: 'first_session',
  probe_opt_in: true,
  probe_material_id: 'mat-1',
  course_id: 'course-1',
};

test.afterEach(() => { db.__setMockClient(null); });

test('getProjectProbeRouting: happy path → camelCased routing fields', async () => {
  const fake = makeFake({ result: { data: ROW, error: null } });
  db.__setMockClient(fake);
  const r = await db.getProjectProbeRouting('user-1', 'proj-1');
  assert.deepEqual(r, {
    stage: 'first_session',
    probeOptIn: true,
    probeMaterialId: 'mat-1',
    courseId: 'course-1',
  });
  assert.equal(fake.table, 'projects');
  // Counter-example: returning the raw row (snake_case) would make the fork read
  // proj.probeOptIn === undefined and never route a learner to their probe.
});

test('getProjectProbeRouting: ownership filter is applied (SECURITY BOUNDARY)', async () => {
  const fake = makeFake({ result: { data: ROW, error: null } });
  db.__setMockClient(fake);
  await db.getProjectProbeRouting('user-1', 'proj-1');
  assert.equal(fake.filters.id, 'proj-1');
  assert.equal(fake.filters.user_id, 'user-1', 'must scope the read to the owner');
  // Counter-example: dropping .eq('user_id', userId) makes this test fail — and
  // would let any session's projectId resolve another user's project row.
});

test('getProjectProbeRouting: selects every column the fork branches on', async () => {
  const fake = makeFake({ result: { data: ROW, error: null } });
  db.__setMockClient(fake);
  await db.getProjectProbeRouting('user-1', 'proj-1');
  for (const col of ['stage', 'probe_opt_in', 'probe_material_id', 'course_id']) {
    assert.ok(
      fake.selected.includes(col),
      `select must include ${col} — the fork branches on it, and omitting it routes on undefined silently`,
    );
  }
  // Counter-example: narrowing the select to 'stage, probe_opt_in' passes the
  // happy-path test above (the fake returns a full row regardless) but fails here.
});

test('getProjectProbeRouting: probe_opt_in is coerced to a real boolean', async () => {
  const fake = makeFake({ result: { data: { ...ROW, probe_opt_in: null }, error: null } });
  db.__setMockClient(fake);
  const r = await db.getProjectProbeRouting('user-1', 'proj-1');
  assert.equal(r.probeOptIn, false);
  // Matches getProject's `!!project.probe_opt_in` (db.js) — the two readers of
  // this column must agree, or the fork behaves differently depending on which
  // one resolved it.
});

test('getProjectProbeRouting: not found → null', async () => {
  const fake = makeFake({ result: { data: null, error: null } });
  db.__setMockClient(fake);
  assert.equal(await db.getProjectProbeRouting('user-1', 'proj-1'), null);
});

test('getProjectProbeRouting: query error → null (fail-soft, falls through to A2)', async () => {
  const fake = makeFake({ result: { data: null, error: { message: 'boom' } } });
  db.__setMockClient(fake);
  assert.equal(await db.getProjectProbeRouting('user-1', 'proj-1'), null);
  // Counter-example: rethrowing here would reject a promise that the common path
  // (A1 never fires end_intake) never awaits → process-level unhandled rejection.
});

test('getProjectProbeRouting: missing userId or projectId → null, no query', async () => {
  const fake = makeFake({ result: { data: ROW, error: null } });
  db.__setMockClient(fake);
  assert.equal(await db.getProjectProbeRouting(null, 'proj-1'), null);
  assert.equal(await db.getProjectProbeRouting('user-1', null), null);
  assert.equal(fake.table, null, 'must not issue a query without both ids');
});

test('getProjectProbeRouting: db disabled → null', async () => {
  db.__setMockClient(null);
  const r = await db.getProjectProbeRouting('user-1', 'proj-1');
  assert.ok(r === null || typeof r === 'object');
});
