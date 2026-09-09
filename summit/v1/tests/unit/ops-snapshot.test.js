// Tests for GET /api/admin/ops — the operator's "is anything wrong right now" page.
//
// WHY THE ENDPOINT EXISTS. Every gate in this repo is a PRE-MERGE gate. None of them
// asks how anyone would find out that something broke AFTER it shipped. The cost was
// measured rather than argued: on 2026-09-09 three sessions had been sitting in
// `probe_v2_scoring` for 23, 75 and 81 days — three people who finished a scan and
// received nothing — while risk-register row S1 sat on a list looking hypothetical.
//
// THE TWO BOUNDARIES PINNED HERE, and they are the reasons this file exists:
//
//   1. THE ADMIN GATE IS AT THE FUNCTION HEAD. Not "the route returns 401" — that is
//      the weaker claim and it would still pass if the check ran after the database
//      read. The assertion below is that an unauthenticated request causes NO READ AT
//      ALL. That is the Tier-3 trust-boundary rule from CLAUDE.md stated as a test.
//
//   2. THE PAYLOAD CARRIES NO LEARNER CONTENT. Ids, timestamps, counts, and the NAMES
//      of degraded fields. Never a transcript, an answer, a score body, or a learner's
//      words. An ops page that widens into content is a second research surface with
//      no consent gate in front of it — and it would widen one convenient select at a
//      time, which is exactly the kind of drift a test catches and a code review does
//      not.
//
// Harness mirrors admin-version.test.js: the real Express app, in-process, real HTTP.
// db.getOpsSnapshot is stubbed on the module object — server.js holds a reference to
// the module, not to the function, so replacing the property is enough and no
// dependency injection had to be invented for the test's benefit.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const ADMIN_PW = 'admin-secret-ops-test';
process.env.ADMIN_PASSWORD = ADMIN_PW;

const db = require('../../db.js');
const { app } = require('../../server.js');

let server;
let baseUrl;
const REAL_SNAPSHOT = db.getOpsSnapshot;

// Every call is recorded so "was the database read at all?" is answerable.
let calls = 0;
function stubSnapshot(value) {
  calls = 0;
  db.getOpsSnapshot = async () => { calls += 1; return value; };
}

const CLEAN = () => ({
  generatedAt: '2026-09-09T12:00:00.000Z',
  stranded: { thresholdMinutes: 10, count: 0, rows: [] },
  carves: { count: 0, failed: 0, hung: 0, rows: [] },
  failures: { windowHours: 24, count: 0, byPhase: {}, rows: [] },
  degraded: { scanned: 12, count: 0, rows: [] },
  spend: { count: 0, rows: [] },
});

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  db.getOpsSnapshot = REAL_SNAPSHOT;
  if (server) await new Promise((r) => server.close(r));
});

const get = (headers) => fetch(`${baseUrl}/api/admin/ops`, { headers });

// ---------------------------------------------------------------------------
// 1 · The gate
// ---------------------------------------------------------------------------

// CE: moving `checkAdminPassword` below the `db.getOpsSnapshot()` call. The route
// would still answer 401 and a status-only test would stay green, while every
// unauthenticated request quietly ran five queries against production.
test('no password → 401 AND the database is never read', async () => {
  stubSnapshot(CLEAN());
  const res = await get({});
  assert.equal(res.status, 401);
  assert.equal(calls, 0, 'the gate must run before any read, not after');
});

test('wrong password → 401, still no read', async () => {
  stubSnapshot(CLEAN());
  const res = await get({ 'X-Admin-Password': 'not-the-password' });
  assert.equal(res.status, 401);
  assert.equal(calls, 0);
});

// CE: accepting the credential from `req.query` as a convenience. A password in a
// URL lands in Render's request logs and in browser history.
test('the password is not accepted from the query string', async () => {
  stubSnapshot(CLEAN());
  const res = await fetch(`${baseUrl}/api/admin/ops?password=${ADMIN_PW}`);
  assert.equal(res.status, 401);
  assert.equal(calls, 0);
});

test('correct password → 200 and all five sections', async () => {
  stubSnapshot(CLEAN());
  const res = await get({ 'X-Admin-Password': ADMIN_PW });
  assert.equal(res.status, 200);
  const body = await res.json();
  for (const k of ['stranded', 'carves', 'failures', 'degraded', 'spend']) {
    assert.ok(k in body, `section ${k} is present`);
  }
  assert.equal(calls, 1);
});

// CE: returning an empty snapshot when Supabase is unconfigured. "The database is
// not configured" and "nothing is wrong" must never render the same, or a
// misconfigured host reads as a healthy one.
test('an unconfigured database is a 503, never an empty all-clear', async () => {
  stubSnapshot(null);
  const res = await get({ 'X-Admin-Password': ADMIN_PW });
  assert.equal(res.status, 503);
});

// ---------------------------------------------------------------------------
// 2 · The privacy boundary
// ---------------------------------------------------------------------------

// CE: adding `transcript`, `messages`, `score` or `tester_name` to any select in
// db.getOpsSnapshot to "make the page more useful". This is the test that turns
// that into a red run instead of a quiet widening.
test('the payload carries no learner content', async () => {
  stubSnapshot({
    ...CLEAN(),
    stranded: {
      thresholdMinutes: 10,
      count: 1,
      rows: [{ sessionId: 'probe-v2-abc', startedAt: '2026-09-09T11:00:00.000Z', noLeaseStamp: false, materialId: 'm1', minutesStuck: 60 }],
    },
    degraded: {
      scanned: 5,
      count: 1,
      rows: [{ sessionId: 's1', at: '2026-09-08T00:00:00.000Z', rubricVersion: 'v7', clamped: ['memory_summary'], dropped: [] }],
    },
  });
  const res = await get({ 'X-Admin-Password': ADMIN_PW });
  const text = await res.text();

  const FORBIDDEN = [
    'transcript', 'messages', 'assistantContent', 'userContent',
    'testerName', 'tester_name', 'probe_report', 'reasoningTrace',
    'sourceText', 'source_text', 'canonicalText',
  ];
  for (const key of FORBIDDEN) {
    assert.ok(!text.includes(key), `ops payload must not carry "${key}"`);
  }

  // The degraded panel names the FIELD, which is the whole point of the marker,
  // and must not carry that field's value.
  const body = JSON.parse(text);
  assert.deepEqual(body.degraded.rows[0].clamped, ['memory_summary']);
  assert.equal('score' in body.degraded.rows[0], false, 'the score body never travels');
});

// ---------------------------------------------------------------------------
// 3 · Fail-soft, per section
// ---------------------------------------------------------------------------

// CE: letting one failed read throw, or collapsing a failed section to an empty
// one. A monitoring page that blanks when a table is unhappy is worse than none,
// because blank reads as fine. The `{error:true}` marker is what lets the page
// render that panel as visibly broken instead.
test('one broken section still returns the other four, marked', async () => {
  stubSnapshot({ ...CLEAN(), carves: { error: true } });
  const res = await get({ 'X-Admin-Password': ADMIN_PW });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.carves.error, true, 'the broken section says so');
  assert.equal(body.stranded.count, 0, 'and the others still answered');
  assert.ok('rows' in body.failures);
});

// CE: swallowing a thrown snapshot into a 200 with a partial body — the caller
// could not distinguish it from an all-clear.
test('a thrown snapshot is a 500, not a partial 200', async () => {
  db.getOpsSnapshot = async () => { throw new Error('supabase exploded'); };
  const res = await get({ 'X-Admin-Password': ADMIN_PW });
  assert.equal(res.status, 500);
});

// ---------------------------------------------------------------------------
// 4 · The threshold is a decision, not a default
// ---------------------------------------------------------------------------

// CE: changing OPS_STRANDED_MINUTES without ruling it. Taylor ruled 10 minutes on
// 2026-09-09. The stale-lease recovery inside probe-v2 uses 5, deliberately
// shorter, because it ACTS on what it finds; this page only reports, so it waits
// longer rather than showing a healthy retry chain as a problem. If these two ever
// need to match, that is a ruling, and this assertion is where it surfaces.
test('the stranded threshold is 10 minutes', () => {
  assert.equal(db.OPS_STRANDED_MINUTES, 10);
});
