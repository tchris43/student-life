// @covers L25
//
// FOUND BY REVIEW (intent-check + blast-radius on 3777cfb, 2026-10-05): the first
// cut of the probe-link fix said "an unfinished probe always wins". Production has
// 6 (user, material) pairs with an OLD abandoned unfinished row and a LATER finished
// one — those students would be routed back into the abandoned copy instead of
// their report (or, after an incomplete ending, instead of a new attempt). A second
// leak: project first-session probes can carry the course material id
// (server.js, the probe-first branch), so a student's PROJECT probe could answer the
// professor's class link.
//
// THE CONTRACT (Taylor, rulings #86 and #89, 2026-10-05):
//   - the NEWEST outcome wins: an unfinished row older than the student's latest
//     report/incomplete for that material is ignored;
//       newest is unfinished  -> resume it
//       newest is a report    -> their report
//       newest is incomplete  -> a new attempt
//   - only STANDALONE probe sessions (project_id IS NULL) answer the class link.
//
// RED-BEFORE-GREEN (2026-10-05): against 3777cfb the abandoned-unfinished cases
// resume the abandoned row and the project-probe case hands back the project
// session.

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
function install() {
  fake = makeProbeSessionsClient();
  db.__setMockClient(fake);
  db.getProbePayload = async () => ({ payload: { seeds: [] }, status: 'published', reportMode: 'none', ownerUserId: 'prof-1' });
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

async function start(materialId, userId = 'u1') {
  const res = await fetch(`${baseUrl}/api/probe/v2/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ materialId }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function mine(materialId, userId = 'u1') {
  const res = await fetch(`${baseUrl}/api/probe/v2/my-session?materialId=${encodeURIComponent(materialId)}`, {
    headers: { 'X-Test-User-Id': userId },
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const s = (id, phase, extra = {}) => ({ session_id: id, user_id: 'u1', material_id: 'm1', phase, ...extra });

test('abandoned unfinished, then a REPORT: the link and Begin both go to the report', async (t) => {
  t.after(restore);
  install();
  seedSession(fake, s('probe-v2-abandoned', 'probe_v2_active'));
  seedSession(fake, s('probe-v2-report', 'probe_v2_report'));

  assert.equal((await mine('m1')).body.sessionId, 'probe-v2-report', 'the newest outcome wins, not the abandoned copy');
  const b = await start('m1');
  assert.equal(b.body.sessionId, 'probe-v2-report');
  assert.equal(b.body.resumed, true);
  assert.equal(fake.tables.sessions.length, 2, 'nothing minted');
});

test('abandoned unfinished, then an INCOMPLETE ending: a new attempt, not the abandoned copy', async (t) => {
  t.after(restore);
  install();
  seedSession(fake, s('probe-v2-abandoned', 'probe_v2_active'));
  seedSession(fake, s('probe-v2-short', 'probe_v2_incomplete'));

  assert.equal((await mine('m1')).body.sessionId, null, 'the page shows the start screen');
  const b = await start('m1');
  assert.equal(b.body.resumed, false, 'Begin mints a new attempt');
  assert.notEqual(b.body.sessionId, 'probe-v2-abandoned');
  assert.equal(fake.tables.sessions.length, 3);
});

test('an unfinished probe NEWER than the report still resumes', async (t) => {
  t.after(restore);
  install();
  seedSession(fake, s('probe-v2-report', 'probe_v2_report'));
  seedSession(fake, s('probe-v2-live', 'probe_v2_scoring'));
  assert.equal((await mine('m1')).body.sessionId, 'probe-v2-live');
  assert.equal((await start('m1')).body.sessionId, 'probe-v2-live');
});

test('a PROJECT probe on the same material never answers the class link', async (t) => {
  t.after(restore);
  install();
  seedSession(fake, s('probe-v2-project', 'probe_v2_active', { project_id: 'proj-9' }));

  assert.equal((await mine('m1')).body.sessionId, null, 'only standalone probe sessions count');
  const b = await start('m1');
  assert.equal(b.body.resumed, false);
  assert.notEqual(b.body.sessionId, 'probe-v2-project', 'the project session is never handed to the class link');
});
