// @covers L25
//
// BUG (pilot suite, 2026-10-06, "closed probe link points to the dashboard"): a
// professor deletes a probe; a student then opens its link and gets the normal
// start screen — the disclosure, the name box, Begin — for a probe that no longer
// exists. Begin then fails.
//
// THE CONTRACT (ruling #82): deleting a probe is how it is closed. A student
// opening a deleted probe's link is told it is closed, with a link to the dashboard.
//   C1  no probe_materials row at all → my-session answers { sessionId:null, closed:true }
//   C2  the row exists but is not published (or is decomposing) → NOT closed
//   C3  the material lookup FAILS → today's behaviour (500, the page shows the start
//       screen); a DB blip must never tell a student their probe was closed
//   C4  [ASSUMED] the student already has their own session on it → that session,
//       as today (report / resume), never the closed card
//   C5  the page: closed:true → the closed card ("This probe has been closed" + a
//       "Back to your dashboard" link to /onboarding/dashboard.html), no start screen
//
// THE CAUSE: db.deleteProbeMaterial hard-deletes the row, and findOwnScan
// (lib/probe/engine.js) only ever asked "do I have a session here?" — so a missing
// probe and a probe I have not started looked the same, and the page painted Begin.
//
// RED BEFORE GREEN: C1 fails today (closed is undefined), C5 fails (the page shows
// the start screen and there is no closed card). C2-C4 are the guards a careless
// fix (e.g. "closed whenever not published", or "closed on any lookup error") breaks.

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../../db.js');
const { app } = require('../../server.js');

const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const ORIGINAL = { getProbePayload: db.getProbePayload };
const { makeProbeSessionsClient, seedSession } = require('./helpers/probe-sessions-fake.js');

function install(getProbePayload) {
  const fake = makeProbeSessionsClient();
  db.__setMockClient(fake);
  db.getProbePayload = getProbePayload;
  return fake;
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

async function mine(materialId, userId = 'u1') {
  const res = await fetch(`${baseUrl}/api/probe/v2/my-session?materialId=${encodeURIComponent(materialId)}`,
    { headers: { 'X-Test-User-Id': userId } });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('C1: a deleted probe (no material row) reads as closed', async (t) => {
  t.after(restore);
  install(async () => null);
  const out = await mine('gone');
  assert.equal(out.status, 200);
  assert.equal(out.body.sessionId, null);
  assert.equal(out.body.closed, true, 'a probe whose material row is gone must be reported closed');
});

test('C2: an unpublished or decomposing probe is NOT closed', async (t) => {
  t.after(restore);
  for (const status of ['ready', 'decomposing', 'failed']) {
    install(async () => ({ payload: null, status, reportMode: 'named_gaps', config: null }));
    const out = await mine('m1');
    assert.equal(out.status, 200);
    assert.notEqual(out.body.closed, true, `payload_status '${status}' must not read as closed`);
  }
});

test('C3: a failed material lookup keeps today\'s 500, never "closed"', async (t) => {
  t.after(restore);
  install(async () => { throw new Error('db down'); });
  const out = await mine('m1');
  assert.equal(out.status, 500);
  assert.notEqual(out.body.closed, true);
});

test('C4 (Taylor confirmed): a FINISHED own session with a report on a deleted probe stays reachable', async (t) => {
  t.after(restore);
  const fake = install(async () => null);
  seedSession(fake, { session_id: 'probe-v2-mine', user_id: 'u1', material_id: 'gone', phase: 'probe_v2_report' });
  const out = await mine('gone');
  assert.equal(out.body.sessionId, 'probe-v2-mine');
  assert.notEqual(out.body.closed, true);
});

// ── PAGE ────────────────────────────────────────────────────────────────────
const PROBE_HTML = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'probe.html'), 'utf8').replace(/\r\n/g, '\n');
function liftAsync(source, name) {
  const start = source.indexOf(`\n    async function ${name}(`);
  if (start === -1) throw new Error(`probe.html has no "async function ${name}"`);
  const end = source.indexOf('\n    }\n', start);
  return source.slice(start, end + '\n    }'.length);
}
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('C5: the page shows the closed card, not the start screen, on closed:true', async () => {
  const calls = { fresh: 0, closed: 0, resumed: [] };
  const fn = new Function(
    'window', 'materialId', 'stampSessionUrl', 'enterResumedSession', 'showFreshStart', 'showClosedProbe',
    `${liftAsync(PROBE_HTML, 'authedFetchRefreshing')}
${liftAsync(PROBE_HTML, 'purgeAndShowSignedOut')}
${liftAsync(PROBE_HTML, 'enterFromProbeLink')}\nreturn enterFromProbeLink;`,
  )({ authedFetch: async () => json(200, { sessionId: null, closed: true }) }, 'gone',
    () => {}, async (id) => { calls.resumed.push(id); }, () => { calls.fresh += 1; }, () => { calls.closed += 1; });
  await fn();
  assert.equal(calls.fresh, 0, 'the start screen (name box + Begin) must not be shown for a closed probe');
  assert.equal(calls.closed, 1, 'the closed card is shown');

  const card = PROBE_HTML.slice(PROBE_HTML.indexOf('id="closedScreen"'));
  assert.ok(PROBE_HTML.includes('id="closedScreen"'), 'probe.html has a closed card');
  const cardHtml = card.slice(0, card.indexOf('</div>\n    </div>'));
  assert.match(cardHtml, /This probe has been closed/);
  assert.match(cardHtml, /<a[^>]*href="\/onboarding\/dashboard\.html"[^>]*>Back to your dashboard<\/a>/);
  assert.doesNotMatch(cardHtml, /beginBtn|name your professor/i, 'no name box or Begin on the closed card');
});

// ── ROUND 2 (Taylor, review 2026-10-06) ─────────────────────────────────────
// C4 was [ASSUMED]; Taylor confirmed it for a FINISHED session with a report, and
// ruled the opposite for an UNFINISHED one: a half-done scan on a deleted probe
// cannot be continued (there is nothing left to ask from or score against), so the
// student is told the probe is closed rather than dropped into a dead chat.
test('C7: an UNFINISHED own session on a deleted probe reads as closed', async (t) => {
  t.after(restore);
  for (const phase of ['probe_v2_active']) {
    const fake = install(async () => null);
    seedSession(fake, { session_id: 'probe-v2-half', user_id: 'u1', material_id: 'gone', phase });
    const out = await mine('gone');
    assert.equal(out.status, 200);
    assert.equal(out.body.closed, true, `a ${phase} session on a deleted probe must be reported closed`);
    assert.equal(out.body.sessionId, null, 'and the dead session is not handed back');
  }
});

test('C8: an unfinished own session on a probe that still exists resumes as before', async (t) => {
  t.after(restore);
  const fake = install(async () => ({ payload: {}, status: 'published', reportMode: 'named_gaps', config: null }));
  seedSession(fake, { session_id: 'probe-v2-half', user_id: 'u1', material_id: 'm1', phase: 'probe_v2_active' });
  const out = await mine('m1');
  assert.equal(out.body.sessionId, 'probe-v2-half');
  assert.notEqual(out.body.closed, true);
});

test('C9: mid-scan with the material read FAILING → their own session, never closed, never a 500', async (t) => {
  t.after(restore);
  const fake = install(async () => { throw new Error('db down'); });
  seedSession(fake, { session_id: 'probe-v2-half', user_id: 'u1', material_id: 'm1', phase: 'probe_v2_active' });
  const out = await mine('m1');
  assert.equal(out.status, 200);
  assert.equal(out.body.sessionId, 'probe-v2-half');
  assert.notEqual(out.body.closed, true);
});

// C10 (ruling #131, 2026-10-06): a scan in the SCORING phase is FINISHED — the
// student did their part and is waiting on Summit. On a deleted probe it keeps its
// sessionId, so the page polls to the report, the same as a report-phase scan.
// Only an active (unfinished) scan is closed.
test('C10: a SCORING own session on a deleted probe keeps its sessionId (it polls to its report)', async (t) => {
  t.after(restore);
  const fake = install(async () => null);
  seedSession(fake, { session_id: 'probe-v2-scoring', user_id: 'u1', material_id: 'gone', phase: 'probe_v2_scoring' });
  const out = await mine('gone');
  assert.equal(out.status, 200);
  assert.equal(out.body.sessionId, 'probe-v2-scoring', 'a finished scan waiting on its score is not closed');
  assert.notEqual(out.body.closed, true);
});
