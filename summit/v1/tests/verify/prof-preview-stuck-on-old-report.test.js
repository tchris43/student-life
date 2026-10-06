// @covers P9
//
// FOUND BY REVIEW (blast-radius on 3777cfb, 2026-10-05): "Preview as student"
// (professor.html) and "Take it as a student" (decomposition-view.html) both open
// /probe.html?materialId=... as the PROFESSOR. Once the student-facing fix made a
// finished probe with a report always come back, a professor who finished ONE
// preview could never preview again — both buttons were pinned to that old report,
// and to the disclosure it was locked under, even after they changed the report mode.
//
// THE CONTRACT (Taylor, ruling #87, 2026-10-05): the material's OWNER always gets a
// fresh preview. A finished owner preview never pins the link — the page-load lookup
// returns nothing and Begin mints a new preview, disclosing the material's CURRENT
// report mode. An owner preview still in progress may resume (kept, it is simplest
// and loses nothing). Students are unaffected.
//
// RED-BEFORE-GREEN (2026-10-05): against fc2f615 the professor's finished preview
// comes back from both the page-load lookup and Begin.

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');
const { makeProbeSessionsClient, seedSession } = require('./helpers/probe-sessions-fake.js');

const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const ORIGINAL = { getProbePayload: db.getProbePayload, getProbeStartAgreements: db.getProbeStartAgreements };
let fake;
function install({ reportMode = 'none' } = {}) {
  fake = makeProbeSessionsClient();
  fake.tables.probe_materials.push({ material_id: 'm1', owner_user_id: 'prof-1' });
  db.__setMockClient(fake);
  db.getProbePayload = async () => ({ payload: { seeds: [] }, status: 'published', reportMode });
  db.getProbeStartAgreements = async () => ({ terms: true, consent: true }); // ruling #94 gate: on file (pinned in probe-starts-without-consent.test.js)
}
function restore() { db.__setMockClient(null); Object.assign(db, ORIGINAL); }

let server;
let baseUrl;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); }); });
});
test.after(() => {
  restore();
  if (REAL_DB_ENV.url) process.env.SUPABASE_URL = REAL_DB_ENV.url;
  if (REAL_DB_ENV.key) process.env.SUPABASE_SERVICE_KEY = REAL_DB_ENV.key;
  return new Promise((r) => server.close(r));
});

async function start(userId) {
  const res = await fetch(`${baseUrl}/api/probe/v2/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ materialId: 'm1' }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function mine(userId) {
  const res = await fetch(`${baseUrl}/api/probe/v2/my-session?materialId=m1`, { headers: { 'X-Test-User-Id': userId } });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('professor with a FINISHED preview: the link opens fresh, and Begin mints a new preview', async (t) => {
  t.after(restore);
  install({ reportMode: 'named_gaps' });
  seedSession(fake, { session_id: 'probe-v2-old-preview', user_id: 'prof-1', material_id: 'm1', phase: 'probe_v2_report', disclosed_mode: 'none' });

  const m = await mine('prof-1');
  assert.equal(m.status, 200);
  assert.equal(m.body.sessionId, null, 'the preview button must not be pinned to an old report');

  const b = await start('prof-1');
  assert.equal(b.status, 200);
  assert.equal(b.body.resumed, false, 'a fresh preview is minted');
  assert.notEqual(b.body.sessionId, 'probe-v2-old-preview');
  assert.ok(b.body.disclosure, 'a fresh preview shows the material CURRENT disclosure');
  assert.equal(b.body.disclosure.mode, 'named_gaps', 'not the old preview locked none');
});

test('professor with a preview IN PROGRESS: it still resumes', async (t) => {
  t.after(restore);
  install();
  seedSession(fake, { session_id: 'probe-v2-live-preview', user_id: 'prof-1', material_id: 'm1', phase: 'probe_v2_active' });
  assert.equal((await mine('prof-1')).body.sessionId, 'probe-v2-live-preview');
  assert.equal((await start('prof-1')).body.sessionId, 'probe-v2-live-preview');
});

test('a STUDENT on the same material still goes back to their report', async (t) => {
  t.after(restore);
  install();
  seedSession(fake, { session_id: 'probe-v2-student-report', user_id: 'stu-1', material_id: 'm1', phase: 'probe_v2_report' });
  assert.equal((await mine('stu-1')).body.sessionId, 'probe-v2-student-report');
  const b = await start('stu-1');
  assert.equal(b.body.sessionId, 'probe-v2-student-report');
  assert.equal(b.body.resumed, true);
});

test('the owner check failing: Begin refuses rather than guessing (fail closed)', async (t) => {
  t.after(restore);
  install();
  seedSession(fake, { session_id: 'probe-v2-student-report', user_id: 'stu-1', material_id: 'm1', phase: 'probe_v2_report' });
  fake.failSelectOn = 'probe_materials';
  const b = await start('stu-1');
  assert.equal(b.status, 503);
  assert.equal(fake.tables.sessions.length, 1, 'nothing minted');
});
