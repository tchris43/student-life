// Tests for db.listCrossProjectStyleMemories — the cross-project learner-style
// read that powers bug #91 (a learner's "how they learn" note is written
// per-project by A4; this surfaces it into a DIFFERENT project's intake +
// gameplan so the style isn't re-derived cold each time).
//
// Pins: user_id ownership filter (LOAD-BEARING — no cross-user leak),
// project-scoped only (globals excluded), optional current-project exclusion,
// empty-text rows dropped, most-recent-first ordering with a limit.
//
// Own tiny thenable mock client (the real query ends by awaiting the builder
// itself, since .neq() may be the last call). Injected via db.__setMockClient.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');

// Thenable builder: every method returns the builder and records its args;
// awaiting the builder resolves to { data, error }. Mirrors supabase-js where
// the query builder is itself a thenable.
function makeClient(rows, error = null) {
  const captured = { eq: null, not: null, neq: null, order: null, limit: null };
  const builder = {
    select() { return builder; },
    eq(col, val) { captured.eq = { col, val }; return builder; },
    not(col, op, val) { captured.not = { col, op, val }; return builder; },
    neq(col, val) { captured.neq = { col, val }; return builder; },
    order(col, opts) { captured.order = { col, opts }; return builder; },
    limit(n) { captured.limit = n; return builder; },
    then(resolve) { resolve({ data: rows, error }); },
  };
  const client = { from() { return builder; } };
  return { client, captured };
}

test.afterEach(() => db.__setMockClient(null));

const ROWS = [
  { id: 'm1', project_id: 'projA', session_id: 's1', memory_text: 'text-first learner', created_at: '2026-07-10' },
  { id: 'm2', project_id: 'projB', session_id: 's2', memory_text: 'verse by verse', created_at: '2026-07-08' },
];

test('reads user-scoped, project-scoped, most-recent-first with a limit', async () => {
  const { client, captured } = makeClient(ROWS);
  db.__setMockClient(client);

  const mems = await db.listCrossProjectStyleMemories({ userId: 'u1', limit: 2 });

  assert.equal(captured.eq.col, 'user_id', 'read must filter by user_id (ownership boundary)');
  assert.equal(captured.eq.val, 'u1');
  assert.deepEqual(captured.not, { col: 'project_id', op: 'is', val: null }, 'globals (project_id NULL) excluded');
  assert.equal(captured.order.col, 'created_at');
  assert.equal(captured.order.opts.ascending, false, 'most-recent-first');
  assert.equal(captured.limit, 2);
  assert.equal(captured.neq, null, 'no exclusion when excludeProjectId omitted');

  assert.equal(mems.length, 2);
  assert.equal(mems[0].memoryText, 'text-first learner');
  assert.equal(mems[0].projectId, 'projA');
  assert.equal(mems[0].sessionId, 's1');
  // CE: fails if the read drops the user_id filter, includes globals, or forgets to order desc.
});

test('excludeProjectId adds a neq filter (no dup with the current project\'s own memories)', async () => {
  const { client, captured } = makeClient(ROWS);
  db.__setMockClient(client);

  await db.listCrossProjectStyleMemories({ userId: 'u1', excludeProjectId: 'projCurrent', limit: 2 });

  assert.deepEqual(captured.neq, { col: 'project_id', val: 'projCurrent' });
  // CE: fails if the current project isn't excluded — its style would be injected twice.
});

test('drops rows with empty / whitespace-only memory_text', async () => {
  const rows = [
    { id: 'm1', project_id: 'projA', session_id: 's1', memory_text: '   ', created_at: '2026-07-10' },
    { id: 'm2', project_id: 'projB', session_id: 's2', memory_text: 'real note', created_at: '2026-07-08' },
  ];
  const { client } = makeClient(rows);
  db.__setMockClient(client);
  const mems = await db.listCrossProjectStyleMemories({ userId: 'u1' });
  assert.equal(mems.length, 1);
  assert.equal(mems[0].memoryText, 'real note');
});

test('no userId → null (guarded before any query)', async () => {
  const { client, captured } = makeClient(ROWS);
  db.__setMockClient(client);
  assert.equal(await db.listCrossProjectStyleMemories({ userId: null }), null);
  assert.equal(captured.eq, null, 'no query issued when userId is missing');
});

test('db error → null (fail-soft)', async () => {
  const { client } = makeClient(null, { message: 'boom' });
  db.__setMockClient(client);
  const oe = console.error; console.error = () => {};
  try {
    assert.equal(await db.listCrossProjectStyleMemories({ userId: 'u1' }), null);
  } finally { console.error = oe; }
});
