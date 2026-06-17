// In-process integration test for the Why Summit routes (batch 3):
//   POST /api/why-summit/start   → entitlement claim / resume / gating
//   GET  /api/why-summit/status  → entry-UI state
//
// Strategy mirrors probe-v2-routes.test.js: real app via app.listen(0),
// SUMMIT_TEST_AUTH + X-Test-User-Id for auth, db.* mocked by reassignment.
//
// Run: node --test tests/unit/why-summit-routes.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  getWhySummitEntitlement: db.getWhySummitEntitlement,
  hasCompletedProbe: db.hasCompletedProbe,
  claimFreeSession: db.claimFreeSession,
  insertSessionStub: db.insertSessionStub,
  recordExperimentEvent: db.recordExperimentEvent,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

const AUTH = { 'X-Test-User-Id': 'u1' };

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });
});
test.after(() => { restoreDb(); return new Promise((r) => server.close(r)); });

function post(path, { headers = {}, body = {} } = {}) {
  return fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
}
function get(path, { headers = {} } = {}) {
  return fetch(`${baseUrl}${path}`, { headers });
}

// ── POST /api/why-summit/start ────────────────────────────────────────

test('start: no auth → 401', async (t) => {
  t.after(restoreDb);
  const res = await post('/api/why-summit/start'); // no X-Test-User-Id
  assert.equal(res.status, 401);
});

test('start: in_progress → 200 resumed=true with the same session (and self-heals the stub)', async (t) => {
  t.after(restoreDb);
  const stubs = [];
  db.getWhySummitEntitlement = async () => ({ status: 'in_progress', sessionId: 'ws-existing', consumedAt: null });
  db.insertSessionStub = async (args) => { stubs.push(args); };
  const res = await post('/api/why-summit/start', { headers: AUTH });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(body, { sessionId: 'ws-existing', resumed: true });
  // Self-heal: stub upserted with the variant stamped.
  assert.equal(stubs[0].sessionId, 'ws-existing');
  assert.equal(stubs[0].tasteVariant, 'why_summit');
});

test('start: available + no probe → 409 probe_required (hard prereq F1)', async (t) => {
  t.after(restoreDb);
  db.getWhySummitEntitlement = async () => ({ status: 'available', sessionId: null });
  db.hasCompletedProbe = async () => false;
  // Counter-example: fails if the endpoint mints a session without a completed probe.
  let claimed = false;
  db.claimFreeSession = async () => { claimed = true; return true; };
  const res = await post('/api/why-summit/start', { headers: AUTH });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'probe_required');
  assert.equal(claimed, false);
});

test('start: consumed → 409 free_taste_consumed (route to standard, A2/F2)', async (t) => {
  t.after(restoreDb);
  db.getWhySummitEntitlement = async () => ({ status: 'consumed', sessionId: null, consumedAt: 'x' });
  db.hasCompletedProbe = async () => true;
  const res = await post('/api/why-summit/start', { headers: AUTH });
  const body = await res.json();
  assert.equal(res.status, 409);
  assert.equal(body.error, 'free_taste_consumed');
  assert.equal(body.standard, true);
});

test('start: available + probe + claim wins → 200 resumed=false, stub stamped why_summit, event fired', async (t) => {
  t.after(restoreDb);
  const stubs = [];
  const events = [];
  db.getWhySummitEntitlement = async () => ({ status: 'available', sessionId: null });
  db.hasCompletedProbe = async () => true;
  db.claimFreeSession = async (userId, sessionId) => { assert.match(sessionId, /^ws-/); return true; };
  db.insertSessionStub = async (args) => { stubs.push(args); };
  db.recordExperimentEvent = async (e) => { events.push(e); };
  const res = await post('/api/why-summit/start', { headers: AUTH });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.resumed, false);
  assert.match(body.sessionId, /^ws-/);
  // Stub stamped with the variant; funnel event recorded.
  assert.equal(stubs[0].tasteVariant, 'why_summit');
  assert.equal(stubs[0].userId, 'u1');
  assert.equal(events[0].eventType, 'why_summit_started');
  assert.equal(events[0].sessionId, body.sessionId);
});

test('start: claim lost a race → resolves to the winner session (resumed=true)', async (t) => {
  t.after(restoreDb);
  let reads = 0;
  db.getWhySummitEntitlement = async () => {
    reads += 1;
    // First read: available (we try to claim). Second read (post-failed-claim):
    // the winner's in_progress session.
    return reads === 1
      ? { status: 'available', sessionId: null }
      : { status: 'in_progress', sessionId: 'ws-winner' };
  };
  db.hasCompletedProbe = async () => true;
  db.claimFreeSession = async () => false; // lost the race
  db.insertSessionStub = async () => {};
  const res = await post('/api/why-summit/start', { headers: AUTH });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(body, { sessionId: 'ws-winner', resumed: true });
});

test('start: entitlement read error → 500 (fail closed, no free taste on unknown state)', async (t) => {
  t.after(restoreDb);
  db.getWhySummitEntitlement = async () => null; // cannot determine
  const res = await post('/api/why-summit/start', { headers: AUTH });
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'why_summit_start_failed');
});

// ── GET /api/why-summit/status ────────────────────────────────────────

test('status: in_progress → status + sessionId + hasProbe', async (t) => {
  t.after(restoreDb);
  db.getWhySummitEntitlement = async () => ({ status: 'in_progress', sessionId: 'ws-1', consumedAt: null });
  db.hasCompletedProbe = async () => true;
  const res = await get('/api/why-summit/status', { headers: AUTH });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(body, { status: 'in_progress', hasProbe: true, sessionId: 'ws-1' });
});

test('status: available + no probe → status available, hasProbe false, no sessionId', async (t) => {
  t.after(restoreDb);
  db.getWhySummitEntitlement = async () => ({ status: 'available', sessionId: null });
  db.hasCompletedProbe = async () => false;
  const res = await get('/api/why-summit/status', { headers: AUTH });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(body, { status: 'available', hasProbe: false });
});

test('status: no auth → 401', async (t) => {
  t.after(restoreDb);
  const res = await get('/api/why-summit/status');
  assert.equal(res.status, 401);
});
