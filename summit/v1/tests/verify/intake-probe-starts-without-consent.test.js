// @covers C7
//
// RULING #104 (Taylor, 2026-10-05). The last probe door without the terms+consent
// check (#94/#103) is the legacy end-of-intake hand-off: a project's FIRST session,
// with a published probe, starts as an intake chat and is converted into a probe
// mid-conversation (convertSessionToProbeV2) once the intake ends. Refusing THERE
// would strand the student mid-chat after a credit charge, so the check moves to
// the FIRST TURN of exactly those sessions — before the session row is created or
// anything is charged — with the same 403 agreements_required -> accept.html ->
// return-path flow as the project first-session probe.
//
// SCOPE: only a first turn that can reach the hand-off — a project in its
// first_session stage with a published probe (same resolver the probe-first door
// uses). An ordinary tutoring session (no project, or a project with no probe or
// past its first session) is NOT gated, and a session already under way continues.
//
// RED-BEFORE-GREEN (2026-10-05): against d4a8ca9 the missing-agreements first turn
// creates the session (insertSessionStub) and carries on.

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
delete process.env.CURRICULUM_DESIGNER_ENABLED;   // the legacy (flag-off) era

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');

const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const KEYS = ['isEnabled', 'getSessionMeta', 'getProfile', 'getProject', 'getProjectProbeRouting', 'getProbeMaterialStatusById',
  'getPublishedProbeMaterialByCourse', 'getProjectMasterGameplan', 'countClosedSessions', 'insertSessionStub',
  'getProbeStartAgreements'];
const ORIGINAL = {};
for (const k of KEYS) ORIGINAL[k] = db[k];
function restore() { Object.assign(db, ORIGINAL); }

function install({ agreements = { terms: true, consent: true }, project = {}, existingMeta = null, agreementsThrow = false } = {}) {
  const stubs = [];
  db.isEnabled = () => true;
  db.getSessionMeta = async () => existingMeta;
  db.getProfile = async () => ({ userId: 'u1', isBypass: true, creditBalance: 0 });
  db.getProject = async () => ({ stage: 'first_session', probeOptIn: true, probeMaterialId: 'm1', courseId: null, ...project });
  // The first-turn check reads the shared predicate's routing row (ruling #108).
  db.getProjectProbeRouting = async () => ({ stage: 'first_session', probeOptIn: true, probeMaterialId: 'm1', courseId: null, ...project });
  db.getProbeMaterialStatusById = async () => ({ reportMode: 'named_gaps', status: 'published' });
  db.getPublishedProbeMaterialByCourse = async () => null;
  db.getProjectMasterGameplan = async () => null;
  db.countClosedSessions = async () => 0;
  db.insertSessionStub = async (row) => { stubs.push(row); };
  db.getProbeStartAgreements = async () => { if (agreementsThrow) throw new Error('boom'); return agreements; };
  return stubs;
}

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

async function turn(body) {
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }], sessionId: '22222222-2222-4222-8222-222222222222', ...body }),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* SSE */ }
  return { status: res.status, json };
}

test('probe-bound first session, no terms: refused before the session is created', async (t) => {
  t.after(restore);
  const stubs = install({ agreements: { terms: false, consent: true } });
  const r = await turn({ projectId: 'p1' });
  assert.equal(stubs.length, 0, 'nothing may be created before the check');
  assert.equal(r.status, 403);
  assert.equal(r.json.error, 'agreements_required');
  assert.deepEqual(r.json.missing, ['terms']);
});

test('probe-bound first session, no consent: refused, names consent', async (t) => {
  t.after(restore);
  const stubs = install({ agreements: { terms: true, consent: false } });
  const r = await turn({ projectId: 'p1' });
  assert.equal(stubs.length, 0);
  assert.equal(r.status, 403);
  assert.deepEqual(r.json.missing, ['consent']);
});

test('probe-bound first session with both records: the session starts', async (t) => {
  t.after(restore);
  const stubs = install();
  const r = await turn({ projectId: 'p1' });
  assert.notEqual(r.status, 403);
  assert.equal(stubs.length, 1);
});

test('the check failing refuses (503) and creates nothing', async (t) => {
  t.after(restore);
  const stubs = install({ agreementsThrow: true });
  const r = await turn({ projectId: 'p1' });
  assert.equal(r.status, 503);
  assert.equal(stubs.length, 0);
});

test('NOT gated: a session with no project', async (t) => {
  t.after(restore);
  const stubs = install({ agreements: { terms: false, consent: false } });
  const r = await turn({});
  assert.notEqual(r.status, 403);
  assert.equal(stubs.length, 1);
});

test('NOT gated: a project past its first session', async (t) => {
  t.after(restore);
  const stubs = install({ agreements: { terms: false, consent: false }, project: { stage: 'normal' } });
  const r = await turn({ projectId: 'p1' });
  assert.notEqual(r.status, 403);
  assert.equal(stubs.length, 1);
});

test('NOT gated: a project with no probe', async (t) => {
  t.after(restore);
  const stubs = install({ agreements: { terms: false, consent: false }, project: { probeOptIn: false, probeMaterialId: null } });
  const r = await turn({ projectId: 'p1' });
  assert.notEqual(r.status, 403);
  assert.equal(stubs.length, 1);
});

test('NOT gated: a session already under way continues', async (t) => {
  t.after(restore);
  install({ agreements: { terms: false, consent: false },
    existingMeta: { sessionId: 's', userId: 'u1', phase: 'intake', projectId: 'p1', isBypassSession: true } });
  const r = await turn({ projectId: 'p1' });
  assert.notEqual(r.status, 403);
});
