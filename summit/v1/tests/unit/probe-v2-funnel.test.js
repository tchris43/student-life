// End-to-end funnel integration test for Probe v2 through the live server:
//   POST /api/probe/v2/start  → mint probe_v2_active session
//   POST /api/chat            → dispatch to the Prober → __END_PROBE__ fires
//                               end_probe → runScoringTrigger (Scorer) → persist
//   GET  /api/probe/v2/:id/result → firewall read
//
// Uses the narrow callModel mock (gated on the end_probe tool) + the tool-aware
// callModelWithTool mock (emit_reports), so no real Anthropic call. db.* mocked.
//
// Run: node --test tests/unit/probe-v2-funnel.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');

// ---------------------------------------------------------------------------
// HERMETIC GUARD — this test must never touch the real database.
// ---------------------------------------------------------------------------
// The stub list below covers the db functions this funnel *intends* to use, but it
// is a denylist by omission: any db call on the path that nobody remembered to stub
// fell through to the LIVE Supabase project. That is how this file came to make real
// network calls mid-test (visible as `[db] getProbeConfig failed material=m1` in its
// own output), and why it failed 3 runs in a row and then passed 7 with no code
// change — a false red on the deploy gate, which blocks a good push for reasons that
// have nothing to do with the diff.
//
// Clearing the credentials makes db.js's lazy getClient() return null, so every
// unstubbed function takes its no-database branch instantly instead of going out to
// the network. This must run AFTER the requires above: server.js loads dotenv on
// require, which would put the real values straight back.
//
// AUDIT: this closes the escape hatch for THIS file only. Any unit test that loads
// db.js without either stubbing every call or clearing these vars can still reach
// production data. The general fix is a shared harness; this is the local one.
const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const KEYS = ['isEnabled', 'getProbeStartAgreements', 'getSessionMeta', 'getSession', 'getProfile', 'getProbePayload',
  'mintProbeV2Session', 'countProbeExchanges', 'beginScoring', 'persistProbeReports',
  'getProbeResult', 'recordChatExchange',
  // Read on the Prober path (lib/probe-v2.js) and previously left unstubbed — the
  // one call that was demonstrably hitting the live project on every run.
  'getProbeConfig'];
const ORIGINAL = {};
for (const k of KEYS) ORIGINAL[k] = db[k];
function restoreDb() { Object.assign(db, ORIGINAL); }

let server;
let baseUrl;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); }); });
});
test.after(() => {
  restoreDb();
  // Put the real credentials back for anything sharing this process.
  if (REAL_DB_ENV.url) process.env.SUPABASE_URL = REAL_DB_ENV.url;
  if (REAL_DB_ENV.key) process.env.SUPABASE_SERVICE_KEY = REAL_DB_ENV.key;
  return new Promise((r) => server.close(r));
});

const AUTH = { 'X-Test-User-Id': 'u1' };
function post(p, body) {
  return fetch(`${baseUrl}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...AUTH }, body: JSON.stringify(body) });
}
function get(p) {
  return fetch(`${baseUrl}${p}`, { headers: { ...AUTH } });
}

test('funnel: start → probe turn → end_probe → scoring → firewall result', async (t) => {
  t.after(restoreDb);
  const minted = [];
  const persistedReports = [];
  db.isEnabled = () => true;
  db.getProbePayload = async () => ({ payload: { seeds: [{ problem: 'p', answer: 'A', rubric: 'r' }], depth_target: 'exam' }, status: 'published' });
  db.getProbeStartAgreements = async () => ({ terms: true, consent: true }); // ruling #94 gate: on file (pinned in probe-starts-without-consent.test.js)
  db.mintProbeV2Session = async (args) => { minted.push(args); };
  db.getProfile = async () => ({ consentResearch: false, creditBalance: 5, isBypass: false });
  db.getSession = async () => ({ meta: {}, messages: [{ role: 'user', content: 'consumer surplus is...' }] });
  db.countProbeExchanges = async () => 8;
  db.beginScoring = async () => true;
  db.persistProbeReports = async (sid, reports) => { persistedReports.push(reports); };
  db.recordChatExchange = () => true;
  db.getProbeConfig = async () => null;  // no per-material config in this funnel
  db.getProbeResult = async () => ({ userId: 'u1', phase: 'probe_v2_report', completion: 'complete', studentReport: '[mock] you hit a wall at the revenue link' });

  // 1. START — mint a probe_v2_active session for the material
  const startRes = await post('/api/probe/v2/start', { materialId: 'm1' });
  assert.equal(startRes.status, 200);
  const { sessionId } = await startRes.json();
  assert.ok(sessionId, 'start returns a sessionId');
  assert.equal(minted.length, 1);
  assert.equal(minted[0].materialId, 'm1');
  assert.equal(minted[0].userId, 'u1');

  // The minted session now reads back as active (drives the /api/chat dispatch).
  db.getSessionMeta = async () => ({ userId: 'u1', phase: 'probe_v2_active', materialId: 'm1' });

  // 2. PROBE TURN that ends → end_probe → scoring (mock Scorer persists reports)
  const chatRes = await post('/api/chat', { sessionId, messages: [{ role: 'user', content: '__END_PROBE__' }] });
  assert.equal(chatRes.status, 200);
  const body = await chatRes.text();
  assert.ok(body.includes('phase_transition'), 'end_probe → phase_transition to scoring');
  assert.equal(persistedReports.length, 1, 'Scorer ran and persisted the two reports');
  assert.ok(persistedReports[0].student.includes('[mock]'));
  assert.ok(persistedReports[0].prof.includes('[mock]'));

  // 3. RESULT — student firewall read (no prof field)
  const resultRes = await get(`/api/probe/v2/${sessionId}/result`);
  assert.equal(resultRes.status, 200);
  const result = await resultRes.json();
  assert.equal(result.status, 'ready');
  assert.ok(result.studentReport.includes('[mock]'));
  assert.ok(!('prof' in result) && !('profReport' in result), 'FIREWALL: no prof field in student result');
});

test('funnel: probe turn that does NOT end → streams, no scoring', async (t) => {
  t.after(restoreDb);
  const persistedReports = [];
  db.isEnabled = () => true;
  db.getSessionMeta = async () => ({ userId: 'u1', phase: 'probe_v2_active', materialId: 'm1' });
  db.getProbePayload = async () => ({ payload: { seeds: [{ answer: 'A' }] }, status: 'published' });
  db.getProbeStartAgreements = async () => ({ terms: true, consent: true }); // ruling #94 gate: on file (pinned in probe-starts-without-consent.test.js)
  db.getProfile = async () => ({ consentResearch: false });
  db.recordChatExchange = () => true;
  db.getProbeConfig = async () => null;
  db.persistProbeReports = async (sid, r) => { persistedReports.push(r); };

  const chatRes = await post('/api/chat', { sessionId: 'probe-v2-session-abc', messages: [{ role: 'user', content: 'my answer to the surplus problem' }] });
  assert.equal(chatRes.status, 200);
  const body = await chatRes.text();
  assert.ok(body.includes('mock prober'), 'streams the Prober tokens');
  assert.ok(!body.includes('phase_transition'), 'no end_probe → stays active, no scoring');
  assert.equal(persistedReports.length, 0);
});
