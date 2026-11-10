// TRUSTED TEST — named by Taylor 2026-11-09. Ledger: docs/trusted.md.
//
//   GIVEN a student submits feedback,
//   THEN  the row is saved with their session id.
//
// The feedback boxes on the probe and report pages POST /api/feedback with the
// scan's sessionId. The row (db.addUserReport -> user_reports) must carry that
// session id and the student's user id; created_at is the table's own default
// (migration 107), so the timestamp is the database's, not the browser's.
// AUDIT: the user_reports.session_id column is migration 117. Until it is applied an
// insert with a session id fails and the report survives only as the alert email.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, fakeDb, restoreDb } = require('./helpers/server.js');

const STUDENT = 'student-feedback';
const SESSION = 'probe-session-feedback-01';

let srv;
test.before(async () => { srv = await start(); });
test.after(async () => { restoreDb(); await srv.close(); });

test('given a student submits feedback, then the row is saved with their session id', async () => {
  const rows = [];
  fakeDb({
    getUserEmail: async () => 'student@example.edu',
    getSessionMeta: async (id) => (id === SESSION ? { userId: STUDENT, phase: 'probe_v2_report' } : null),
    addUserReport: async (row) => { rows.push(row); return true; },
  });
  const res = await fetch(`${srv.baseUrl}/api/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': STUDENT },
    body: JSON.stringify({ kind: 'bug', message: 'The second gap is wrong, I answered that one.', page: 'probe-report', sessionId: SESSION }),
  });
  assert.equal(res.status, 200);
  assert.equal(rows.length, 1, 'one feedback row saved');
  assert.equal(rows[0].sessionId, SESSION, 'saved with their session id');
  assert.equal(rows[0].userId, STUDENT, 'saved with their user id');
});
