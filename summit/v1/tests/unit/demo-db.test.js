// db.insertDemoSessionStub — pins the GUEST (ownerless) demo session row shape.
//
// Load-bearing invariant: the row's user_id is NULL (no owner → /api/chat's
// ownership re-check + first-turn paywall gate both skip → a public guest can
// run the session) and taste_variant is 'demo' (routes A1/A2/A3 to the demo
// prompts). If a future edit stamps an owner here, the public-guest flow breaks.
//
// Run: node --test tests/unit/demo-db.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// Minimal fake Supabase client capturing the upsert. The shared crud harness
// (sessions-crud-db.test.js) models select/insert/update/delete but not
// .upsert(), which is what the stub uses — so a tiny purpose-built client here.
function makeUpsertClient() {
  const calls = [];
  return {
    calls,
    client: {
      from(table) {
        return {
          upsert(row, opts) { calls.push({ table, row, opts }); return Promise.resolve({ error: null }); },
        };
      },
    },
  };
}

test('insertDemoSessionStub: ownerless demo row (user_id null, taste_variant demo, idempotent)', async (t) => {
  const { client, calls } = makeUpsertClient();
  db.__setMockClient(client);
  t.after(() => db.__setMockClient(null));

  await db.insertDemoSessionStub({ sessionId: 'demo-abc12345' });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, 'sessions');
  assert.equal(calls[0].row.session_id, 'demo-abc12345');
  // Counter-example: fails if a future edit stamps an owner (would expose the
  // session to the /api/chat ownership gate and break the public-guest flow).
  assert.equal(calls[0].row.user_id, null);
  assert.equal(calls[0].row.taste_variant, 'demo');
  assert.equal(calls[0].row.is_bypass_session, false);
  // Idempotent upsert — a retry of /api/demo/start with the same id is a no-op.
  assert.equal(calls[0].opts.onConflict, 'session_id');
  assert.equal(calls[0].opts.ignoreDuplicates, true);
});

test('insertDemoSessionStub: missing sessionId → throws, no client call', async (t) => {
  const { client, calls } = makeUpsertClient();
  db.__setMockClient(client);
  t.after(() => db.__setMockClient(null));

  await assert.rejects(() => db.insertDemoSessionStub({}), /sessionId is required/);
  assert.equal(calls.length, 0);
});
