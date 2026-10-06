// @covers L25
//
// FOUND BY REVIEW (intent-check on 3777cfb, 2026-10-05): when the "which probe of
// mine is this?" lookup ERRORED (a Supabase blip), db.getOwnProbeSessionForMaterial
// returned null — the same answer as "nothing found" — so POST /api/probe/v2/start
// minted a brand-new attempt. A student with a finished report, or a half-finished
// scan, got a second probe because the database hiccupped for one request: the exact
// duplicate this whole fix exists to stop, arriving by the error path.
//
// THE CONTRACT (Taylor, ruling #88, 2026-10-05): /start fails CLOSED. A lookup that
// failed is not "nothing found": respond with an error the page shows as "Could not
// start. Please try again." and never mint. The page-load lookup still falls back to
// the start screen (that path never mints), so the student sees Begin, and Begin
// refuses until the lookup works.
//
// RED-BEFORE-GREEN (2026-10-05): against 7e98181 the failing lookup mints a
// session and answers 200.

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../../db.js');
const { app } = require('../../server.js');
const { makeProbeSessionsClient } = require('./helpers/probe-sessions-fake.js');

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

test('Begin while the lookup is failing: an error, and NOTHING minted', async (t) => {
  t.after(restore);
  install();
  fake.failSelectOn = 'sessions';
  const res = await fetch(`${baseUrl}/api/probe/v2/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
    body: JSON.stringify({ materialId: 'm1' }),
  });
  const body = await res.json().catch(() => ({}));
  assert.equal(fake.tables.sessions.length, 0, 'a failed lookup must never mint a second attempt');
  assert.notEqual(res.status, 200, 'fail CLOSED');
  assert.equal(body.sessionId, undefined);
  assert.equal(body.error, 'resume_lookup_failed', 'a distinct error, not the generic one');
});

test('the page-load lookup reports the failure (the page then shows the start screen)', async (t) => {
  t.after(restore);
  install();
  fake.failSelectOn = 'sessions';
  const res = await fetch(`${baseUrl}/api/probe/v2/my-session?materialId=m1`, { headers: { 'X-Test-User-Id': 'u1' } });
  assert.notEqual(res.status, 200, 'an error is not "you have no probe"');
  assert.equal(fake.tables.sessions.length, 0);
});

test('the page tells the student to try again on a failed Begin', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'probe.html'), 'utf8');
  const begin = html.slice(html.indexOf('async function begin()'), html.indexOf('async function loadPriorTurns()'));
  assert.match(begin, /Could not start\. Please try again\./, 'the non-200 branch keeps its retry sentence');
});
