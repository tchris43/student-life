// In-process integration test for the Probe v2 routes wired into server.js:
//   POST /api/probe/v2/finish        → handleProbeV2Close → runScoringTrigger
//   GET  /api/probe/v2/:id/result    → handleProbeV2Result (firewall read)
//
// Characterizes the ASSEMBLY (the handler+core+db-deps were unit-TDD'd
// separately). Strategy mirrors paywall-gate.test.js: real app via app.listen(0),
// SUMMIT_TEST_AUTH + X-Test-User-Id for auth, TEST_MOCK_ANTHROPIC so the Scorer's
// callModelWithTool short-circuits to the canned emit_reports response, and the
// db.* functions mocked directly.
//
// Run: node --test tests/unit/probe-v2-routes.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  getSessionMeta: db.getSessionMeta,
  getSession: db.getSession,
  countProbeExchanges: db.countProbeExchanges,
  getProbePayload: db.getProbePayload,
  beginScoring: db.beginScoring,
  persistProbeReports: db.persistProbeReports,
  getProbeResult: db.getProbeResult,
  createProbeMaterial: db.createProbeMaterial,
  setProbePayload: db.setProbePayload,
  publishProbeMaterial: db.publishProbeMaterial,
  markProbeMaterialFailed: db.markProbeMaterialFailed,
  getProbeMaterialStatus: db.getProbeMaterialStatus,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

const SID = 'probe-v2-session-001';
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

// ── POST /api/probe/v2/finish ─────────────────────────────────────────
test('finish: owner of an active session → 200 scored, reports persisted to SEPARATE fields', async (t) => {
  t.after(restoreDb);
  const persisted = [];
  db.getSessionMeta = async () => ({ userId: 'u1', phase: 'probe_v2_active', materialId: 'm1' });
  db.countProbeExchanges = async () => 8;
  db.getProbePayload = async () => ({ payload: { seeds: [{ answer: 'A' }] }, status: 'published' });
  db.beginScoring = async () => true;
  db.getSession = async () => ({ meta: {}, messages: [{ role: 'user', content: 'surplus is...' }, { role: 'assistant', content: 'walk me through why' }] });
  db.persistProbeReports = async (sid, reports) => { persisted.push({ sid, reports }); };

  const res = await post('/api/probe/v2/finish', { headers: AUTH, body: { sessionId: SID } });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.scored, true);
  assert.equal(persisted.length, 1);
  // FIREWALL: two separate fields, carrying the mock Scorer's two reports.
  assert.ok(persisted[0].reports.student.includes('[mock]'));
  assert.ok(persisted[0].reports.prof.includes('[mock]'));
  assert.notDeepEqual(persisted[0].reports.student, persisted[0].reports.prof);
});

test('finish: cross-user session → 404 (no leak), scoring NOT triggered', async (t) => {
  t.after(restoreDb);
  let claimed = 0;
  db.getSessionMeta = async () => ({ userId: 'owner', phase: 'probe_v2_active', materialId: 'm1' });
  db.beginScoring = async () => { claimed += 1; return true; };
  const res = await post('/api/probe/v2/finish', { headers: { 'X-Test-User-Id': 'attacker' }, body: { sessionId: SID } });
  assert.equal(res.status, 404);
  assert.equal(claimed, 0);
});

test('finish: no auth → 401', async () => {
  const res = await post('/api/probe/v2/finish', { body: { sessionId: SID } });
  assert.equal(res.status, 401);
});

test('finish: wrong phase (already reported) → 409', async (t) => {
  t.after(restoreDb);
  db.getSessionMeta = async () => ({ userId: 'u1', phase: 'probe_v2_report', materialId: 'm1' });
  const res = await post('/api/probe/v2/finish', { headers: AUTH, body: { sessionId: SID } });
  assert.equal(res.status, 409);
});

// ── GET /api/probe/v2/:id/result ──────────────────────────────────────
test('result: owner, report ready → 200 + studentReport, NO prof field (firewall)', async (t) => {
  t.after(restoreDb);
  db.getProbeResult = async () => ({ userId: 'u1', phase: 'probe_v2_report', completion: 'complete', studentReport: 'you hit a wall at X' });
  const res = await get(`/api/probe/v2/${SID}/result`, { headers: AUTH });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.status, 'ready');
  assert.equal(j.studentReport, 'you hit a wall at X');
  assert.ok(!('profReport' in j) && !('prof' in j), 'FIREWALL: no prof field in the student response');
});

test('result: cross-user → 404 (no leak)', async (t) => {
  t.after(restoreDb);
  db.getProbeResult = async () => ({ userId: 'owner', phase: 'probe_v2_report', studentReport: 'x' });
  const res = await get(`/api/probe/v2/${SID}/result`, { headers: { 'X-Test-User-Id': 'attacker' } });
  assert.equal(res.status, 404);
});

// ── POST /api/probe/v2/configure (Decomposer stub, ASYNC) ─────────────
// Returns 202 immediately; create → (background) decompose → store → publish.
// The mock Decomposer (TEST_MOCK_ANTHROPIC decompose_material branch) supplies
// the payload, so the background job runs end-to-end. We await a deferred the
// last background step resolves, since the job is fire-and-forget.
test('configure: 202 decomposing immediately, then background decompose → store → publish', async (t) => {
  t.after(restoreDb);
  const order = [];
  let stored = null;
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  db.createProbeMaterial = async ({ ownerUserId }) => { order.push('create'); assert.equal(ownerUserId, 'u1'); return 'm-new'; };
  db.setProbePayload = async (mid, owner, payload) => { order.push('setPayload'); stored = { mid, owner, payload }; };
  db.publishProbeMaterial = async (mid, owner) => { order.push('publish'); assert.equal(mid, 'm-new'); assert.equal(owner, 'u1'); resolveDone(); };
  db.markProbeMaterialFailed = async () => { order.push('failed'); resolveDone(); };

  const res = await post('/api/probe/v2/configure', { headers: AUTH, body: { sourceMaterial: 'the law of demand...', title: 'Econ 110' } });
  assert.equal(res.status, 202);
  const j = await res.json();
  assert.equal(j.materialId, 'm-new');
  assert.equal(j.status, 'decomposing'); // ASYNC: not published yet

  await done; // wait for the background job to finish
  assert.deepEqual(order, ['create', 'setPayload', 'publish']);
  assert.equal(stored.mid, 'm-new');
  assert.ok(Array.isArray(stored.payload.seeds), 'the validated decompose_material payload is stored');
  assert.ok(Array.isArray(stored.payload.principle_hierarchy));
});

test('configure: no auth → 401', async () => {
  const res = await post('/api/probe/v2/configure', { body: { sourceMaterial: 'x' } });
  assert.equal(res.status, 401);
});

test('configure: empty source material → 400, nothing created', async (t) => {
  t.after(restoreDb);
  let created = 0;
  db.createProbeMaterial = async () => { created += 1; return 'm'; };
  const res = await post('/api/probe/v2/configure', { headers: AUTH, body: { sourceMaterial: '   ' } });
  assert.equal(res.status, 400);
  assert.equal(created, 0);
});

// ── GET /api/probe/v2/material/:id/status (async poll) ────────────────
test('material status: owner → 200 + status', async (t) => {
  t.after(restoreDb);
  db.getProbeMaterialStatus = async (mid, owner) => { assert.equal(mid, 'm1'); assert.equal(owner, 'u1'); return { status: 'published' }; };
  const res = await get('/api/probe/v2/material/m1/status', { headers: AUTH });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'published');
});

test('material status: non-owner / unknown → 404 (no leak)', async (t) => {
  t.after(restoreDb);
  db.getProbeMaterialStatus = async () => null;
  const res = await get('/api/probe/v2/material/m1/status', { headers: { 'X-Test-User-Id': 'attacker' } });
  assert.equal(res.status, 404);
});

test('material status: no auth → 401', async () => {
  const res = await get('/api/probe/v2/material/m1/status');
  assert.equal(res.status, 401);
});
