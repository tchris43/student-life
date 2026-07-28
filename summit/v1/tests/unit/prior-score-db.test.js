// Characterization tests for db.getMostRecentScore — the stored prior score A4
// anchors against (#195 item 3). Pins the LOAD-BEARING, SILENT-EXPENSIVE bits:
//   - a legitimate score of 0 is returned, NOT dropped as "no prior"
//   - the CURRENT session is excluded so "prior" means an earlier session
//   - a non-numeric / missing / absent score degrades to null (A4 then falls
//     back to "estimated — thin evidence" instead of a fabricated anchor)
//
// Own tiny table-routed mock client (mirrors fluency-scopes-db), injected via
// db.__setMockClient. getMostRecentScore issues TWO reads — sessions (terminal
// .limit) then scores (terminal .maybeSingle) — so each table gets its own
// builder. Each test documents its counter-example.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');

// sessions: from→select→eq→order→limit (limit resolves).
// scores:   from→select→in→order→limit→maybeSingle (maybeSingle resolves).
function makeClient({ sessions = [], sessionsError = null, scoreRow = null, scoreError = null } = {}) {
  const captured = { sessionIds: null };
  const client = {
    from(table) {
      if (table === 'sessions') {
        const b = {
          select() { return b; },
          eq() { return b; },
          order() { return b; },
          limit() { return Promise.resolve({ data: sessions, error: sessionsError }); },
        };
        return b;
      }
      if (table === 'scores') {
        const b = {
          select() { return b; },
          in(col, vals) { captured.sessionIds = vals; return b; },
          order() { return b; },
          limit() { return b; },
          maybeSingle() { return Promise.resolve({ data: scoreRow, error: scoreError }); },
        };
        return b;
      }
      throw new Error('unexpected table ' + table);
    },
  };
  return { client, captured };
}

test.afterEach(() => db.__setMockClient(null));

// Happy path: most recent scored session in the project → its numeric score.
// CE: reading scoreRow.score (the jsonb) instead of scoreRow.score.score returns an object, not 72.
test('returns the numeric prior score from the most recent scored session', async () => {
  const { client } = makeClient({
    sessions: [{ session_id: 's2' }, { session_id: 's1' }],
    scoreRow: { score: { score: 72, starting_point: 60, reasoning: 'x', gaps: 'y' } },
  });
  db.__setMockClient(client);
  assert.equal(await db.getMostRecentScore({ projectId: 'p1', excludeSessionId: 's-current' }), 72);
});

// A legitimate score of 0 must be returned, NOT collapsed to null.
// CE: a `!scoreRow.score.score` / falsy guard would drop 0 → A4 fabricates an anchor.
test('score of 0 is a real prior, returned not dropped', async () => {
  const { client } = makeClient({
    sessions: [{ session_id: 's1' }],
    scoreRow: { score: { score: 0, starting_point: 0, reasoning: 'no understanding', gaps: '' } },
  });
  db.__setMockClient(client);
  assert.equal(await db.getMostRecentScore({ projectId: 'p1', excludeSessionId: 's-current' }), 0);
});

// The current session is excluded from the candidate set → "prior" = an earlier session.
// CE: dropping the excludeSessionId filter lets a re-score of the current session count as its own prior.
test('excludes the current session from the candidate sessions', async () => {
  const { client, captured } = makeClient({
    sessions: [{ session_id: 's-current' }, { session_id: 's1' }],
    scoreRow: { score: { score: 55 } },
  });
  db.__setMockClient(client);
  const n = await db.getMostRecentScore({ projectId: 'p1', excludeSessionId: 's-current' });
  assert.equal(n, 55);
  assert.deepEqual(captured.sessionIds, ['s1'], 'current session id must be filtered out before the scores read');
});

// All candidate sessions are the current one → no prior → null (before the scores read).
// CE: not short-circuiting on an empty candidate set → an .in([]) query / wrong anchor.
test('only the current session exists → null (no prior)', async () => {
  const { client, captured } = makeClient({
    sessions: [{ session_id: 's-current' }],
    scoreRow: { score: { score: 99 } }, // present but must never be reached
  });
  db.__setMockClient(client);
  assert.equal(await db.getMostRecentScore({ projectId: 'p1', excludeSessionId: 's-current' }), null);
  assert.equal(captured.sessionIds, null, 'scores read must be skipped when no candidate sessions remain');
});

// No scored session in the project → null.
// CE: returning something other than null → A4 anchors to a phantom.
test('no sessions in the project → null', async () => {
  const { client } = makeClient({ sessions: [] });
  db.__setMockClient(client);
  assert.equal(await db.getMostRecentScore({ projectId: 'p1' }), null);
});

// A non-numeric stored score (e.g. legacy string) → null, not a bogus anchor.
// CE: passing the raw value through → A4 receives "72" (string) or NaN as the prior.
test('non-numeric stored score → null', async () => {
  const { client } = makeClient({
    sessions: [{ session_id: 's1' }],
    scoreRow: { score: { score: '72' } }, // string, not number
  });
  db.__setMockClient(client);
  assert.equal(await db.getMostRecentScore({ projectId: 'p1', excludeSessionId: 's-c' }), null);
});

// maybeSingle returns null (no score row for the candidate sessions) → null.
// CE: dereferencing scoreRow.score on a null row → throw, which would break scoring.
test('candidate sessions but no score row → null (no throw)', async () => {
  const { client } = makeClient({
    sessions: [{ session_id: 's1' }],
    scoreRow: null,
  });
  db.__setMockClient(client);
  assert.equal(await db.getMostRecentScore({ projectId: 'p1', excludeSessionId: 's-c' }), null);
});

// Missing projectId → null, guarded before any query.
// CE: querying with an undefined project_id → wrong/leaky read.
test('missing projectId → null (guarded before query)', async () => {
  db.__setMockClient(makeClient({ sessions: [{ session_id: 's1' }] }).client);
  assert.equal(await db.getMostRecentScore({ projectId: null }), null);
});

// A DB error on the sessions read → null (fail-soft; scoring never blocks).
// CE: propagating the error → scoreSession throws and no score is produced.
test('sessions read error → null (fail-soft)', async () => {
  const origErr = console.error;
  console.error = () => {};
  try {
    const { client } = makeClient({ sessionsError: { message: 'pg down' } });
    db.__setMockClient(client);
    assert.equal(await db.getMostRecentScore({ projectId: 'p1' }), null);
  } finally {
    console.error = origErr;
  }
});
