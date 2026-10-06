// @covers C7
//
// FOUND BY REVIEW (2026-10-05): POST /api/probe/v2/start minted a probe for any
// signed-in user. Nothing checked that the student had ever accepted the Terms /
// Privacy Policy or recorded consent — and in the live database 47 of 67 accounts
// have no terms_acceptances row at all (they predate migration 095). A professor's
// link therefore started a probe that reports the student's name and gaps for
// someone with no record of agreeing to any of it.
//
// THE CONTRACT (Taylor, ruling #94, 2026-10-05):
//   - a FRESH probe does not start unless the student has a terms acceptance record
//     AND a consent record (profiles.consent_seen_at, stamped by /api/me/consent);
//   - missing either -> /start refuses with a distinct error naming what is missing,
//     and mints nothing;
//   - both present -> starts as today.
//   [ASSUMED] resuming the student's EXISTING session is not blocked mid-probe.
//   [ASSUMED] "a terms acceptance record" = any row; staleness against the legal
//     floor is the landing gate's job (lib/legal-versions.js), not this one's.
//   A failed check refuses (fail closed), like the resume lookup (ruling #88).
//
// RED-BEFORE-GREEN (2026-10-05): against 8b69733 every case mints a probe.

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

const ORIGINAL = { getProbePayload: db.getProbePayload };
let fake;
function install({ terms = true, consent = true } = {}) {
  fake = makeProbeSessionsClient();
  if (terms) fake.tables.terms_acceptances.push({ user_id: 'u1', terms_version: '2026-09-18', privacy_version: '2026-08-28' });
  fake.tables.profiles.push({ user_id: 'u1', consent_seen_at: consent ? '2026-09-01T00:00:00Z' : null });
  db.__setMockClient(fake);
  db.getProbePayload = async () => ({ payload: { seeds: [] }, status: 'published', reportMode: 'named_gaps' });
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

async function start() {
  const res = await fetch(`${baseUrl}/api/probe/v2/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
    body: JSON.stringify({ materialId: 'm1' }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('no terms acceptance on record: refused, names "terms", nothing minted', async (t) => {
  t.after(restore);
  install({ terms: false });
  const r = await start();
  assert.equal(fake.tables.sessions.length, 0, 'no probe may start without a terms acceptance');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'agreements_required');
  assert.deepEqual(r.body.missing, ['terms']);
});

test('no consent on record: refused, names "consent", nothing minted', async (t) => {
  t.after(restore);
  install({ consent: false });
  const r = await start();
  assert.equal(fake.tables.sessions.length, 0, 'no probe may start without a consent record');
  assert.equal(r.status, 403);
  assert.deepEqual(r.body.missing, ['consent']);
});

test('both on record: the probe starts as today', async (t) => {
  t.after(restore);
  install();
  const r = await start();
  assert.equal(r.status, 200);
  assert.equal(r.body.resumed, false);
  assert.equal(fake.tables.sessions.length, 1);
  assert.equal(r.body.disclosure.mode, 'named_gaps');
});

test('[ASSUMED] an EXISTING probe still resumes even with a record missing', async (t) => {
  t.after(restore);
  install({ terms: false, consent: false });
  seedSession(fake, { session_id: 'probe-v2-mine', user_id: 'u1', material_id: 'm1', phase: 'probe_v2_active' });
  const r = await start();
  assert.equal(r.status, 200);
  assert.equal(r.body.sessionId, 'probe-v2-mine');
  assert.equal(r.body.resumed, true);
});

test('the check failing refuses rather than minting (fail closed)', async (t) => {
  t.after(restore);
  install();
  fake.failSelectOn = 'terms_acceptances';
  const r = await start();
  assert.equal(fake.tables.sessions.length, 0);
  assert.notEqual(r.status, 200);
});
