// Tests for db.markFluencyNodesSharpenDue — the #195 item 7 (channel b) routing
// write that sets fluency_nodes.sharpen_due=true for A4's term/polish gaps.
// Pins the load-bearing bits:
//   - matches by node_key (exact, .in) OR by term→label (.ilike, escaped)
//   - LIKE metacharacters in a term are escaped so it can't wildcard-over-match
//   - node_key takes precedence over term on the same item
//   - unmatched / empty / no-scope → {marked:0}, no throw (safe degrade)
//
// Own tiny chain-capturing mock client (mirrors prior-score-db), injected via
// db.__setMockClient.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');

// update→eq→(in|ilike)→select chain. select() resolves per branch. Captures the
// .in keys, the .ilike literals, and the update payloads.
function makeClient({ keyRows = [], labelRows = {}, error = null } = {}) {
  const captured = { inKeys: null, ilikeLiterals: [], updates: [] };
  const client = {
    from() {
      const b = {
        _mode: null,
        _literal: null,
        update(payload) { captured.updates.push(payload); return b; },
        eq() { return b; },
        in(_col, vals) { b._mode = 'in'; captured.inKeys = vals; return b; },
        ilike(_col, literal) { b._mode = 'ilike'; b._literal = literal; captured.ilikeLiterals.push(literal); return b; },
        select() {
          if (b._mode === 'in') return Promise.resolve({ data: keyRows, error });
          if (b._mode === 'ilike') return Promise.resolve({ data: labelRows[b._literal] || [], error });
          return Promise.resolve({ data: [], error });
        },
      };
      return b;
    },
  };
  return { client, captured };
}

test.afterEach(() => db.__setMockClient(null));

// Match by node_key (exact set). CE: matching by label when a key is present would
// miss the intended node.
test('marks by node_key via .in', async () => {
  const { client, captured } = makeClient({ keyRows: [{ id: 'n1' }] });
  db.__setMockClient(client);
  const r = await db.markFluencyNodesSharpenDue({ scopeId: 'p1', items: [{ node_key: 'k1', term: 'x', class: 'term' }] });
  assert.equal(r.marked, 1);
  assert.deepEqual(captured.inKeys, ['k1'], 'keyed items go through .in(node_key)');
  assert.equal(captured.updates[0].sharpen_due, true);
  assert.deepEqual(captured.ilikeLiterals, [], 'an item with a node_key must NOT also label-match');
});

// Match by term→label when no node_key.
test('marks by term via .ilike when no node_key', async () => {
  const { client, captured } = makeClient({ labelRows: { 'a fortiori': [{ id: 'n2' }] } });
  db.__setMockClient(client);
  const r = await db.markFluencyNodesSharpenDue({ scopeId: 'p1', items: [{ term: 'a fortiori', class: 'term' }] });
  assert.equal(r.marked, 1);
  assert.deepEqual(captured.ilikeLiterals, ['a fortiori']);
  assert.equal(captured.inKeys, null, 'no keyed items → no .in query');
});

// LIKE metacharacters in the term are escaped → literal match, no wildcard over-match.
// CE: passing the raw term lets "50%_x" wildcard-match unrelated labels.
test('escapes LIKE metacharacters in the term', async () => {
  const { client, captured } = makeClient({ labelRows: {} });
  db.__setMockClient(client);
  await db.markFluencyNodesSharpenDue({ scopeId: 'p1', items: [{ term: '50%_x', class: 'polish' }] });
  assert.deepEqual(captured.ilikeLiterals, ['50\\%\\_x'], '%, _ (and \\) escaped for a literal match');
});

// No match → marked:0, no throw (safe degrade — the gap just doesn't route).
test('unmatched term → marked 0, no throw', async () => {
  const { client } = makeClient({ labelRows: {} });
  db.__setMockClient(client);
  const r = await db.markFluencyNodesSharpenDue({ scopeId: 'p1', items: [{ term: 'nope', class: 'term' }] });
  assert.equal(r.marked, 0);
});

// Empty / missing inputs short-circuit before any query.
test('empty items → marked 0', async () => {
  db.__setMockClient(makeClient().client);
  assert.deepEqual(await db.markFluencyNodesSharpenDue({ scopeId: 'p1', items: [] }), { marked: 0 });
});
test('missing scopeId → marked 0', async () => {
  db.__setMockClient(makeClient().client);
  assert.deepEqual(await db.markFluencyNodesSharpenDue({ scopeId: null, items: [{ term: 'x', class: 'term' }] }), { marked: 0 });
});

// A DB error is logged, not thrown, and doesn't count as marked (fail-soft — the
// caller fires this after the score already persisted).
test('DB error → marked 0, no throw (fail-soft)', async () => {
  const origErr = console.error;
  console.error = () => {};
  try {
    const { client } = makeClient({ error: { message: 'pg down' } });
    db.__setMockClient(client);
    const r = await db.markFluencyNodesSharpenDue({ scopeId: 'p1', items: [{ node_key: 'k1', term: 'x', class: 'term' }] });
    assert.equal(r.marked, 0);
  } finally {
    console.error = origErr;
  }
});
