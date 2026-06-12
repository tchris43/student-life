// Unit tests for the Probe v2 close handler — the auth/owner/phase gates that
// guard the end_probe / finish-button entry into scoring (plan §3.3).
//
// The load-bearing boundary: a non-owner or wrong-phase request must be
// rejected BEFORE scoring is triggered. runScoringTrigger is injected so each
// test asserts it is (or is NOT) reached. Fake req/res — no app spawn.
//
// Run: node --test tests/unit/probe-v2-close-handler.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handleProbeV2Close } = require('../../lib/probe-v2.js');

function makeReq({ userId, body }) {
  return { user_id: userId, body };
}

function makeRes() {
  const res = {
    _status: null,
    _json: null,
    status(c) { res._status = c; return res; },
    json(b) { res._json = b; return res; },
  };
  return res;
}

// Default deps = happy path: valid id, owner u1, active session, scoring spy.
function makeDeps(overrides = {}) {
  const calls = { runScoringTrigger: [] };
  const deps = Object.assign(
    {
      isValidSessionId: () => true,
      getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_active' }),
      runScoringTrigger: async (scoringDeps, args) => { calls.runScoringTrigger.push(args); return { scored: true }; },
      scoringDeps: {},
      newEndId: () => 'end-1',
    },
    overrides,
  );
  return { deps, calls };
}

test('close: 401 when not signed in — scoring NOT triggered', async () => {
  const { deps, calls } = makeDeps();
  const res = makeRes();
  await handleProbeV2Close(makeReq({ userId: null, body: { sessionId: 's1' } }), res, deps);
  assert.equal(res._status, 401);
  assert.equal(calls.runScoringTrigger.length, 0);
});

test('close: 400 on invalid sessionId — scoring NOT triggered', async () => {
  const { deps, calls } = makeDeps({ isValidSessionId: () => false });
  const res = makeRes();
  await handleProbeV2Close(makeReq({ userId: 'u1', body: { sessionId: 'bad' } }), res, deps);
  assert.equal(res._status, 400);
  assert.equal(calls.runScoringTrigger.length, 0);
});

test('close: 404 when session not found — scoring NOT triggered', async () => {
  const { deps, calls } = makeDeps({ getSessionMeta: async () => null });
  const res = makeRes();
  await handleProbeV2Close(makeReq({ userId: 'u1', body: { sessionId: 's1' } }), res, deps);
  assert.equal(res._status, 404);
  assert.equal(calls.runScoringTrigger.length, 0);
});

test('close: 404 (no existence leak) on a cross-user session — scoring NOT triggered', async () => {
  const { deps, calls } = makeDeps({ getSessionMeta: async () => ({ userId: 'owner', phase: 'probe_v2_active' }) });
  const res = makeRes();
  await handleProbeV2Close(makeReq({ userId: 'attacker', body: { sessionId: 's1' } }), res, deps);
  assert.equal(res._status, 404); // not 403 — don't leak that the session exists
  assert.equal(calls.runScoringTrigger.length, 0);
});

test('close: 409 on wrong phase (not active) — scoring NOT triggered', async () => {
  const { deps, calls } = makeDeps({ getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_report' }) });
  const res = makeRes();
  await handleProbeV2Close(makeReq({ userId: 'u1', body: { sessionId: 's1' } }), res, deps);
  assert.equal(res._status, 409);
  assert.equal(calls.runScoringTrigger.length, 0);
});

test('close: 200 + triggers scoring for the OWNER of an ACTIVE session', async () => {
  const { deps, calls } = makeDeps();
  const res = makeRes();
  await handleProbeV2Close(makeReq({ userId: 'u1', body: { sessionId: 's1' } }), res, deps);
  assert.equal(res._status, 200);
  assert.equal(calls.runScoringTrigger.length, 1);
  // The authenticated user_id is threaded into the (owner-scoped) claim.
  assert.deepEqual(calls.runScoringTrigger[0], { sessionId: 's1', userId: 'u1', endId: 'end-1' });
});
