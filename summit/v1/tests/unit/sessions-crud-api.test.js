// API-surface tests for user-facing session rename/delete (2026-05-28).
//
// The security boundary: a user must only rename/delete THEIR OWN sessions.
// These tests pin the endpoint layer — auth gate, input validation, the
// 404-not-403 no-leak response, the 500 path, and (load-bearing) that the
// handler passes req.user_id into the db helper so the WHERE clause can be
// owner-scoped. The db-query owner filter itself is pinned in
// sessions-crud-db.test.js.
//
// Strategy mirrors projects-api.test.js: spawn the real Express app in-process,
// SUMMIT_TEST_AUTH=1 + X-Test-User-Id to skip JWT, mock db.* by reassigning
// exports (db is a CommonJS singleton).
//
// TDD: written before the endpoints existed (red), then implemented (green).
// Origin: Taylor 2026-05-28.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  deleteMySession: db.deleteMySession,
  renameMySession: db.renameMySession,
};
function restoreDb() {
  Object.assign(db, ORIGINAL);
}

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

function req(method, id, { headers = {}, body } = {}) {
  return fetch(`${baseUrl}/api/my-sessions/${id}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

// =================================================================
// DELETE /api/my-sessions/:id
// =================================================================

// SD1: no JWT → 401, db not hit.
// CE: removing the !req.user_id check → unauthed users delete sessions.
test('SD1: DELETE no JWT → 401 sign_in_required, db not hit', async (t) => {
  let calls = 0;
  db.isEnabled = () => true;
  db.deleteMySession = async () => { calls += 1; return { deleted: true }; };
  t.after(restoreDb);

  const res = await req('DELETE', 's1');
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'sign_in_required');
  assert.equal(calls, 0, 'must not touch db when unauthenticated');
});

// SD2: db disabled → 503.
test('SD2: DELETE db disabled → 503 db_unavailable', async (t) => {
  db.isEnabled = () => false;
  db.deleteMySession = async () => { throw new Error('should not be called'); };
  t.after(restoreDb);

  const res = await req('DELETE', 's1', { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'db_unavailable');
});

// SD3: deleted:false (foreign/missing) → 404, NOT 403 (no existence leak).
// CE: returning 403 / "not yours" leaks existence of foreign sessions.
test('SD3: DELETE foreign/missing → 404 (NOT 403), no leak', async (t) => {
  db.isEnabled = () => true;
  db.deleteMySession = async () => ({ deleted: false });
  t.after(restoreDb);

  const res = await req('DELETE', 's1', { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 404, 'foreign/missing session must be 404');
  assert.notEqual(res.status, 403, 'must NOT be 403 — that leaks existence');
  assert.equal((await res.json()).error, 'session_not_found');
});

// SD4: owned → 200, AND the handler passes user_id into the db helper.
// CE (HIGH-IMPACT): not passing user_id → the WHERE can't be owner-scoped →
// any authenticated user could delete any session by id.
test('SD4: DELETE owned → 200, db called with {userId, sessionId}', async (t) => {
  let got = null;
  db.isEnabled = () => true;
  db.deleteMySession = async (args) => { got = args; return { deleted: true }; };
  t.after(restoreDb);

  const res = await req('DELETE', 's1', { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 200);
  assert.deepEqual(got, { userId: 'u1', sessionId: 's1' });
});

// SD5: db throws → 500 delete_failed.
test('SD5: DELETE db throws → 500 delete_failed', async (t) => {
  db.isEnabled = () => true;
  db.deleteMySession = async () => { throw new Error('pg down'); };
  const origErr = console.error;
  console.error = () => {};
  t.after(() => { restoreDb(); console.error = origErr; });

  const res = await req('DELETE', 's1', { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'delete_failed');
});

// =================================================================
// PATCH /api/my-sessions/:id  (rename)
// =================================================================

// SR1: no JWT → 401, db not hit.
test('SR1: PATCH no JWT → 401 sign_in_required, db not hit', async (t) => {
  let calls = 0;
  db.isEnabled = () => true;
  db.renameMySession = async () => { calls += 1; return { updated: true }; };
  t.after(restoreDb);

  const res = await req('PATCH', 's1', { body: { title: 'X' } });
  assert.equal(res.status, 401);
  assert.equal(calls, 0);
});

// SR2: empty/whitespace title → 400, db not hit.
// CE: accepting empty titles → blank chat names in the list.
test('SR2: PATCH empty title → 400 invalid_title, db not hit', async (t) => {
  let calls = 0;
  db.isEnabled = () => true;
  db.renameMySession = async () => { calls += 1; return { updated: true }; };
  t.after(restoreDb);

  const res = await req('PATCH', 's1', { headers: { 'X-Test-User-Id': 'u1' }, body: { title: '   ' } });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_title');
  assert.equal(calls, 0);
});

// SR3: over-cap title → 400.
test('SR3: PATCH title > 200 chars → 400 invalid_title', async (t) => {
  db.isEnabled = () => true;
  db.renameMySession = async () => ({ updated: true });
  t.after(restoreDb);

  const res = await req('PATCH', 's1', { headers: { 'X-Test-User-Id': 'u1' }, body: { title: 'a'.repeat(201) } });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_title');
});

// SR4: updated:false (foreign/missing) → 404 (NOT 403).
test('SR4: PATCH foreign/missing → 404 session_not_found', async (t) => {
  db.isEnabled = () => true;
  db.renameMySession = async () => ({ updated: false });
  t.after(restoreDb);

  const res = await req('PATCH', 's1', { headers: { 'X-Test-User-Id': 'u1' }, body: { title: 'New name' } });
  assert.equal(res.status, 404);
  assert.notEqual(res.status, 403);
  assert.equal((await res.json()).error, 'session_not_found');
});

// SR5: owned → 200, db called with trimmed title + user_id.
// CE (HIGH-IMPACT): not passing user_id → cross-user rename.
test('SR5: PATCH owned → 200, db called with {userId, sessionId, trimmed title}', async (t) => {
  let got = null;
  db.isEnabled = () => true;
  db.renameMySession = async (args) => { got = args; return { updated: true }; };
  t.after(restoreDb);

  const res = await req('PATCH', 's1', { headers: { 'X-Test-User-Id': 'u1' }, body: { title: '  My Chat  ' } });
  assert.equal(res.status, 200);
  assert.deepEqual(got, { userId: 'u1', sessionId: 's1', title: 'My Chat' });
});

// SR6: db disabled → 503.
test('SR6: PATCH db disabled → 503 db_unavailable', async (t) => {
  db.isEnabled = () => false;
  t.after(restoreDb);

  const res = await req('PATCH', 's1', { headers: { 'X-Test-User-Id': 'u1' }, body: { title: 'X' } });
  assert.equal(res.status, 503);
});

// SR7: db throws → 500 rename_failed.
test('SR7: PATCH db throws → 500 rename_failed', async (t) => {
  db.isEnabled = () => true;
  db.renameMySession = async () => { throw new Error('pg down'); };
  const origErr = console.error;
  console.error = () => {};
  t.after(() => { restoreDb(); console.error = origErr; });

  const res = await req('PATCH', 's1', { headers: { 'X-Test-User-Id': 'u1' }, body: { title: 'X' } });
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'rename_failed');
});
