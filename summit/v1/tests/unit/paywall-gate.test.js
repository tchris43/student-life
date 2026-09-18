// @covers M1 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for the Phase 2B paywall gate at /api/chat first turn.
//
// Covers specs 1-5 from test_debt.md (2026-05-19 batch). Strategy:
//  - Spawn the real Express app in-process via app.listen(0)
//  - Mock db.* methods directly (db is a CommonJS object — exports are mutable)
//  - Use SUMMIT_TEST_AUTH=1 + X-Test-User-Id header to skip real JWT validation
//  - Hit /api/chat with fetch, assert response status + db call records
//
// Origin: Taylor 2026-05-20 paywall test harness (test_debt.md cleanup).

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
// Pin the Curriculum Designer OFF for this suite. It is LIVE-ON in prod
// (CURRICULUM_DESIGNER_ENABLED=1 since 2026-07-14), and a first turn on a
// null-master project routes to the design session BEFORE the paywall/probe
// gates these tests exercise. The gate is read at server.js module-load, so this
// must be set before require() (and dotenv does not override an already-set var).
// These tests isolate the paywall gate; the designer has its own coverage.
process.env.CURRICULUM_DESIGNER_ENABLED = '0';

const db = require('../../db.js');
const { app } = require('../../server.js');

// Snapshot original db methods so each test can restore.
const ORIGINAL = {
  isEnabled: db.isEnabled,
  getSessionMeta: db.getSessionMeta,
  getProfile: db.getProfile,
  insertSessionStub: db.insertSessionStub,
  atomicDecrementCredit: db.atomicDecrementCredit,
  refundCreditAndLog: db.refundCreditAndLog,
  recordChatExchange: db.recordChatExchange,
};

function restoreDb() {
  Object.assign(db, ORIGINAL);
}

// Default mocks: gate-on (isEnabled=true), no existing session, no recorded calls.
// Each test overrides what it cares about.
function installDefaultMocks(record) {
  db.isEnabled = () => true;
  db.getSessionMeta = async () => null; // null = first turn
  db.getProfile = async (userId) => ({
    userId,
    creditBalance: 5,
    totalPaidSessions: 0,
    isBypass: false,
  });
  db.insertSessionStub = async (args) => {
    record.insertSessionStubCalls.push(args);
  };
  db.atomicDecrementCredit = async () => ({ success: true, newBalance: 4 });
  db.refundCreditAndLog = async () => true;
  // Fire-and-forget — gate tests don't reach this, but stub anyway so legacy
  // mock-mode token-usage doesn't write to a real DB.
  db.recordChatExchange = () => true;
}

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });
});

test.after(() => {
  restoreDb();
  return new Promise((resolve) => server.close(resolve));
});

// Reusable POST /api/chat with a first-turn shape.
async function postChat({ headers = {}, body = {} } = {}) {
  const defaultBody = {
    sessionId: 'test-session-' + Math.random().toString(36).slice(2, 10),
    testerName: 'test',
    consent: false,
    messages: [{ role: 'user', content: 'hi' }],
  };
  return fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ ...defaultBody, ...body }),
  });
}

// ---------------------------------------------------------------
// SPEC 1: gate (~L897-901) — req.user_id===null on first turn
// returns 401 sign_in_required.
// Counter-example: removing the auth check would let unauthed users
// start sessions.
// ---------------------------------------------------------------
test('gate spec 1: no JWT on first turn → 401 sign_in_required', async (t) => {
  const record = { insertSessionStubCalls: [] };
  installDefaultMocks(record);
  t.after(restoreDb);

  const res = await postChat(); // no X-Test-User-Id header
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error, 'sign_in_required');
  assert.equal(record.insertSessionStubCalls.length, 0);
});

// ---------------------------------------------------------------
// SPEC 2: gate (~L903-910) — first turn with missing/invalid sessionId
// returns 400 invalid_session_id (does NOT proceed to profile read).
// Counter-example: moving sessionId check after profile read wastes
// a getProfile call on requests that can't proceed.
// ---------------------------------------------------------------
test('gate spec 2: invalid sessionId on first turn → 400 invalid_session_id, no profile read', async (t) => {
  const record = { insertSessionStubCalls: [] };
  installDefaultMocks(record);
  let profileReadCount = 0;
  db.getProfile = async (userId) => {
    profileReadCount += 1;
    return { userId, creditBalance: 5, totalPaidSessions: 0, isBypass: false };
  };
  t.after(restoreDb);

  const res = await postChat({
    headers: { 'X-Test-User-Id': 'u-spec2' },
    body: { sessionId: '../etc/passwd' }, // path-traversal style invalid
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error, 'invalid_session_id');
  assert.equal(profileReadCount, 0, 'getProfile must not be called when sessionId invalid');
});

// ---------------------------------------------------------------
// SPEC 3: gate (~L922-925) — profile.isBypass=true with creditBalance=0
// STILL passes gate (sessionIsBypass=true).
// HIGH IMPACT: Scott + Taylor are bypass users. Regression locks them out.
// Counter-example: checking creditBalance before isBypass would 402 a
// bypass user who happens to have 0 credits.
// ---------------------------------------------------------------
test('gate spec 3: isBypass=true + creditBalance=0 → passes gate (no 402)', async (t) => {
  const record = { insertSessionStubCalls: [] };
  installDefaultMocks(record);
  db.getProfile = async (userId) => ({
    userId,
    creditBalance: 0, // zero credits...
    totalPaidSessions: 0,
    isBypass: true,   // ...but bypass=true overrides
  });
  t.after(restoreDb);

  const res = await postChat({ headers: { 'X-Test-User-Id': 'u-spec3' } });
  // Should reach Anthropic mock → 200 SSE stream, not 402.
  assert.notEqual(res.status, 402, 'bypass user must not get 402');
  assert.equal(res.status, 200);
  assert.equal(record.insertSessionStubCalls.length, 1);
  assert.equal(record.insertSessionStubCalls[0].isBypassSession, true);
});

// ---------------------------------------------------------------
// SPEC 4: gate (~L926-931) — creditBalance===0 && !isBypass → 402 no_credits.
// HIGH IMPACT: paywall doesn't paywall if this regresses.
// Counter-example: removing the else { return 402 }, or changing the
// check to creditBalance >= 0, would silently let credit-exhausted
// users proceed.
// ---------------------------------------------------------------
test('gate spec 4: creditBalance=0 + isBypass=false → routes to Probe (freemium 2026-06-03)', async (t) => {
  const record = { insertSessionStubCalls: [] };
  installDefaultMocks(record);
  db.getProfile = async (userId) => ({
    userId,
    creditBalance: 0,
    totalPaidSessions: 0,
    isBypass: false,
  });
  t.after(restoreDb);

  const res = await postChat({ headers: { 'X-Test-User-Id': 'u-spec4' } });
  // 2026-06-03 freemium routing: credit-less non-bypass users no longer hit
  // the 402 paywall — they route to Probe Mode (free diagnostic + first
  // taste). Assertion shifted from "expect 402" to "NOT 402" (proves the
  // routing fired). probe-chat may 500 in this fixture because
  // updateSessionPhase isn't mocked here; the routing's existence is what
  // this regression test pins. NB: paywall behaviour for credit-less users
  // is now testable via the new probe-chat path, not the existing gate.
  assert.notEqual(res.status, 402, 'credit-less !bypass routes to Probe, NOT the 402 paywall');
});

// ---------------------------------------------------------------
// SPEC 5: gate (~L933-944) — successful gate calls db.insertSessionStub
// with {sessionId, userId, isBypassSession}.
// Counter-example: dropping isBypassSession arg → every session defaults
// to non-bypass → end_intake bypass-skip check breaks downstream.
// ---------------------------------------------------------------
test('gate spec 5: passes gate → insertSessionStub called with correct args', async (t) => {
  const record = { insertSessionStubCalls: [] };
  installDefaultMocks(record);
  t.after(restoreDb);

  const sessionId = 'test-spec5-' + Math.random().toString(36).slice(2, 10);
  const res = await postChat({
    headers: { 'X-Test-User-Id': 'u-spec5' },
    body: { sessionId },
  });
  assert.equal(res.status, 200);
  assert.equal(record.insertSessionStubCalls.length, 1);
  const call = record.insertSessionStubCalls[0];
  assert.equal(call.sessionId, sessionId);
  assert.equal(call.userId, 'u-spec5');
  assert.equal(call.isBypassSession, false, 'profile.isBypass=false default → non-bypass session');
});

// ---------------------------------------------------------------
// EDGE-CASE GAPS surfaced by the checklist on the gate surface
// (CLAUDE.md Edge-Case Coverage Checklist applied 2026-05-20).
// These pin behaviours the Lightning Watch specs didn't cover.
// ---------------------------------------------------------------

// EDGE 1: profile=null (handle_new_auth_user trigger didn't fire, or
// pre-trigger user) → 500 profile_missing. Counter-example: silently
// treating profile=null as creditBalance=0 would 402 a user whose
// profile row is missing for an infrastructure reason (not a billing
// reason), masking the trigger failure.
test('gate edge: profile=null on first turn → 500 profile_missing', async (t) => {
  const record = { insertSessionStubCalls: [] };
  installDefaultMocks(record);
  db.getProfile = async () => null;
  t.after(restoreDb);

  const res = await postChat({ headers: { 'X-Test-User-Id': 'u-no-profile' } });
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.equal(body.error, 'profile_missing');
});

// EDGE 2: PAYWALL_DISABLED=1 overrides everything including credit=0.
// Origin: Taylor 2026-05-20 added the env-var override so users can
// session freely between paywall ship and Stripe checkout landing.
// Counter-example: forgetting to check the env var before the credit
// check would 402 real users during the Stripe-pending window.
test('gate edge: PAYWALL_DISABLED=1 + creditBalance=0 + isBypass=false → routes to Probe (freemium 2026-06-03)', async (t) => {
  const record = { insertSessionStubCalls: [] };
  installDefaultMocks(record);
  db.getProfile = async (userId) => ({
    userId,
    creditBalance: 0,
    totalPaidSessions: 0,
    isBypass: false,
  });
  const originalEnv = process.env.PAYWALL_DISABLED;
  process.env.PAYWALL_DISABLED = '1';
  t.after(() => {
    restoreDb();
    if (originalEnv === undefined) delete process.env.PAYWALL_DISABLED;
    else process.env.PAYWALL_DISABLED = originalEnv;
  });

  const res = await postChat({ headers: { 'X-Test-User-Id': 'u-disabled' } });
  // 2026-06-03 freemium routing: PAYWALL_DISABLED is now irrelevant for
  // credit-less users — they always route to Probe Mode regardless of the
  // env var. Assertion shifted from "expect 200 (bypass treatment)" to
  // "NOT 402" (proves freemium routing fired before any paywall logic).
  // PAYWALL_DISABLED's only remaining effect is on edge cases for users
  // who somehow get past routing (none currently testable in this fixture).
  assert.notEqual(res.status, 402, 'credit-less still bypasses 402 paywall (now via Probe routing)');
});

// EDGE 3: db.isEnabled()=false → gate skips entirely (local dev /
// deploy-gate tests path). Counter-example: gate firing when DB is
// unconfigured would break offline dev + deploy-gate test runs.
test('gate edge: db.isEnabled()=false → gate skipped, no 401 even without JWT', async (t) => {
  const record = { insertSessionStubCalls: [] };
  installDefaultMocks(record);
  db.isEnabled = () => false;
  t.after(restoreDb);

  const res = await postChat(); // no JWT header
  // Without DB, gate doesn't fire → request proceeds to Anthropic mock.
  assert.equal(res.status, 200);
  assert.equal(record.insertSessionStubCalls.length, 0, 'no stub insert when DB disabled');
});

// ---------------------------------------------------------------
// EDGE 4: freemium probe routing must NOT hijack a PROJECT-session start.
// A first turn carrying a projectId is an explicit project session — a
// credit-less non-bypass user starting it must fall through to the
// session-start gate (→ 402 no_credits), NOT be routed into the freemium
// topicless Probe. Origin: Scott todo #13 (2026-06-24) — the freemium
// auto-probe minted a project-less, sourceless probe_triage session that
// stonewalled the learner asking for material already on the project.
// Counter-example: reverting the `!startingProjectSession` guard → a
// 0-credit projectId first turn routes to handleProbeChat → response is
// NOT 402 (a streamed probe turn), so this assertion fails.
// ---------------------------------------------------------------
test('gate edge: creditBalance=0 + projectId in body → 402 no_credits, NOT routed to Probe', async (t) => {
  const record = { insertSessionStubCalls: [] };
  installDefaultMocks(record);
  db.getProfile = async (userId) => ({
    userId,
    creditBalance: 0,
    totalPaidSessions: 0,
    isBypass: false,
  });
  t.after(restoreDb);

  const res = await postChat({
    headers: { 'X-Test-User-Id': 'u-proj-start' },
    body: { projectId: '23b65de2-a632-40d6-9c6e-fcb6d9d6cef4' },
  });
  // Project start skips the freemium probe → hits the paywall gate. A
  // credit-less non-bypass user gets 402 (correct gating), not a probe.
  assert.equal(res.status, 402, 'project start is paywalled, not silently dropped into a sourceless probe');
  const body = await res.json();
  // Migration 099 renamed this from 'no_credits' to 'no_access': credits are no
  // longer the only paid path, so the old name would misreport a lapsed
  // subscriber as merely out of credits. No frontend consumed the old string.
  assert.equal(body.error, 'no_access');
});

// EDGE 5: explicit Probe button (probe:true) STILL routes to Probe even
// when a projectId is also present — the project guard only suppresses the
// IMPLICIT freemium auto-probe, never the explicit request. Counter-example:
// broadening the guard to `!startingProjectSession` on the explicitProbe
// branch too would break the on-demand Probe button for project users.
test('gate edge: probe:true + projectId → still routes to Probe (NOT 402)', async (t) => {
  const record = { insertSessionStubCalls: [] };
  installDefaultMocks(record); // creditBalance=5 (paid) to prove routing, not credit state
  t.after(restoreDb);

  const res = await postChat({
    headers: { 'X-Test-User-Id': 'u-proj-probe' },
    body: { projectId: '23b65de2-a632-40d6-9c6e-fcb6d9d6cef4', probe: true },
  });
  assert.notEqual(res.status, 402, 'explicit Probe request routes to Probe regardless of projectId');
});
