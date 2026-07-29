// Characterization tests for db.listFluencyScopesForUser — the cross-project
// planner's read (2026-07-17). Pins the grouping: all of a user's fluency_nodes
// (filtered by user_id — the ownership boundary) grouped by scope_id into
// [{ scopeId, scopeType, nodes[] }], with scopeType = project when
// project_id === scope_id, else session.
//
// Own tiny mock client (mirrors fluency-word-bank-db). Injected via
// db.__setMockClient. Each test documents its counter-example.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');

// Minimal mock: a .from().select().eq().order() chain that resolves to `rows`.
// Captures EVERY eq filter (the read chains more than one — user_id plus the
// migration-060 ignored=false filter) so a later added filter can't silently
// overwrite the user_id capture and hide a lost ownership boundary.
function makeClient(rows, error = null) {
  const captured = { eqs: [] };
  const client = {
    from() {
      const builder = {
        select() { return builder; },
        eq(col, val) { captured.eqs.push({ col, val }); return builder; },
        order() { return Promise.resolve({ data: rows, error }); },
      };
      return builder;
    },
  };
  return { client, captured };
}

test.afterEach(() => db.__setMockClient(null));

const ROWS = [
  // two nodes in project scope proj1 (project_id === scope_id)
  { id: 'n1', node_key: 'p1', parent_node_key: null, type: 'trunk', label: 'L1', canonical_text: 't1', canonical_reasoning: 'r1', is_canonical: true, is_thin: false, is_partial: false, created_at: '2026-01-01', updated_at: '2026-01-02', scope_id: 'proj1', project_id: 'proj1' },
  { id: 'n2', node_key: 'p1.l1', parent_node_key: 'p1', type: 'leaf', label: 'L2', canonical_text: 't2', canonical_reasoning: null, is_canonical: true, is_thin: false, is_partial: false, created_at: '2026-01-01', updated_at: '2026-01-02', scope_id: 'proj1', project_id: 'proj1' },
  // one node in a standalone session scope sess9 (project_id null, scope_id = session_id)
  { id: 'n3', node_key: 'p1', parent_node_key: null, type: 'trunk', label: 'L3', canonical_text: 't3', canonical_reasoning: 'r3', is_canonical: true, is_thin: false, is_partial: false, created_at: '2026-01-03', updated_at: '2026-01-03', scope_id: 'sess9', project_id: null },
];

test('groups by scope_id; typs project vs session; maps node shape; filters by user_id', async () => {
  const { client, captured } = makeClient(ROWS);
  db.__setMockClient(client);

  const scopes = await db.listFluencyScopesForUser('u1');

  const userFilter = captured.eqs.find((f) => f.col === 'user_id');
  assert.ok(userFilter, 'read must filter by user_id (the ownership boundary)');
  assert.equal(userFilter.val, 'u1');

  assert.equal(scopes.length, 2, 'two distinct scopes');
  const byId = Object.fromEntries(scopes.map((s) => [s.scopeId, s]));

  assert.equal(byId.proj1.scopeType, 'project', 'project_id === scope_id → project');
  assert.equal(byId.proj1.nodes.length, 2);
  assert.equal(byId.sess9.scopeType, 'session', 'project_id null → session');
  assert.equal(byId.sess9.nodes.length, 1);

  // node mapping (camelCase, same shape as listFluencyNodes)
  const n1 = byId.proj1.nodes.find((n) => n.id === 'n1');
  assert.equal(n1.nodeKey, 'p1');
  assert.equal(n1.parentNodeKey, null);
  assert.equal(n1.type, 'trunk');
  assert.equal(n1.canonicalText, 't1');
  assert.equal(n1.isCanonical, true);
  // CE: fails if grouping merges scopes, mistypes project/session, or drops the user_id filter.
});

test('no rows → []', async () => {
  const { client } = makeClient([]);
  db.__setMockClient(client);
  assert.deepEqual(await db.listFluencyScopesForUser('u1'), []);
});

test('no userId → null (guarded before any query)', async () => {
  const { client, captured } = makeClient(ROWS);
  db.__setMockClient(client);
  assert.equal(await db.listFluencyScopesForUser(null), null, 'missing userId → null');
  assert.equal(captured.eqs.length, 0, 'no query issued when userId is missing');
});

test('db error → null (fail-soft, planner coerces to empty plan)', async () => {
  const { client } = makeClient(null, { message: 'boom' });
  db.__setMockClient(client);
  const oe = console.error; console.error = () => {};
  try {
    assert.equal(await db.listFluencyScopesForUser('u1'), null);
  } finally { console.error = oe; }
});
