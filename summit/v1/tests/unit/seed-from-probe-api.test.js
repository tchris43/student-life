// TDD tests for POST /api/projects/seed-from-probe (Seeded Session / Paid-Project,
// plans/seeded_session_plan.md §3a + API contracts). Written test-FIRST.
//
// What these pin (the JS-layer contract — the load-bearing behavior the mock
// harness can exercise):
//   S1  auth gate (no JWT → 401, db not hit)
//   S2  db-availability gate (disabled → 503)
//   S3  AC-F5 — no owned probe-with-gaps → 422 no_probe_data
//   S4  AC1 ownership — the probe lookup is scoped to the CALLER's user_id
//   S5  success → 200 { projectId, sessionId, topic } (passes through the RPC result)
//   S6  AC-F1 soft-gate — a just-paid learner with 0 posted credits STILL proceeds
//        (no 402/409 — session 1 runs on the payment signal)
//
// NOT covered here (RPC-level, can't be unit-tested with the mocked supabase
// client): atomicity (AC-F8) and the unique-index idempotency that makes a
// double-call yield ONE project (AC1). Those are correct-by-construction (the
// seed_project_from_probe RPC is one transaction; idx_projects_seeded_from is
// the guard) and verified in the full-arc smoke.
//
// Strategy mirrors projects-api.test.js: real Express app in-process,
// SUMMIT_TEST_AUTH=1 + X-Test-User-Id to skip JWT, mock db.* by reassignment.

'use strict';

// Projects are locked by default (PROJECTS_ENABLED, 2026-11-09); this file tests the
// routes as they behave once switched on. The lock itself: tests/trusted/project-creation-locked.test.js.
process.env.PROJECTS_ENABLED = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getProfile: db.getProfile,
  getSubscription: db.getSubscription,
  getPeriodSpendUsd: db.getPeriodSpendUsd,
  getMostRecentProbeWithGaps: db.getMostRecentProbeWithGaps,
  seedProjectFromProbe: db.seedProjectFromProbe,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

// ENTITLEMENT IS NOW A PRECONDITION (2026-09-19). The endpoint gained an access
// gate when the probe report became a second caller — before that it was
// deliberately soft-gated and unreachable from the product, so these tests
// needed no access setup at all. They do now: without it every case below 402s
// before reaching the behaviour it is actually about.
//
// The grant is a SUBSCRIPTION with a ZERO credit balance, which is not an
// arbitrary choice — it is the just-paid state, and it keeps the soft gate
// these tests were written to protect (see S6) as the thing being exercised.
function grantAccess() {
  db.getProfile = async () => ({ userId: 'u1', creditBalance: 0, isBypass: false });
  db.getSubscription = async () => ({
    isActive: true, inGracePeriod: false, status: 'active',
    currentPeriodStart: '2026-09-01T00:00:00Z',
    currentPeriodEnd: '2026-10-01T00:00:00Z',
  });
  db.getPeriodSpendUsd = async () => 0;
}

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  restoreDb();
  return new Promise((resolve) => server.close(resolve));
});

async function seedReq({ headers = {} } = {}) {
  return fetch(`${baseUrl}/api/projects/seed-from-probe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

// A probe row as getMostRecentProbeWithGaps would return it.
function aProbe(extra = {}) {
  return { session_id: 'probe-abc', topic: 'Photosynthesis', ...extra };
}

// S1: no JWT → 401 sign_in_required, before any probe lookup.
// CE: removing the !req.user_id check → unauthed users reach the seed path.
test('S1: no JWT → 401 sign_in_required, probe lookup not hit', async (t) => {
  let calls = 0;
  db.isEnabled = () => true;
  db.getMostRecentProbeWithGaps = async () => { calls += 1; return null; };
  t.after(restoreDb);

  const res = await seedReq(); // no X-Test-User-Id
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'sign_in_required');
  assert.equal(calls, 0, 'must not query for a probe when unauthenticated');
});

// S2: db disabled → 503 db_unavailable.
// CE: skipping isEnabled → query on a null client → 500/crash.
test('S2: db.isEnabled()=false → 503 db_unavailable', async (t) => {
  db.isEnabled = () => false;
  db.getMostRecentProbeWithGaps = async () => { throw new Error('should not be called'); };
  t.after(restoreDb);

  const res = await seedReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'db_unavailable');
});

// S3 (AC-F5): no owned probe-with-gaps → 422 no_probe_data.
// CE: returning 200/500 instead → the learner is dropped into a broken seeded
// flow instead of being told + routed to a fresh project.
test('S3: no probe-with-gaps → 422 no_probe_data', async (t) => {
  grantAccess();
  db.isEnabled = () => true;
  db.getMostRecentProbeWithGaps = async () => null;
  db.seedProjectFromProbe = async () => { throw new Error('should not seed without a probe'); };
  t.after(restoreDb);

  const res = await seedReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 422);
  assert.equal((await res.json()).error, 'no_probe_data');
});

// S4 (AC1 ownership): the probe lookup is scoped to the CALLER's user_id — a
// learner can never seed from another user's probe.
// HIGH-IMPACT. CE: passing a client-supplied id (or no user filter) → cross-user
// seeding / data leak.
test('S4: probe lookup scoped to caller user_id (ownership boundary)', async (t) => {
  let seenUserId = null;
  grantAccess();
  db.isEnabled = () => true;
  db.getMostRecentProbeWithGaps = async (userId) => { seenUserId = userId; return aProbe(); };
  db.seedProjectFromProbe = async () => ({ projectId: 'p1', sessionId: 's1', topic: 'Photosynthesis' });
  t.after(restoreDb);

  const res = await seedReq({ headers: { 'X-Test-User-Id': 'u-caller' } });
  assert.equal(res.status, 200);
  assert.equal(seenUserId, 'u-caller', 'probe must be looked up by the authenticated caller, never a foreign id');
});

// S5: success → 200 { projectId, sessionId, topic }, passing the RPC result through.
// CE: dropping topic/sessionId → the client can't deep-link into session 1.
test('S5: success → 200 with { projectId, sessionId, topic }', async (t) => {
  grantAccess();
  db.isEnabled = () => true;
  db.getMostRecentProbeWithGaps = async () => aProbe({ session_id: 'probe-xyz' });
  db.seedProjectFromProbe = async (userId, probeSessionId) => {
    assert.equal(userId, 'u1');
    assert.equal(probeSessionId, 'probe-xyz', 'the found probe id is handed to the RPC');
    return { projectId: 'proj-7', sessionId: 'sess-1', topic: 'Photosynthesis' };
  };
  t.after(restoreDb);

  const res = await seedReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { projectId: 'proj-7', sessionId: 'sess-1', topic: 'Photosynthesis' });
});

// S6 (AC-F1 soft-gate): a just-paid learner whose credit hasn't posted still
// proceeds — seeding does NOT gate on credit (session 1 runs on the payment
// signal; the hard credit check is session 2's job).
// CE: adding a credit gate here → a 402/409 that blocks the just-paid learner
// from their first session.
test('S6: 0 posted credits still proceeds (no credit gate at seeding)', async (t) => {
  // grantAccess() wires a 0-credit, non-bypass profile behind an ACTIVE
  // SUBSCRIPTION — the just-paid state. If the endpoint gated on the credit
  // balance this would 402. It must not: the access gate added 2026-09-19
  // reads the subscription, and the hard credit check is still session 2's job.
  grantAccess();
  db.isEnabled = () => true;
  db.getMostRecentProbeWithGaps = async () => aProbe();
  db.seedProjectFromProbe = async () => ({ projectId: 'p1', sessionId: 's1', topic: 'Photosynthesis' });
  t.after(restoreDb);

  const res = await seedReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 200, 'just-paid learner with unposted credit must still start session 1');
});
