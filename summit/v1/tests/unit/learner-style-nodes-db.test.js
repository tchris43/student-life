// Tests for the durable learner-style-node table (migration 051, bug #91 / #163):
//   db.listActiveStyleNodes  — read the user's active style nodes
//   db.applyStyleNodeOps      — apply A4's add/update/delete ops
//
// Pins the load-bearing boundaries:
//   - user_id ownership filter on BOTH read and every write (no cross-user leak)
//   - soft-delete: read filters is_active=true; a delete op flips the flag,
//     never hard-removes
//   - add/update UPSERT on (user_id,node_key); style_text capped + trimmed
//   - per-op fail-soft: one bad op doesn't sink the batch
//
// Mock client mirrors the thenable-builder shape used across the db tests,
// injected via db.__setMockClient.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');

// Records every builder call. Awaiting the builder resolves to {data,error}.
function makeClient({ rows = [], error = null } = {}) {
  const calls = { eq: [], update: null, upsert: null, order: null };
  const builder = {
    select() { return builder; },
    eq(col, val) { calls.eq.push({ col, val }); return builder; },
    order(col, opts) { calls.order = { col, opts }; return builder; },
    update(patch) { calls.update = patch; return builder; },
    upsert(row, opts) { calls.upsert = { row, opts }; return builder; },
    then(resolve) { resolve({ data: rows, error }); },
  };
  const client = { from(table) { calls.table = table; return builder; } };
  return { client, calls };
}

test.afterEach(() => db.__setMockClient(null));

// ----- listActiveStyleNodes -----

test('reads user-scoped, active-only, oldest-first', async () => {
  const rows = [
    { node_key: 'example_format', style_text: 'examples from research data', created_at: '2026-07-01' },
    { node_key: 'pace', style_text: 'likes numbers', created_at: '2026-07-05' },
  ];
  const { client, calls } = makeClient({ rows });
  db.__setMockClient(client);

  const nodes = await db.listActiveStyleNodes({ userId: 'u1' });

  assert.equal(calls.table, 'learner_style_nodes');
  assert.deepEqual(calls.eq[0], { col: 'user_id', val: 'u1' }, 'ownership filter — LOAD-BEARING');
  assert.deepEqual(calls.eq[1], { col: 'is_active', val: true }, 'soft-deleted nodes excluded');
  assert.equal(calls.order.col, 'created_at');
  assert.equal(calls.order.opts.ascending, true, 'oldest-first (append order)');
  assert.deepEqual(nodes, [
    { nodeKey: 'example_format', styleText: 'examples from research data' },
    { nodeKey: 'pace', styleText: 'likes numbers' },
  ]);
  // CE: fails if the read drops the user_id filter or stops excluding is_active=false.
});

test('drops empty / whitespace-only style_text', async () => {
  const { client } = makeClient({ rows: [
    { node_key: 'a', style_text: '  ', created_at: '2026-07-01' },
    { node_key: 'b', style_text: 'real', created_at: '2026-07-02' },
  ] });
  db.__setMockClient(client);
  const nodes = await db.listActiveStyleNodes({ userId: 'u1' });
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].nodeKey, 'b');
});

test('no userId → null, no query', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);
  assert.equal(await db.listActiveStyleNodes({ userId: null }), null);
  assert.equal(calls.eq.length, 0);
});

test('read error → null (fail-soft)', async () => {
  const { client } = makeClient({ rows: null, error: { message: 'boom' } });
  db.__setMockClient(client);
  const oe = console.error; console.error = () => {};
  try { assert.equal(await db.listActiveStyleNodes({ userId: 'u1' }), null); }
  finally { console.error = oe; }
});

// ----- applyStyleNodeOps -----

test('add → UPSERT on (user_id,node_key), active, trimmed + capped', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);

  await db.applyStyleNodeOps({
    userId: 'u1', sessionId: 's1', consent: true,
    ops: [{ op: 'add', node_key: 'fmt', style_text: '  ' + 'x'.repeat(600) + '  ' }],
  });

  assert.equal(calls.upsert.opts.onConflict, 'user_id,node_key');
  assert.equal(calls.upsert.row.user_id, 'u1', 'ownership on write — LOAD-BEARING');
  assert.equal(calls.upsert.row.node_key, 'fmt');
  assert.equal(calls.upsert.row.is_active, true, 'add re-activates a prior delete');
  assert.equal(calls.upsert.row.source_session_id, 's1');
  assert.equal(calls.upsert.row.consent, true);
  assert.equal(calls.upsert.row.style_text.length, 500, 'capped at 500');
  assert.equal(calls.upsert.row.style_text[0], 'x', 'leading whitespace trimmed');
  // CE: fails if node_key isn't the conflict target (would duplicate instead of refine).
});

test('delete → soft-delete (is_active=false), scoped to user + node', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);

  await db.applyStyleNodeOps({ userId: 'u1', sessionId: 's1', ops: [{ op: 'delete', node_key: 'fmt' }] });

  assert.equal(calls.update.is_active, false, 'soft-delete, not hard removal');
  assert.deepEqual(calls.eq[0], { col: 'user_id', val: 'u1' }, 'ownership on delete — LOAD-BEARING');
  assert.deepEqual(calls.eq[1], { col: 'node_key', val: 'fmt' });
  assert.equal(calls.upsert, null, 'delete must not insert');
  // CE: fails if delete drops the user_id filter (could deactivate another user's node).
});

test('add with blank style_text is skipped', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);
  await db.applyStyleNodeOps({ userId: 'u1', sessionId: 's1', ops: [{ op: 'add', node_key: 'fmt', style_text: '   ' }] });
  assert.equal(calls.upsert, null, 'no text → no write');
});

test('op with missing node_key is skipped, batch continues', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);
  await db.applyStyleNodeOps({
    userId: 'u1', sessionId: 's1',
    ops: [{ op: 'add', style_text: 'no key' }, { op: 'add', node_key: 'ok', style_text: 'good' }],
  });
  assert.equal(calls.upsert.row.node_key, 'ok', 'malformed op skipped, valid one still applied');
});

test('per-op error is swallowed (one bad op does not sink the score write)', async () => {
  const { client } = makeClient({ error: { message: 'op boom' } });
  db.__setMockClient(client);
  const oe = console.error; console.error = () => {};
  try {
    await assert.doesNotReject(
      db.applyStyleNodeOps({ userId: 'u1', sessionId: 's1', ops: [{ op: 'update', node_key: 'fmt', style_text: 'x' }] }),
    );
  } finally { console.error = oe; }
});

test('no ops / no userId → no-op, no query', async () => {
  const { client, calls } = makeClient();
  db.__setMockClient(client);
  await db.applyStyleNodeOps({ userId: 'u1', sessionId: 's1', ops: [] });
  await db.applyStyleNodeOps({ userId: null, sessionId: 's1', ops: [{ op: 'add', node_key: 'a', style_text: 'b' }] });
  assert.equal(calls.upsert, null);
  assert.equal(calls.update, null);
});
