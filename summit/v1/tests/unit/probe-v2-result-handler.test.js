// Unit tests for the Probe v2 result handler — the student-facing firewall READ
// (plan §3.4). Owner-checked (404, no leak); returns ONLY the student report +
// a phase-based status; structurally never the prof report. Fake req/res.
//
// Run: node --test tests/unit/probe-v2-result-handler.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handleProbeV2Result } = require('../../lib/probe-v2.js');

function makeReq({ userId, sessionId }) {
  return { user_id: userId, params: { sessionId } };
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

function makeDeps(overrides = {}) {
  return Object.assign(
    {
      isValidSessionId: () => true,
      getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_report', completion: 'complete', studentReport: { s: 1 } }),
    },
    overrides,
  );
}

test('result: 401 when not signed in', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: null, sessionId: 's1' }), res, makeDeps());
  assert.equal(res._status, 401);
});

test('result: 400 on invalid sessionId', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 'bad' }), res, makeDeps({ isValidSessionId: () => false }));
  assert.equal(res._status, 400);
});

test('result: 404 when not found', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({ getProbeResult: async () => null }));
  assert.equal(res._status, 404);
});

test('result: 404 (no existence leak) for a cross-user session', async () => {
  const res = makeRes();
  await handleProbeV2Result(
    makeReq({ userId: 'attacker', sessionId: 's1' }),
    res,
    makeDeps({ getProbeResult: async () => ({ userId: 'owner', phase: 'probe_v2_report', studentReport: { s: 1 } }) }),
  );
  assert.equal(res._status, 404);
});

test('result: report phase → 200 ready + studentReport, and NEVER a prof field (firewall)', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps());
  assert.equal(res._status, 200);
  assert.equal(res._json.status, 'ready');
  assert.deepEqual(res._json.studentReport, { s: 1 });
  // FIREWALL: the response body carries no prof key whatsoever.
  assert.ok(!('profReport' in res._json));
  assert.ok(!('prof' in res._json));
});

test('result: incomplete phase → 200 incomplete (no report)', async () => {
  const res = makeRes();
  await handleProbeV2Result(
    makeReq({ userId: 'u1', sessionId: 's1' }),
    res,
    makeDeps({ getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_incomplete' }) }),
  );
  assert.equal(res._status, 200);
  assert.equal(res._json.status, 'incomplete');
});

test('result: scoring in flight → 200 results_delayed', async () => {
  const res = makeRes();
  await handleProbeV2Result(
    makeReq({ userId: 'u1', sessionId: 's1' }),
    res,
    makeDeps({ getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_scoring' }) }),
  );
  assert.equal(res._status, 200);
  assert.equal(res._json.status, 'results_delayed');
});

test('result: still active → 200 in_progress', async () => {
  const res = makeRes();
  await handleProbeV2Result(
    makeReq({ userId: 'u1', sessionId: 's1' }),
    res,
    makeDeps({ getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_active' }) }),
  );
  assert.equal(res._status, 200);
  assert.equal(res._json.status, 'in_progress');
});
