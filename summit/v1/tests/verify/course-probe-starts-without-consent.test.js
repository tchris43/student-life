// @covers C7
//
// FOLLOW-UP to ruling #94 (ruling #103, 2026-10-05). The terms+consent check guarded
// only POST /api/probe/v2/start. A project's FIRST-SESSION probe is minted somewhere
// else: the probe-first branch of /api/chat's first turn (server.js, Curriculum
// Designer era), which mints a probe_v2 session for the course material and hands
// the student straight into it — with no agreements check at all.
//
// THE CONTRACT: that door refuses exactly like /start — 403
// { error: 'agreements_required', missing } before anything is minted (index.html
// sends the student to /legal/accept.html with a return path, same as probe.html);
// with both records it mints as before; a probe the student ALREADY has for the
// project still resumes; a failed check refuses (503), never mints.
//
// (The other door, the legacy end_intake fork, is NOT covered here: it fires
// mid-conversation after the intake, so there is no clean redirect — reported as a
// fork.)
//
// RED-BEFORE-GREEN (2026-10-05): against 4058bda the missing-agreements cases mint.

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
process.env.CURRICULUM_DESIGNER_ENABLED = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');

const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const KEYS = ['isEnabled', 'getSessionMeta', 'getProjectMasterGameplan', 'getProject', 'getProbeMaterialStatusById',
  'getPublishedProbeMaterialByCourse', 'getActiveProbeSessionForProject', 'mintProbeV2Session', 'getProbeStartAgreements'];
const ORIGINAL = {};
for (const k of KEYS) ORIGINAL[k] = db[k];
function restore() { Object.assign(db, ORIGINAL); }

function install({ agreements = { terms: true, consent: true }, existing = null, agreementsThrow = false } = {}) {
  const minted = [];
  db.isEnabled = () => true;
  db.getSessionMeta = async () => null;                       // first turn
  db.getProjectMasterGameplan = async () => null;             // not designed yet
  db.getProject = async () => ({ stage: 'first_session', probeOptIn: true, probeMaterialId: 'm1', courseId: null });
  db.getProbeMaterialStatusById = async () => ({ reportMode: 'named_gaps', status: 'published' });
  db.getPublishedProbeMaterialByCourse = async () => null;
  db.getActiveProbeSessionForProject = async () => existing;
  db.mintProbeV2Session = async (row) => { minted.push(row); };
  db.getProbeStartAgreements = async () => { if (agreementsThrow) throw new Error('boom'); return agreements; };
  return minted;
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

async function firstTurn() {
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'Start' }],
      sessionId: '11111111-1111-4111-8111-111111111111',
      projectId: 'p1',
    }),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* SSE */ }
  return { status: res.status, json, text };
}

test('no terms on record: the project probe is refused, nothing minted', async (t) => {
  t.after(restore);
  const minted = install({ agreements: { terms: false, consent: true } });
  const r = await firstTurn();
  assert.equal(minted.length, 0, 'no probe may be minted without a terms acceptance');
  assert.equal(r.status, 403);
  assert.equal(r.json.error, 'agreements_required');
  assert.deepEqual(r.json.missing, ['terms']);
});

test('no consent on record: refused, names consent', async (t) => {
  t.after(restore);
  const minted = install({ agreements: { terms: true, consent: false } });
  const r = await firstTurn();
  assert.equal(minted.length, 0);
  assert.equal(r.status, 403);
  assert.deepEqual(r.json.missing, ['consent']);
});

test('both on record: the probe is minted and handed over as before', async (t) => {
  t.after(restore);
  const minted = install();
  const r = await firstTurn();
  assert.equal(r.status, 200);
  assert.equal(minted.length, 1);
  assert.match(r.text, /"type":"probe_start"/);
});

test('an existing project probe still resumes, even with records missing', async (t) => {
  t.after(restore);
  const minted = install({ agreements: { terms: false, consent: false }, existing: { sessionId: 'probe-v2-mine' } });
  const r = await firstTurn();
  assert.equal(r.status, 200);
  assert.equal(minted.length, 0);
  assert.match(r.text, /probe-v2-mine/);
});

test('the check failing refuses rather than minting', async (t) => {
  t.after(restore);
  const minted = install({ agreementsThrow: true });
  const r = await firstTurn();
  assert.equal(minted.length, 0);
  assert.equal(r.status, 503);
});

// ── index.html: the refusal sends the student to accept, with the way back ─────
// SOURCE-LEVEL, said plainly: index.html's first-turn boot (pre-session brief,
// overlay, kickoff) has no browser harness for a project first turn, and the
// handler is one branch inside a ~1,000-line send function that cannot be lifted.
// So this pins the branch's text: a 403 agreements_required is caught BEFORE the
// silent retry and navigates to /legal/accept.html with ?next= built from this
// page's own path+query. accept.html's ?next= handling itself is browser-tested
// (accept-next-open-redirect.spec.js, accept-records-missing-consent.spec.js).
test('index.html routes a 403 agreements_required to accept.html with a return path', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const at = html.indexOf("err.status === 403 && err.message === 'agreements_required'");
  assert.notEqual(at, -1, 'index.html must handle agreements_required from the first turn');
  const branch = html.slice(at, at + 600);
  assert.match(branch, /window\.location\.href = '\/legal\/accept\.html\?next=' \+ encodeURIComponent\(window\.location\.pathname \+ window\.location\.search\)/);
  const retryAt = html.indexOf('// On first attempt with no partial response, retry silently');
  assert.ok(at < retryAt, 'must sit above the silent retry, like the 401/402/409 gates');
});
