// Characterization tests for the todo #134 fix (2026-07-17): drill transcripts
// now persist because the drill mints its own sessions row.
//   - db.mintFluencyDrillSession — sets user_id (the NOT-NULL FK that was
//     silently failing) + phase='fluency_drill'; guarded + idempotent.
//   - db.listMySessions — filters phase='fluency_drill' out so drill sessions
//     never surface in the learner's history.
// Own tiny mock client injected via db.__setMockClient. Each test documents its
// counter-example (CE).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');

test.afterEach(() => db.__setMockClient(null));

// --- mintFluencyDrillSession -------------------------------------------------

// Mock: .from().upsert(row, opts) → { error }. Captures the row + conflict opts.
function upsertClient(error = null) {
  const captured = {};
  const client = {
    from() {
      return {
        upsert(row, opts) { captured.row = row; captured.opts = opts; return Promise.resolve({ error }); },
      };
    },
  };
  return { client, captured };
}

// CE: omit user_id from the upserted row → the exact todo #134 bug (sessions
// .user_id is NOT NULL, so the INSERT throws and the transcript is dropped).
test('mintFluencyDrillSession: upserts a row with user_id + phase=fluency_drill', async () => {
  const { client, captured } = upsertClient();
  db.__setMockClient(client);
  await db.mintFluencyDrillSession({ sessionId: 's1', userId: 'u1' });
  assert.equal(captured.row.session_id, 's1');
  assert.equal(captured.row.user_id, 'u1', 'user_id must be set — this is the fix');
  assert.equal(captured.row.phase, 'fluency_drill', 'phase marks it a drill so history can hide it');
  // CE: drop ignoreDuplicates → a retry with the same id clobbers/errors instead of no-op.
  assert.deepEqual(captured.opts, { onConflict: 'session_id', ignoreDuplicates: true });
});

// CE: skip the guard → a missing userId reaches the DB and fails opaquely later.
test('mintFluencyDrillSession: missing sessionId or userId → throws before any query', async () => {
  const { client } = upsertClient();
  db.__setMockClient(client);
  await assert.rejects(() => db.mintFluencyDrillSession({ sessionId: 's1', userId: null }), /required/);
  await assert.rejects(() => db.mintFluencyDrillSession({ sessionId: null, userId: 'u1' }), /required/);
});

test('mintFluencyDrillSession: upsert error → throws', async () => {
  const { client } = upsertClient({ message: 'boom' });
  db.__setMockClient(client);
  await assert.rejects(() => db.mintFluencyDrillSession({ sessionId: 's1', userId: 'u1' }), /boom/);
});

// --- listMySessions phase filter ---------------------------------------------

// Mock: a thenable query builder (every method returns the builder; awaiting it
// resolves to { data, error }). from('sessions') yields sessionRows, everything
// else yields []. Captures every .neq(col,val) so we can assert the drill filter.
function listClient(sessionRows) {
  const captured = { neq: [] };
  function builder(result) {
    const b = {
      select() { return b; },
      eq() { return b; },
      is() { return b; },
      neq(col, val) { captured.neq.push({ col, val }); return b; },
      in() { return b; },
      order() { return b; },
      then(resolve) { resolve({ data: result, error: null }); },
    };
    return b;
  }
  const client = { from(table) { return builder(table === 'sessions' ? sessionRows : []); } };
  return { client, captured };
}

// CE: remove the .neq('phase','fluency_drill') from listMySessions → drill
// sessions leak into the learner's recent/standalone session list as if they
// were real learning sessions.
test('listMySessions: excludes fluency_drill sessions (DB-side filter)', async () => {
  const { client, captured } = listClient([
    { session_id: 's-real', phase: 'closed', project_id: null, message_count: 4, created_at: '2026-01-01', last_activity: '2026-01-02', title: null },
  ]);
  db.__setMockClient(client);
  await db.listMySessions('u1');
  assert.ok(
    captured.neq.some((f) => f.col === 'phase' && f.val === 'fluency_drill'),
    'the query must .neq phase fluency_drill so drills never appear in history',
  );
});
