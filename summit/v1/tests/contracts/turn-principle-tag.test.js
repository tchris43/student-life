// BORDER: the transcript write and the per-turn principle tag (#378, ruling #178).
//
// What consumers rely on (blast-radius, 2026-11-09):
//   - engine.runTurn awaits `written` and reads { assistantMessageId } to tag the row.
//   - every other caller fires and forgets: the write must never reject.
//   - the Jev slicer reads principle_id off the PROBER row only.
//   - a database without migration 115 must not page Sentry once per learner turn.
//
// Run: node --test tests/contracts/turn-principle-tag.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const db = require('../../db.js');

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://fake';
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'fake';

function fakeClient({ insertError = null, updateError = null } = {}) {
  const calls = { updates: [], inserts: [] };
  return {
    calls,
    from(table) {
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        insert(rows) {
          if (table === 'sessions') return Promise.resolve({ error: null });
          calls.inserts.push(rows);
          // Rows come back in the order inserted, but nothing promises that — the
          // border must match ids by ROLE.
          return { select: async () => (insertError ? { data: null, error: insertError }
            : { data: [{ id: 22, role: 'assistant' }, { id: 21, role: 'user' }], error: null }) };
        },
        update(args) {
          return { eq: async (col, val) => { calls.updates.push({ table, args, col, val }); return { error: updateError }; } };
        },
      };
    },
  };
}

function quiet() {
  const logs = [];
  const err = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  return { logs, restore: () => { console.error = err; } };
}

const exchange = { sessionId: 's1', userContent: 'u', assistantContent: 'a', systemPromptChars: 1, agent: 'gapfinder', consent: false };

// Counter-example: take rows[0]/rows[1] by position instead of by role.
test('the write resolves the new row ids, matched by role', async () => {
  db.__setMockClient(fakeClient());
  assert.deepStrictEqual(await db.writeChatExchange(exchange), { userMessageId: 21, assistantMessageId: 22 });
});

// Counter-example: let the insert error propagate out of writeChatExchange.
test('an insert error logs [PERSIST-FAILURE] and never rejects', async () => {
  db.__setMockClient(fakeClient({ insertError: { message: 'boom' } }));
  const q = quiet();
  try {
    assert.strictEqual(await db.writeChatExchange(exchange), undefined);
    assert.ok(q.logs.some((l) => l.includes('[PERSIST-FAILURE]')));
  } finally { q.restore(); }
});

test('the tag updates exactly the given row with principle_id', async () => {
  const c = fakeClient();
  db.__setMockClient(c);
  db.__resetPrincipleColumnCheck();
  assert.strictEqual(await db.tagTurnPrinciple(22, 'u1'), true);
  assert.deepStrictEqual(c.calls.updates, [{ table: 'messages', args: { principle_id: 'u1' }, col: 'id', val: 22 }]);
});

// Counter-example: drop the principleColumnMissing latch — every turn logs [db].
test('missing column (migration 115 not applied) → logs once, then stops trying', async () => {
  const c = fakeClient({ updateError: { code: '42703', message: 'column messages.principle_id does not exist' } });
  db.__setMockClient(c);
  db.__resetPrincipleColumnCheck();
  const q = quiet();
  try {
    for (let i = 0; i < 5; i += 1) assert.strictEqual(await db.tagTurnPrinciple(100 + i, 'u1'), false);
    assert.strictEqual(c.calls.updates.length, 1, 'only the first turn hits the database');
    assert.strictEqual(q.logs.filter((l) => l.includes('[db] tagTurnPrinciple')).length, 1);
  } finally { q.restore(); db.__resetPrincipleColumnCheck(); }
});

test('any other update error logs and returns false, never throws, and keeps tagging on', async () => {
  const c = fakeClient({ updateError: { code: '57014', message: 'timeout' } });
  db.__setMockClient(c);
  db.__resetPrincipleColumnCheck();
  const q = quiet();
  try {
    assert.strictEqual(await db.tagTurnPrinciple(1, 'u1'), false);
    assert.strictEqual(await db.tagTurnPrinciple(2, 'u1'), false);
    assert.strictEqual(c.calls.updates.length, 2);
  } finally { q.restore(); }
});
