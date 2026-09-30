// Tests for POST /api/rating — the happy / mid / sad face on the probe's result
// screen (Taylor, 2026-09-30, CS111 pilot).
//
// What these pin:
//   R1  only 'happy' | 'mid' | 'sad' is accepted; anything else is a 400 and
//       nothing is written
//   R2  a face with no text is stored — the text box is optional
//   R3  the row lands in user_reports tagged page='probe-rating', so ratings can be
//       pulled apart from bug reports without a schema change
//   R4  the email comes from AUTH, never from the request body
//   R5  the optional text is truncated to the 4000-char cap, not rejected
//
// NOT covered: the rate limit. It is skipped under SUMMIT_TEST_AUTH, so no in-process
// test can see it. The reason it exists separately from /api/feedback's (5 per 10 min
// per IP) is a classroom: 60 students behind one IP would all be refused after five.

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

async function rate(body, headers = {}) {
  return fetch(`${baseUrl}/api/rating`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function capture(rows) {
  db.isEnabled = () => true;
  db.getUserEmail = async () => 'learner@example.edu';
  db.addUserReport = async (row) => { rows.push(row); return true; };
}

// R1. CE: storing whatever `rating` string arrives makes the counts unqueryable.
test('R1: an unknown rating is refused and nothing is written', async (t) => {
  const rows = [];
  capture(rows);
  t.after(restoreDb);
  for (const bad of [undefined, '', 'great', 'HAPPY', 5]) {
    const res = await rate({ rating: bad, text: 'x' });
    assert.equal(res.status, 400, `accepted rating=${JSON.stringify(bad)}`);
  }
  assert.equal(rows.length, 0);
});

// R2 + R3. CE: requiring text (as /api/feedback does) drops every face-only rating.
test('R2/R3: a face with no text is stored, tagged probe-rating', async (t) => {
  const rows = [];
  capture(rows);
  t.after(restoreDb);
  const res = await rate({ rating: 'sad' });
  assert.equal(res.status, 200);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].page, 'probe-rating');
  assert.match(rows[0].message, /sad/);
});

// R4. CE: reading an email from the body lets anyone file a rating as anyone.
test('R4: the email comes from auth, not the body', async (t) => {
  const rows = [];
  capture(rows);
  t.after(restoreDb);
  await rate({ rating: 'happy', text: 'nice', email: 'spoof@example.com' },
    { 'X-Test-User-Id': '00000000-0000-0000-0000-000000000001' });
  assert.equal(rows[0].email, 'learner@example.edu');
  assert.match(rows[0].message, /nice/);
});

// R5. CE: rejecting long text loses feedback; storing it whole breaks the DB CHECK.
test('R5: long text is truncated to the cap', async (t) => {
  const rows = [];
  capture(rows);
  t.after(restoreDb);
  const res = await rate({ rating: 'mid', text: 'a'.repeat(5000) });
  assert.equal(res.status, 200);
  assert.ok(rows[0].message.length <= 4000, `message is ${rows[0].message.length} chars`);
});

// R6 (2026-09-30, Taylor: "that same feedback input after they see the score
// report"). Two boxes now — one while scoring, one under the report — and a rating
// given AFTER seeing the score answers a different question. CE: storing both under
// one tag makes "did the score change how they felt" unanswerable.
test('R6: a rating from under the report is tagged apart from one given while scoring', async (t) => {
  const rows = [];
  capture(rows);
  t.after(restoreDb);
  await rate({ rating: 'happy', stage: 'report' });
  await rate({ rating: 'happy', stage: 'scoring' });
  await rate({ rating: 'happy' });
  await rate({ rating: 'happy', stage: 'nonsense' });
  assert.deepEqual(rows.map((r) => r.page),
    ['probe-rating-report', 'probe-rating', 'probe-rating', 'probe-rating']);
});
