// Tests for POST /api/feedback — the "report a bug or idea" box in the account menu.
//
// What these pin:
//   F1  an empty message is refused, and nothing is written
//   F2  a signed-out visitor CAN report (the endpoint is public on purpose)
//   F3  a signed-in reporter's email comes from AUTH, never from the request body
//   F4  the report still returns 200 when the DB write fails — the alert email may
//       have carried it, and an error screen teaches people not to send feedback
//   F5  an over-long message is truncated to the cap rather than rejected
//   F6  kind is normalised to 'bug' unless it is exactly 'idea' (the DB has a CHECK)
//
// NOT covered: the Resend call. It is fire-and-forget and unset in test (no
// RESEND_API_KEY), so it no-ops; what matters here is that it can never fail the
// request, which F4 covers from the DB side.
//
// Strategy mirrors seed-from-probe-api.test.js: real Express app in-process,
// SUMMIT_TEST_AUTH=1 + X-Test-User-Id to skip JWT, mock db.* by reassignment.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  addUserReport: db.addUserReport,
  getUserEmail: db.getUserEmail,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  restoreDb();
  return new Promise((resolve) => server.close(resolve));
});

async function report(body, headers = {}) {
  return fetch(`${baseUrl}/api/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

// Captures what addUserReport was handed, and reports success.
function capture(rows) {
  db.isEnabled = () => true;
  db.getUserEmail = async () => 'learner@example.edu';
  db.addUserReport = async (row) => { rows.push(row); return true; };
}

// F1. CE: dropping the empty check writes blank rows on every stray double-click,
// and migration 107's length CHECK turns that into a 500 instead of a 400.
test('F1: an empty message is refused and nothing is written', async (t) => {
  const rows = [];
  capture(rows);
  t.after(restoreDb);

  const res = await report({ message: '   ' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'message_required');
  assert.equal(rows.length, 0);
});

// F2. CE: adding a sign-in gate. The person most likely to hit a bug is the one who
// could not get signed in, and that is the report we would lose.
test('F2: a signed-out visitor can file a report', async (t) => {
  const rows = [];
  capture(rows);
  t.after(restoreDb);

  const res = await report({ message: 'the upload spins forever', page: '/probe.html' });
  assert.equal(res.status, 200);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].userId, null);
  assert.equal(rows[0].page, '/probe.html');
});

// F3. CE: trusting `body.email` on a PUBLIC endpoint — anyone could then file a
// report under anyone else's address, and the reply would go to the wrong person.
test('F3: the stored email comes from auth, not from the request body', async (t) => {
  const rows = [];
  capture(rows);
  t.after(restoreDb);

  const res = await report(
    { message: 'a thought', email: 'attacker@example.com' },
    { 'X-Test-User-Id': 'u1' },
  );
  assert.equal(res.status, 200);
  assert.equal(rows[0].email, 'learner@example.edu');
  assert.equal(rows[0].userId, 'u1');
});

// F4. CE: returning 500 on a failed write. The user retypes their report, gets the
// same error, and stops telling us anything — and the email path may have worked.
test('F4: a failed DB write still returns success to the reporter', async (t) => {
  db.isEnabled = () => true;
  db.getUserEmail = async () => null;
  db.addUserReport = async () => false;
  t.after(restoreDb);

  const res = await report({ message: 'something broke' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).success, true);
});

// F5. CE: passing the raw string through — migration 107 caps message at 4000 and
// the insert would fail the CHECK, losing a long report entirely.
test('F5: an over-long message is truncated, not rejected', async (t) => {
  const rows = [];
  capture(rows);
  t.after(restoreDb);

  const res = await report({ message: 'x'.repeat(5000) });
  assert.equal(res.status, 200);
  assert.equal(rows[0].message.length, 4000);
});

// F6. CE: passing kind through unchanged — a client sending anything other than
// 'bug' or 'idea' fails the CHECK constraint and the report is lost.
test('F6: kind is normalised to bug unless it is exactly idea', async (t) => {
  const rows = [];
  capture(rows);
  t.after(restoreDb);

  await report({ message: 'a', kind: 'idea' });
  await report({ message: 'b', kind: 'BUG' });
  await report({ message: 'c', kind: 'nonsense' });
  assert.deepEqual(rows.map((r) => r.kind), ['idea', 'bug', 'bug']);
});
