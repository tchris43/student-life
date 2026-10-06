// @covers A8
//
// BUG (Taylor, 2026-10-06): an instructor SOMETIMES logs in to the student home.
//
// THE SECOND CAUSE, in plain words (the first — signup never saving the role — is
// pinned in tests/browser/instructor-lands-as-student.spec.js): when the database
// read of the role hiccups, db.getInstructorRole answered `false`, and GET
// /api/me/role passed that on as a confident "student". Sign-in treats an explicit
// boolean as the truth — it routes on it AND overwrites the browser's "instructor"
// hint with "student" — so one transient error sends a professor to the wrong home
// and erases the fallback that would have saved them.
//
// THE CONTRACT: a failed read is "unknown", never "student". The role endpoint
// answers 503 so sign-in falls back to the browser hint, as it already does for a
// network error. Callers that only need "is this an instructor?" (the first-run
// landing router, the menu) still read unknown as not-an-instructor.
//
// RED-BEFORE-GREEN: against the fail-soft read, test 1 gets `false` and test 2 gets
// 200 { instructor: false }.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
const db = require('../../db');
const { app } = require('../../server');

function profilesClient(result) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => result,
  };
  return { from: () => chain };
}

test.afterEach(() => db.__setMockClient(null));

test('a failed role read reports unknown (null), not "student"', async () => {
  // COUNTER-EXAMPLE: `if (error) return false;` — the original fail-soft.
  db.__setMockClient(profilesClient({ data: null, error: { message: 'connection reset' } }));
  assert.equal(await db.getInstructorRole('u-prof'), null);
});

test('a successful read still answers true / false', async () => {
  // The negative case: the fix must not turn real answers into unknowns.
  db.__setMockClient(profilesClient({ data: { is_instructor: true }, error: null }));
  assert.equal(await db.getInstructorRole('u-prof'), true);
  db.__setMockClient(profilesClient({ data: { is_instructor: false }, error: null }));
  assert.equal(await db.getInstructorRole('u-student'), false);
  // No profile row yet is a real "not an instructor", not an error.
  db.__setMockClient(profilesClient({ data: null, error: null }));
  assert.equal(await db.getInstructorRole('u-new'), false);
});

test('GET /api/me/role answers 503 on a failed read, so sign-in falls back to the hint', async (t) => {
  db.__setMockClient(profilesClient({ data: null, error: { message: 'connection reset' } }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const res = await fetch(`http://localhost:${server.address().port}/api/me/role`, { headers: { 'X-Test-User-Id': 'u-prof' } });
  const body = await res.json();
  // COUNTER-EXAMPLE: 200 { instructor: false } — sign-in routes to the student home
  // and stamps summit_role='student' over the browser's correct hint.
  assert.equal(res.status, 503, `expected 503, got ${res.status} ${JSON.stringify(body)}`);
  assert.notEqual(typeof body.instructor, 'boolean', 'a failed read must not carry a boolean role');
});
