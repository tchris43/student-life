// @covers L25 P9 C7 P7
//
// CONTRACT — the probe engine's FIRST answer: "start or resume a scan for this
// student and this material."
//
// WHAT THE BORDER IS. A student opens a professor's probe link. Two routes answer
// for the engine: POST /api/probe/v2/start (Begin) and GET /api/probe/v2/my-session
// (the read-only "which probe of mine is this?" the page asks on load). Both must pick
// the SAME session, and only /start may ever create one.
//
// WHY IT IS SILENT-EXPENSIVE. A wrong pick is invisible from the outside: a second
// attempt minted over a finished report (double-counted in the pilot numbers), a
// student restarted at question 1, a professor pinned to an old preview, or a probe
// that reports a name and gaps under agreements the student never recorded.
//
// WHAT EACH TEST PINS, in plain words (Taylor's rules, rulings #84-#88, #94):
//   * unfinished on file  -> that session comes back (resumed), nothing minted
//   * real report on file -> that session comes back (resumed), nothing minted
//   * "incomplete" on file -> a NEW attempt is minted
//   * the material's OWNER with a finished preview -> a fresh preview (#87)
//   * a resumed session reports its OWN locked disclosure, never the material's now
//   * no new scan without terms AND consent on record (403 agreements_required),
//     and a failed check never mints (503) — but a scan already on file still resumes
//   * a lookup that ERRORS never mints (503), and /my-session says 500, not "none"
//   * /my-session never mints, and never reveals another student's session
//   * a material that is not published cannot start a NEW scan (409)
//
// Reached the way its consumers reach it — the HTTP routes, over the REAL db.js
// selection running against an in-memory sessions table — so it holds on both sides
// of the probe-engine move (refactor step 2, Design B, rulings #111/#115).
//
// HONEST FLOOR. The two OTHER doors that start a probe (a project's first-session
// probe, and the intake -> probe hand-off) are pinned by
// tests/verify/course-probe-starts-without-consent.test.js and
// tests/verify/intake-handoff-skips-probe-without-consent.test.js, not here.
//
// Run: node --test tests/contracts/probe-engine-start.test.js
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');
const { makeProbeSessionsClient, seedSession } = require('../verify/helpers/probe-sessions-fake.js');

const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const ORIGINAL = { getProbePayload: db.getProbePayload, getProbeStartAgreements: db.getProbeStartAgreements };

let fake;
let agreements;
let agreementsThrow;
function install({ reportMode = 'named_gaps', status = 'published' } = {}) {
  fake = makeProbeSessionsClient();
  db.__setMockClient(fake);
  const state = { reportMode, status };
  agreements = { terms: true, consent: true };
  agreementsThrow = false;
  db.getProbePayload = async () => ({ payload: { seeds: [] }, status: state.status, reportMode: state.reportMode });
  db.getProbeStartAgreements = async () => {
    if (agreementsThrow) throw new Error('simulated outage');
    return agreements;
  };
  return state;
}
function restore() { db.__setMockClient(null); Object.assign(db, ORIGINAL); }
const sessions = () => fake.tables.sessions;
const setPhase = (id, phase) => { sessions().find((r) => r.session_id === id).phase = phase; };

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
  const headers = { 'Content-Type': 'application/json' };
  if (userId) headers['X-Test-User-Id'] = userId;
  const res = await fetch(`${baseUrl}/api/probe/v2/start`, { method: 'POST', headers, body: JSON.stringify({ materialId }) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function mine(materialId, userId = 'u1') {
  const headers = userId ? { 'X-Test-User-Id': userId } : {};
  const res = await fetch(`${baseUrl}/api/probe/v2/my-session?materialId=${encodeURIComponent(materialId)}`, { headers });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

// ── the decision table ────────────────────────────────────────────────────────

test('first visit: a new scan is minted with the material mode LOCKED onto it', async (t) => {
  t.after(restore);
  install({ reportMode: 'named_gaps' });
  const r = await start('m1');
  assert.equal(r.status, 200);
  assert.equal(r.body.resumed, false);
  assert.match(r.body.sessionId, /^probe-v2-/);
  assert.equal(sessions().length, 1);
  assert.equal(sessions()[0].phase, 'probe_v2_active');
  assert.equal(sessions()[0].disclosed_mode, 'named_gaps', 'the mode is locked at mint');
  assert.ok(r.body.disclosure && r.body.disclosure.notice, 'the learner is told before the first question');
  // COUNTER-EXAMPLE: mint without disclosedMode (or with 'none') and the locked mode
  // reads 'none' — the resume branch below would then show no disclosure at all.
});

test('unfinished on file: Begin hands back THAT scan, and /my-session agrees', async (t) => {
  t.after(restore);
  install();
  const a = (await start('m1')).body;
  const b = await start('m1');
  assert.equal(b.body.sessionId, a.sessionId);
  assert.equal(b.body.resumed, true);
  assert.equal(sessions().length, 1, 'nothing new minted');
  assert.equal((await mine('m1')).body.sessionId, a.sessionId, 'the page-load lookup picks the same scan');
  // COUNTER-EXAMPLE: drop the resume branch (mint first) and a closed tab restarts
  // the student at question 1 with a second session row.
});

test('real report on file: Begin hands back the finished scan (routes to the report)', async (t) => {
  t.after(restore);
  install();
  const a = (await start('m1')).body;
  setPhase(a.sessionId, 'probe_v2_report');
  const b = await start('m1');
  assert.equal(b.body.sessionId, a.sessionId);
  assert.equal(b.body.resumed, true);
  assert.equal(sessions().length, 1);
  // COUNTER-EXAMPLE: filter terminal phases out of the lookup and a second attempt is
  // minted over a student's real report (rulings #84/#85).
});

test('ended "incomplete": re-opening starts a NEW attempt', async (t) => {
  t.after(restore);
  install();
  const a = (await start('m1')).body;
  setPhase(a.sessionId, 'probe_v2_incomplete');
  const b = await start('m1');
  assert.notEqual(b.body.sessionId, a.sessionId);
  assert.equal(b.body.resumed, false);
  assert.equal(sessions().length, 2);
  assert.equal((await mine('m1')).body.sessionId, b.body.sessionId);
  // COUNTER-EXAMPLE: treat incomplete like report and a too-short scan locks the
  // student out of ever trying again.
});

test('the material OWNER with a finished preview gets a FRESH preview (#87)', async (t) => {
  t.after(restore);
  install();
  fake.tables.probe_materials.push({ material_id: 'm1', owner_user_id: 'prof' });
  const a = (await start('m1', 'prof')).body;
  setPhase(a.sessionId, 'probe_v2_report');
  const b = await start('m1', 'prof');
  assert.notEqual(b.body.sessionId, a.sessionId, 'the owner is never pinned to an old preview');
  assert.equal(b.body.resumed, false);
  assert.equal((await mine('m1', 'prof')).body.sessionId, b.body.sessionId);
  // ...and the owner's IN-PROGRESS preview still resumes.
  const c = await start('m1', 'prof');
  assert.equal(c.body.sessionId, b.body.sessionId);
  // ...while a STUDENT's finished report on the same material is still handed back.
  const s = (await start('m1', 'u1')).body;
  setPhase(s.sessionId, 'probe_v2_report');
  assert.equal((await start('m1', 'u1')).body.sessionId, s.sessionId);
  // COUNTER-EXAMPLE: drop the owner check and "Preview as student" opens the
  // professor's first preview forever.
});

// ── challenge mode (CM-04/CM-14, rulings #164 items 9-13) ──────────────────────

test('a challenge material mints a session stamped challenge when the feature is on; off, it is not found and nothing is minted', async (t) => {
  t.after(restore);
  const flag = process.env.CHALLENGE_MODE_ENABLED;
  t.after(() => { if (flag === undefined) delete process.env.CHALLENGE_MODE_ENABLED; else process.env.CHALLENGE_MODE_ENABLED = flag; });
  install();
  db.getProbePayload = async () => ({ payload: { title: 'Quiet Stretch' }, status: 'published', reportMode: 'none', config: { pedagogy: 'challenge', audience: 'class' } });
  delete process.env.CHALLENGE_MODE_ENABLED;
  const off = await start('m1');
  assert.equal(off.status, 404);
  assert.equal(sessions().length, 0);
  process.env.CHALLENGE_MODE_ENABLED = '1';
  const on = await start('m1');
  assert.equal(on.status, 200);
  assert.equal(sessions()[0].pedagogy, 'challenge');
  assert.match(on.body.opening || '', /^Hi, welcome\./, 'the engine says hello (#157)');
  // COUNTER-EXAMPLE: mint without the pedagogy and the interview runs on Gap-Finder.
});

test('a Gap-Finder material is still stamped gapfinder (no pedagogy key = Gap-Finder)', async (t) => {
  t.after(restore);
  install();
  const r = await start('m1');
  assert.equal(sessions()[0].pedagogy, 'gapfinder');
  assert.equal(r.body.opening, undefined, 'Gap-Finder opens as before (the page sends Begin.)');
});

test("a student's OWN self-serve interview: returning opens their report, never a fresh attempt (#164 item 9)", async (t) => {
  t.after(restore);
  const flag = process.env.CHALLENGE_MODE_ENABLED;
  t.after(() => { if (flag === undefined) delete process.env.CHALLENGE_MODE_ENABLED; else process.env.CHALLENGE_MODE_ENABLED = flag; });
  process.env.CHALLENGE_MODE_ENABLED = '1';
  install();
  const cfg = { pedagogy: 'challenge', audience: 'self' };
  db.getProbePayload = async () => ({ payload: { title: 'x' }, status: 'published', reportMode: 'none', config: cfg });
  fake.tables.probe_materials.push({ material_id: 'm1', owner_user_id: 'u1', probe_config: cfg });
  const a = (await start('m1', 'u1')).body;
  setPhase(a.sessionId, 'probe_v2_report');
  const b = await start('m1', 'u1');
  assert.equal(b.body.sessionId, a.sessionId, 'their own report comes back');
  assert.equal(b.body.resumed, true);
  // COUNTER-EXAMPLE: apply #87 to self-serve and every return starts a new interview.
});

test('a resumed scan reports its OWN locked disclosure, never the material current mode', async (t) => {
  t.after(restore);
  const state = install({ reportMode: 'named_gaps' });
  const a = (await start('m1')).body;
  state.reportMode = 'none';                      // the professor lowers the mode afterwards
  const b = (await start('m1')).body;
  assert.equal(b.sessionId, a.sessionId);
  assert.equal(b.disclosure && b.disclosure.mode, 'named_gaps');
  // and the other direction: minted at 'none', the professor raises it — still none.
  const state2 = install({ reportMode: 'none' });
  const c = (await start('m2')).body;
  assert.equal(c.disclosure, undefined);
  state2.reportMode = 'named_gaps';
  const d = (await start('m2')).body;
  assert.equal(d.sessionId, c.sessionId);
  assert.equal(d.disclosure, undefined, 'a raised mode never widens what the learner already agreed to');
  // COUNTER-EXAMPLE: echo payloadRow.reportMode on the resume branch and the
  // second half fails — the learner is shown a notice they never started under.
});

// ── agreements (rule 3) ──────────────────────────────────────────────────────

test('no NEW scan without terms AND consent on record (403 agreements_required)', async (t) => {
  t.after(restore);
  install();
  agreements = { terms: true, consent: false };
  let r = await start('m1');
  assert.equal(r.status, 403);
  assert.deepEqual(r.body, { error: 'agreements_required', missing: ['consent'] });
  agreements = { terms: false, consent: false };
  r = await start('m1');
  assert.deepEqual(r.body.missing, ['terms', 'consent']);
  assert.equal(sessions().length, 0, 'nothing minted');
  // COUNTER-EXAMPLE: check only `terms` and the first case mints a probe that
  // reports a name to a professor with no consent on file.
});

test('a failed agreements check refuses (503) and never mints', async (t) => {
  t.after(restore);
  install();
  agreementsThrow = true;
  const r = await start('m1');
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'agreements_check_failed');
  assert.equal(sessions().length, 0);
  // COUNTER-EXAMPLE: treat a throw as "missing" (403) and a DB blip sends the
  // student to re-agree for nothing; treat it as "present" and it mints unchecked.
});

test('a scan already on file still resumes when agreements are missing', async (t) => {
  t.after(restore);
  install();
  const a = (await start('m1')).body;
  agreements = { terms: false, consent: false };
  const b = await start('m1');
  assert.equal(b.status, 200);
  assert.equal(b.body.sessionId, a.sessionId);
  // COUNTER-EXAMPLE: move the agreements check above the resume branch and a student
  // mid-probe is stopped in the middle of their scan.
});

// ── failures and the edges ───────────────────────────────────────────────────

test('a resume lookup that ERRORS refuses (503) and never mints; /my-session says 500', async (t) => {
  t.after(restore);
  install();
  fake.failSelectOn = 'sessions';
  const r = await start('m1');
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'resume_lookup_failed');
  assert.equal(sessions().length, 0);
  fake.failSelectOn = 'sessions';
  const m = await mine('m1');
  assert.equal(m.status, 500);
  // COUNTER-EXAMPLE: read the error as "nothing found" and a Supabase blip hands a
  // student with a report a second attempt (ruling #88).
});

test('/my-session never mints and never reveals another student scan', async (t) => {
  t.after(restore);
  install();
  assert.deepEqual((await mine('m1')).body, { sessionId: null });
  assert.equal(sessions().length, 0, 'a page load creates nothing');
  seedSession(fake, { session_id: 'probe-v2-other', user_id: 'u2', material_id: 'm1', phase: 'probe_v2_active' });
  assert.deepEqual((await mine('m1', 'u1')).body, { sessionId: null });
  assert.equal((await mine('m1', null)).status, 401);
  // COUNTER-EXAMPLE: drop the user_id filter and u1 is handed u2's scan.
});

test('a material that is not published cannot start a NEW scan (409), and sign-in is required', async (t) => {
  t.after(restore);
  install({ status: 'ready' });
  const r = await start('m1');
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'probe_not_ready');
  assert.equal(sessions().length, 0);
  assert.equal((await start('m1', null)).status, 401);
  assert.equal((await start('', 'u1')).status, 400);
  // ...but a scan already in flight is NOT locked out by an unpublished material.
  seedSession(fake, { session_id: 'probe-v2-live', user_id: 'u1', material_id: 'm1', phase: 'probe_v2_active' });
  const b = await start('m1');
  assert.equal(b.status, 200);
  assert.equal(b.body.sessionId, 'probe-v2-live');
  // COUNTER-EXAMPLE: run the publish gate before the resume branch and every
  // in-flight student is locked out while the professor re-carves.
});
