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
const probeV2 = require('../../lib/probe-v2.js');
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
  getProbeMaterialConfig: db.getProbeMaterialConfig,
  getProbeReportsForMaterial: db.getProbeReportsForMaterial,
  setStudentShareLevel: db.setStudentShareLevel,
  listProbeMaterials: db.listProbeMaterials,
  deleteProbeMaterial: db.deleteProbeMaterial,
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
function put(path, { headers = {}, body = {} } = {}) {
  return fetch(`${baseUrl}${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
}
function del(path, { headers = {} } = {}) {
  return fetch(`${baseUrl}${path}`, { method: 'DELETE', headers });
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

// ── THE DISPLAY-SCALE CONTRACT (Taylor ruled 2026-09-22) ──────────────────────
// ONE test on the payload, not one per consumer. Blast-radius found that NOTHING
// pinned the numbers in this response in either direction, which is exactly how
// the first cut shipped a shifted `lectureScore` next to raw `cards` scores —
// the dial read 78 and the rows underneath read 28, on the same screen.
//
// THE INVARIANT: given stored RAW scores, every number that crosses to the
// learner is on the 70-100 display scale, and `scoreStatus` is derived from the
// RAW value BEFORE the shift (so a bombed principle still colours as a gap).
//
// CE: revert any one of `lectureScore`, `principleGaps[].score` or `cards[].score`
// to the raw value at lib/probe-v2.js and the matching assertion goes red.
test('result: EVERY learner-facing number is on the 70-100 display scale', async (t) => {
  t.after(restoreDb);
  db.getProbeResult = async () => ({
    userId: 'u1', phase: 'probe_v2_report', completion: 'complete',
    studentReport: 'report',
    lectureScore: 0,                      // the worst possible raw score
    principleGaps: [{ principle_id: 'p1', score: 0 }, { principle_id: 'p2', score: 51 }],
    cards: [
      { principle_id: 'p1', kind: 'gap', score: 0 },
      { principle_id: 'p2', kind: 'held', score: 51 },
      { principle_id: 'p3', kind: 'unprobed', score: null },
    ],
  });
  const res = await get(`/api/probe/v2/${SID}/result`, { headers: AUTH });
  const j = await res.json();

  // The floor — the ruling itself. A raw 0 must never reach the learner as 0.
  assert.equal(j.lectureScore, 70, 'lectureScore was not shifted');
  assert.equal(j.principleGaps[0].score, 70, 'principleGaps score was not shifted');
  assert.equal(j.cards[0].score, 70, 'CARDS score was not shifted — this is the field that renders');
  assert.equal(j.cards[1].score, 77, 'raw 51 should display as 77');

  // Absence is not a low score: an unprobed principle stays a dash, never a 70.
  assert.equal(j.cards[2].score, null, 'an unprobed card must not become a 70');

  // Colour is decided from RAW, before the shift — otherwise every row goes green.
  assert.equal(j.cards[0].scoreStatus, 'gap', 'raw 0 must still colour as a gap');
  assert.equal(j.cards[1].scoreStatus, 'fragile', 'raw 51 must still colour as fragile');
  assert.equal(j.cards[2].scoreStatus, 'none');
  assert.equal(j.principleGaps[0].scoreStatus, 'gap');
});

test('result: the RAW score never leaves the database changed', async (t) => {
  // The other half of the contract: this is presentation only. The stored row and
  // every non-learner surface must keep reading raw, so the shift must happen in
  // the response and nowhere earlier.
  // CE: move toLearnerScore into db.getProbeResult and the stored value mutates.
  t.after(restoreDb);
  const stored = { userId: 'u1', phase: 'probe_v2_report', completion: 'complete',
    studentReport: 'r', lectureScore: 42, principleGaps: [{ principle_id: 'p1', score: 42 }],
    cards: [{ principle_id: 'p1', kind: 'gap', score: 42 }] };
  db.getProbeResult = async () => stored;
  await get(`/api/probe/v2/${SID}/result`, { headers: AUTH });
  assert.equal(stored.lectureScore, 42, 'the source object was mutated');
  assert.equal(stored.principleGaps[0].score, 42, 'principleGaps was mutated in place');
  assert.equal(stored.cards[0].score, 42, 'cards was mutated in place');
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
test('configure: 202 decomposing, then background decompose → store at ready (NO auto-publish), reportMode passed', async (t) => {
  t.after(restoreDb);
  const order = [];
  let stored = null;
  let createdWith = null;
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  db.createProbeMaterial = async (args) => { order.push('create'); createdWith = args; return 'm-new'; };
  db.setProbePayload = async (mid, owner, payload) => { order.push('setPayload'); stored = { mid, owner, payload }; resolveDone(); };
  db.publishProbeMaterial = async () => { order.push('publish'); resolveDone(); };
  db.markProbeMaterialFailed = async () => { order.push('failed'); resolveDone(); };

  const res = await post('/api/probe/v2/configure', { headers: AUTH, body: { sourceMaterial: 'the law of demand...', title: 'Econ 110', reportMode: 'named_gaps' } });
  assert.equal(res.status, 202);
  const j = await res.json();
  assert.equal(j.materialId, 'm-new');
  assert.equal(j.status, 'decomposing');

  await done;
  // create → setPayload, and crucially NO publish (prof publishes explicitly, A9).
  assert.deepEqual(order, ['create', 'setPayload']);
  assert.equal(createdWith.ownerUserId, 'u1');
  assert.equal(createdWith.reportMode, 'named_gaps');
  // The mock carve passes the probe-carve validator (2026-10-06), so this is the
  // LIVE carve's shape — a seed on every node — not the legacy fallback's top-level
  // `seeds` array that a rejected mock used to fall back to.
  assert.ok(Array.isArray(stored.payload.decomposition), 'the live carve was stored');
  assert.ok(stored.payload.decomposition.every((n) => n.seed && n.seed.problem), 'with a seed on every node');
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

// REPLACES 'invalid reportMode -> 400' (2026-08-27). There is no client-supplied
// report mode any more: the professor no longer sets a sharing level on his students'
// behalf, so /configure ignores the field and pins the material to the top of the
// ladder. A bogus value is therefore not an error, it is simply not read — and the
// 400 it used to raise would now be a lie about who decides.
// Fully pinned in tests/unit/probe-prof-picker-removed.test.js; this keeps the route
// suite honest about the status code it returns.
test('configure: a reportMode in the body is ignored, not rejected', async (t) => {
  t.after(restoreDb);
  let createdWith = null;
  db.createProbeMaterial = async (args) => { createdWith = args; return 'm'; };
  const res = await post('/api/probe/v2/configure', { headers: AUTH, body: { sourceMaterial: 'x', reportMode: 'bogus' } });
  assert.equal(res.status, 202);
  assert.equal(createdWith.reportMode, probeV2.PROF_MATERIAL_REPORT_MODE,
    'the pin wins over anything the caller sent');
});

// ── configure: prof-set probe MODE (Taylor 2026-07-29) ────────────────
// The student no longer picks the mode (probe.html's chooser was removed), so
// probe_config.mode set here is the ONLY selector for an assigned probe.

test('configure: probeConfig object (JSON body) → stored on the material', async (t) => {
  t.after(restoreDb);
  let createdWith = null;
  let resolveDone; const done = new Promise((r) => { resolveDone = r; });
  db.createProbeMaterial = async (args) => { createdWith = args; return 'm-mode'; };
  db.setProbePayload = async () => { resolveDone(); };
  db.markProbeMaterialFailed = async () => { resolveDone(); };
  const res = await post('/api/probe/v2/configure', { headers: AUTH, body: { sourceMaterial: 'x', probeConfig: { mode: 'pretest' } } });
  assert.equal(res.status, 202);
  await done;
  // Counter-example: dropping probeConfig on the floor here leaves every probe on
  // the base Prober while the UI claims a mode was chosen.
  assert.deepEqual(createdWith.probeConfig, { mode: 'pretest' });
});

test('configure: probeConfig as a JSON STRING (the multipart/file path) is parsed, not rejected', async (t) => {
  t.after(restoreDb);
  let createdWith = null;
  let resolveDone; const done = new Promise((r) => { resolveDone = r; });
  db.createProbeMaterial = async (args) => { createdWith = args; return 'm-mode2'; };
  db.setProbePayload = async () => { resolveDone(); };
  db.markProbeMaterialFailed = async () => { resolveDone(); };
  // multipart/form-data flattens every field to a string; this is what the
  // file-upload branch of the create-probe form actually sends.
  const res = await post('/api/probe/v2/configure', { headers: AUTH, body: { sourceMaterial: 'x', probeConfig: JSON.stringify({ mode: 'gapfinder' }) } });
  assert.equal(res.status, 202);
  await done;
  // Counter-example: the original `typeof probeConfig !== 'object'` check 400s
  // here, so a probe created by UPLOADING a file could never carry a mode.
  assert.deepEqual(createdWith.probeConfig, { mode: 'gapfinder' });
});

test('configure: invalid probe mode → 400, nothing created', async (t) => {
  t.after(restoreDb);
  let created = 0;
  db.createProbeMaterial = async () => { created += 1; return 'm'; };
  const res = await post('/api/probe/v2/configure', { headers: AUTH, body: { sourceMaterial: 'x', probeConfig: { mode: 'bogus' } } });
  assert.equal(res.status, 400);
  // Counter-example: accepting an unknown mode stores it, resolveProberPrompt
  // falls back to base Prober, and the prof believes they picked Pre-Test.
  assert.equal(created, 0);
});

test('configure: unparseable probeConfig string → 400, nothing created', async (t) => {
  t.after(restoreDb);
  let created = 0;
  db.createProbeMaterial = async () => { created += 1; return 'm'; };
  const res = await post('/api/probe/v2/configure', { headers: AUTH, body: { sourceMaterial: 'x', probeConfig: '{not json' } });
  assert.equal(res.status, 400);
  assert.equal(created, 0);
});

test('configure: no probeConfig → still 202, null config (existing mode-less probes keep working)', async (t) => {
  t.after(restoreDb);
  let createdWith = null;
  let resolveDone; const done = new Promise((r) => { resolveDone = r; });
  db.createProbeMaterial = async (args) => { createdWith = args; return 'm-none'; };
  db.setProbePayload = async () => { resolveDone(); };
  db.markProbeMaterialFailed = async () => { resolveDone(); };
  const res = await post('/api/probe/v2/configure', { headers: AUTH, body: { sourceMaterial: 'x' } });
  assert.equal(res.status, 202);
  await done;
  // Taylor ruled: leave existing mode-less probes on base Prober. Counter-example:
  // defaulting to a mode here would silently change how already-published probes behave.
  assert.equal(createdWith.probeConfig, null);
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

// ── PUT …/report-mode IS GONE — the contract is that it stays gone ────
// A professor must have NO write path to his students' sharing level (Taylor ruled
// 2026-08-28). The route was owner-authenticated and reachable from a network tab,
// and LOWERING it silently capped students who had chosen to share. This test is the
// only thing standing between "deleted" and "quietly restored by a future agent who
// sees an orphaned db helper and wires it back up".
// COUNTER-EXAMPLE: re-add the app.put handler in server.js -> this goes red (200/400
// instead of 404). Verified by running it, 2026-08-28.
test('report-mode: the route no longer exists — no professor write path to the level', async () => {
  const res = await put('/api/probe/v2/material/m1/report-mode', { headers: AUTH, body: { reportMode: 'completion' } });
  assert.equal(res.status, 404);
  assert.equal(typeof db.setProbeReportMode, 'undefined');   // the db helper is gone too
});

// ── GET …/payload (review) ────────────────────────────────────────────
test('payload review: owner → 200 + payload/status/reportMode', async (t) => {
  t.after(restoreDb);
  db.getProbeMaterialConfig = async () => ({ payload: { seeds: [1] }, status: 'ready', reportMode: 'completion' });
  const res = await get('/api/probe/v2/material/m1/payload', { headers: AUTH });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.deepEqual(j.payload, { seeds: [1] });
  assert.equal(j.status, 'ready');
  assert.equal(j.reportMode, 'completion');
});

// THE BUG THIS PINS (Taylor 2026-09-04, live): decomposition-view.html reads
// `principle_hierarchy` and `seeds`. A #344-shape carve has neither -- it has
// `decomposition` -- so "Review decomposition" rendered a page carrying ONLY the
// depth target. Nothing errored; the professor's whole carve was simply absent from
// the one screen built to show it to him.
//
// COUNTER-EXAMPLE: drop the isNewCarveShape translation in server.js and this goes
// red, because `principle_hierarchy` comes back undefined.
test('payload review: a NEW-SHAPE carve is translated into what the review page reads', async (t) => {
  t.after(restoreDb);
  db.getProbeMaterialConfig = async () => ({
    payload: {
      depth_target: 'trace it',
      decomposition: [{
        unit_id: 'u1', label: 'Hashing', depends_on: [], leaves: [],
        seed: { prompt: 'what does h(k) return?', answer: 'the slot' },
      }],
    },
    status: 'ready', reportMode: 'completion',
  });
  const res = await get('/api/probe/v2/material/m1/payload', { headers: AUTH });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.ok(Array.isArray(j.payload.principle_hierarchy), 'the review page reads principle_hierarchy');
  assert.equal(j.payload.principle_hierarchy[0].label, 'Hashing');
  assert.ok(Array.isArray(j.payload.seeds) && j.payload.seeds.length, 'and it reads seeds');
  assert.equal(j.payload.depth_target, 'trace it');
});

test('payload review: a LEGACY carve is passed through untouched', async (t) => {
  // Both shapes live on the same column indefinitely. Translating a legacy payload
  // would be a rewrite of every material carved before the cutover.
  t.after(restoreDb);
  db.getProbeMaterialConfig = async () => ({ payload: { seeds: [1], principle_hierarchy: [{ id: 'p1' }] }, status: 'ready', reportMode: 'completion' });
  const res = await get('/api/probe/v2/material/m1/payload', { headers: AUTH });
  const j = await res.json();
  assert.deepEqual(j.payload, { seeds: [1], principle_hierarchy: [{ id: 'p1' }] });
});

test('payload review: non-owner → 404 (answer key not leaked)', async (t) => {
  t.after(restoreDb);
  db.getProbeMaterialConfig = async () => null;
  const res = await get('/api/probe/v2/material/m1/payload', { headers: { 'X-Test-User-Id': 'attacker' } });
  assert.equal(res.status, 404);
});

// ── POST …/publish ────────────────────────────────────────────────────
test('publish: owner + ready → 200 published', async (t) => {
  t.after(restoreDb);
  let published = false;
  db.getProbeMaterialConfig = async () => ({ payload: {}, status: 'ready', reportMode: 'none' });
  db.publishProbeMaterial = async () => { published = true; };
  const res = await post('/api/probe/v2/material/m1/publish', { headers: AUTH });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'published');
  assert.ok(published);
});

test('publish: not ready (still decomposing) → 409, not published', async (t) => {
  t.after(restoreDb);
  let published = false;
  db.getProbeMaterialConfig = async () => ({ payload: null, status: 'decomposing', reportMode: 'none' });
  db.publishProbeMaterial = async () => { published = true; };
  const res = await post('/api/probe/v2/material/m1/publish', { headers: AUTH });
  assert.equal(res.status, 409);
  assert.equal(published, false);
});

test('publish: non-owner → 404', async (t) => {
  t.after(restoreDb);
  db.getProbeMaterialConfig = async () => null;
  const res = await post('/api/probe/v2/material/m1/publish', { headers: { 'X-Test-User-Id': 'attacker' } });
  assert.equal(res.status, 404);
});

// ── GET …/reports (the prof-read; shaping covered in probe-v2-prof-report.test.js) ──
test('reports: owner → 200, shaped by shapeProfReport (named_gaps)', async (t) => {
  t.after(restoreDb);
  db.getProbeReportsForMaterial = async (mid, owner) => {
    assert.equal(owner, 'u1');
    return {
      reportMode: 'named_gaps',
      principleLabels: { p1: 'Elasticity' },
      // studentShareLevel: the student opted all the way in (migration 064). Without
      // it they would be completion-only and j.students would be empty — see the
      // opt-in route test below.
      sessions: [{ sessionId: 's1', name: 'Alex', completion: 'complete', phase: 'probe_v2_report', disclosedMode: 'named_gaps', studentShareLevel: 'named_gaps', principleGaps: [{ principle_id: 'p1', score: 35 }], profReport: 'gap text' }],
    };
  };
  const res = await get('/api/probe/v2/material/m1/reports', { headers: AUTH });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.mode, 'named_gaps');
  assert.equal(j.roster.length, 1);
  assert.equal(j.students[0].name, 'Alex');
  // One completer: the class chart waits for 5 (ruling #81) and says so.
  assert.deepEqual(j.aggregate, []);
  assert.deepEqual(j.aggregateWithheld, { reason: 'cohort_too_small', need: 5, have: 1 });
});

// End-to-end through the real endpoint. Under auto-report the assertion INVERTS:
// there is no opt-in, so a session with nothing stored reaches the professor in FULL.
// The constant is unit-tested in probe-v2-prof-report.test.js; this pins that the
// endpoint actually runs the shaper rather than passing rows through.
test('reports: a session with no stored opt-in still reports in full', async (t) => {
  t.after(restoreDb);
  db.getProbeReportsForMaterial = async () => ({
    reportMode: 'named_gaps',
    principleLabels: { p1: 'Elasticity' },
    sessions: [{ sessionId: 's1', name: 'Alex', completion: 'complete', phase: 'probe_v2_report', disclosedMode: 'named_gaps', principleGaps: [{ principle_id: 'p1', score: 35 }], profReport: 'gap text' }],
  });
  const res = await get('/api/probe/v2/material/m1/reports', { headers: AUTH });
  const j = await res.json();
  assert.equal(j.roster.length, 1);
  assert.equal(j.students.length, 1, 'the per-student gaps cross automatically now');
  assert.equal(j.students[0].name, 'Alex');
  assert.equal(j.aggregateWithheld.have, 1, 'and it counts toward the five the class chart waits for');
});

// —— POST .../share-level IS DELETED (auto-report, 2026-09-01) ——
// Its six tests went with it: the owner write, the both-directions change-your-mind
// surface, the 401, the non-owner 404, the off-ladder 400, and the path-traversal
// guard. The route does not exist, so an unknown path 404s -- which is the honest
// answer, and the reason it was removed rather than left answering 410.
//
// A learner has no post-hoc control over what their professor sees. Privacy policy
// §7 says so in the learner's own words. If a route like this is ever proposed
// again, that is a consent-model change and needs a ruling before a test.
test('share-level: the retired route is gone, not answering', async () => {
  const res = await post(`/api/probe/v2/${SID}/share-level`, { headers: AUTH, body: { level: 'named_gaps' } });
  assert.equal(res.status, 404, 'a removed consent control must not still respond');
});

test('reports: non-owner → 404 (no leak)', async (t) => {
  t.after(restoreDb);
  db.getProbeReportsForMaterial = async () => null;
  const res = await get('/api/probe/v2/material/m1/reports', { headers: { 'X-Test-User-Id': 'attacker' } });
  assert.equal(res.status, 404);
});

test('reports: no auth → 401', async () => {
  const res = await get('/api/probe/v2/material/m1/reports');
  assert.equal(res.status, 401);
});

// ── GET /api/probe/v2/materials (prof hub list) ───────────────────────
test('materials: owner → 200 + their materials', async (t) => {
  t.after(restoreDb);
  db.listProbeMaterials = async (owner) => { assert.equal(owner, 'u1'); return [{ materialId: 'm1', title: 'Unit 1', status: 'published', reportMode: 'named_gaps' }]; };
  const res = await get('/api/probe/v2/materials', { headers: AUTH });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.materials.length, 1);
  assert.equal(j.materials[0].materialId, 'm1');
});

test('materials: no auth → 401', async () => {
  const res = await get('/api/probe/v2/materials');
  assert.equal(res.status, 401);
});

// ── DELETE /api/probe/v2/material/:id ─────────────────────────────────
test('delete material: owner → 200, owner-scoped delete called', async (t) => {
  t.after(restoreDb);
  let deleted = null;
  db.deleteProbeMaterial = async (mid, owner) => { deleted = { mid, owner }; };
  const res = await del('/api/probe/v2/material/m1', { headers: AUTH });
  assert.equal(res.status, 200);
  assert.deepEqual(deleted, { mid: 'm1', owner: 'u1' });
});

test('delete material: no auth → 401, nothing deleted', async (t) => {
  t.after(restoreDb);
  let calls = 0;
  db.deleteProbeMaterial = async () => { calls += 1; };
  const res = await del('/api/probe/v2/material/m1');
  assert.equal(res.status, 401);
  assert.equal(calls, 0);
});

// ── AGGREGATE MISCONCEPTIONS AT THE ENDPOINT (walk 2026-08-26, blocker 7) ──
//
// The SHAPING is unit-tested in probe-v2-prof-report.test.js, which drives the pure
// function directly with includeMisconceptions:true. These two pin the thing that
// test cannot see: what the ENDPOINT decides to pass.
//
// Taylor ruled twice on 2026-08-26 — first the rung (aggregate_gaps, label only,
// min 2 students), then "ship it on instead" rather than dark. So the flag is a
// KILL SWITCH with an inverted name: absent means ON.

// SIX sharing completers: two who missed p1 and four who did not. The cohort gate
// (MIN_MISCONCEPTION_CLASS_SIZE) needs the pool to be big enough to hide in, so a
// two-person fixture would test the gate rather than the endpoint's flag decision.
const twoHolders = () => ({
  reportMode: 'aggregate_gaps',
  principleLabels: { p1: 'Elasticity' },
  sessions: [1, 2, 3, 4, 5, 6].map((i) => ({
    sessionId: 's' + i, name: 'Anonymous', completion: 'complete', phase: 'probe_v2_report',
    disclosedMode: 'aggregate_gaps', studentShareLevel: 'aggregate_gaps',
    principleGaps: [{ principle_id: 'p1', score: 30 }], profReport: null,
    cards: i > 2 ? [] : [{
      kind: 'misconception', principle_id: 'p1', label: 'belief ' + i,
      // Verbatim learner prose, on the fields the shaper must not read. If the
      // endpoint ever hands raw cards to the response, this string surfaces.
      quote: 'MY OWN WORDS ' + i, explanation: 'You said "MY OWN WORDS ' + i + '"',
      belief: 'You said something', quote_turn: '900' + i,
    }],
  })),
});

// LIVE BY DEFAULT. Counter-example: change isFlagOff back to isFlagOn in the
// /reports handler → red.
test('reports: misconceptions are ON with no flag set, and carry no verbatim text', async (t) => {
  t.after(restoreDb);
  delete process.env.PROF_MISCONCEPTIONS_DISABLED;
  db.getProbeReportsForMaterial = async () => twoHolders();
  const res = await get('/api/probe/v2/material/m1/reports', { headers: AUTH });
  const j = await res.json();
  assert.equal(j.misconceptions.length, 1, 'two students missed p1 → it clears the floor');
  assert.deepEqual(j.misconceptions[0].beliefs, ['belief 1', 'belief 2']);
  const blob = JSON.stringify(j);
  assert.ok(!blob.includes('MY OWN WORDS'), 'a learner\'s own words must never leave the server here');
  assert.ok(!blob.includes('9001'), 'nor a pointer into their transcript');
});

// THE KILL SWITCH — the reason the flag survived at all. On a consent surface the
// failure that matters is "we cannot withdraw it in a hurry".
// Counter-example: drop the flag read and hardcode true → red.
test('reports: PROF_MISCONCEPTIONS_DISABLED withdraws the block entirely', async (t) => {
  t.after(() => { restoreDb(); delete process.env.PROF_MISCONCEPTIONS_DISABLED; });
  process.env.PROF_MISCONCEPTIONS_DISABLED = 'true';
  db.getProbeReportsForMaterial = async () => twoHolders();
  const res = await get('/api/probe/v2/material/m1/reports', { headers: AUTH });
  const j = await res.json();
  assert.equal('misconceptions' in j, false, 'gone, not empty');
  assert.equal('misconceptionFloor' in j, false);
  assert.ok(j.aggregate.length, 'and the rest of the report is untouched');
});
