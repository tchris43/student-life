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

// ── share state (migration 064 / spec § Consent) ──────────────────────
// AUTO-REPORT (2026-09-01). There is no share ASK any more, so `shareLevel` is no
// longer returned. `shareMode` still is: it is how the client knows whether this
// probe has a professor audience at all, and it is the only way a RESUMED learner
// (who never sees /start's disclosure) gets the disclosure sentence.
// Counter-example: dropping `...share` from the phase responses → red here.
test('result: every phase carries shareMode (the disclosure reaches resumed sessions)', async () => {
  const phases = {
    probe_v2_report: 'ready',
    probe_v2_incomplete: 'incomplete',
    probe_v2_scoring: 'results_delayed',
    probe_v2_active: 'in_progress',
  };
  for (const [phase, status] of Object.entries(phases)) {
    const res = makeRes();
    await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
      getProbeResult: async () => ({ userId: 'u1', phase, studentReport: { s: 1 }, shareMode: 'named_gaps' }),
    }));
    assert.equal(res._json.status, status);
    assert.equal(res._json.shareMode, 'named_gaps', `${phase} must carry shareMode`);
  }
});

// THE RETIRED FIELDS MUST NOT COME BACK. `shareLevel` and `hasName` existed only to
// render the removed ask -- the stored rung to show back, and whether its top rung
// should say "with your name" or "as Anonymous". Returning either now would put
// consent state on the wire that no control consumes, which is how a dead input gets
// mistaken for a live one by whoever writes the next client.
test('result: the retired share fields are absent, even when the row still holds them', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
    getProbeResult: async () => ({
      userId: 'u1', phase: 'probe_v2_report', studentReport: { s: 1 },
      shareMode: 'named_gaps', shareLevel: 'aggregate_gaps', testerName: 'Alex',
    }),
  }));
  assert.ok(!('shareLevel' in res._json), 'the retired opt-in level must not ride the payload');
  assert.ok(!('hasName' in res._json), 'nor the name boolean the removed ask needed');
});

// A probe that shares nothing must report 'none' so the client renders NO sentence.
// A learner's own project probe has no professor, and telling them their results
// went to one would be false.
test('result: a probe with no professor audience reports shareMode none', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
    getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_report', studentReport: { s: 1 }, shareMode: null }),
  }));
  assert.equal(res._json.shareMode, 'none');
  assert.equal(res._json.disclosureNotice, null, 'and no sentence to go with it');
});

// The firewall is unchanged by the share fields — re-pinned here because this is the
// commit that widened the result payload.
test('result: share fields do not smuggle prof content into the student payload', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
    getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_report', studentReport: { s: 1 }, shareMode: 'named_gaps', shareLevel: 'named_gaps' }),
  }));
  assert.ok(!('profReport' in res._json) && !('prof' in res._json));
});


// ── stranded closing problem on resume (2026-08-24) ───────────────────
// The closing problem is streamed over SSE and NEVER persisted as a message, so a
// learner who refreshes while answering it cannot have it replayed from the
// transcript. Without this signal resume drops them back into the SCAN, the close
// is silently abandoned, and the Scorer later reads "(no answer given)" for the one
// unaided problem in the whole probe.
//
// Counter-example: drop `transferPending`/`transferProblem` from the in_progress
// branch → the client has no way to tell an open close from a normal resume and
// re-enters the scan, red here.
const OPEN_CLOSE = { problem: 'Design a cache for a recursive solver.', rubric: 'Must name memoization + the key.', learner_answer: null };

test('result: in_progress with an UNANSWERED close reports it so resume can re-pose', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
    getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_active' }),
    getTransfer: async () => OPEN_CLOSE,
  }));
  assert.equal(res._json.status, 'in_progress');
  assert.equal(res._json.transferPending, true);
  assert.equal(res._json.transferProblem, 'Design a cache for a recursive solver.');
});

// FIREWALL. The same row holds the RUBRIC — what a complete answer must contain —
// which is answer-key material this endpoint must never emit. The learner has
// already read the PROBLEM (they were looking at it when they refreshed), so that
// discloses nothing new; the rubric would.
// Counter-example: spread the transfer row (`...transfer`) instead of naming
// `problem` → the rubric ships to the browser, red here.
test('result: the closing-problem re-pose NEVER carries the rubric or the answer', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
    getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_active' }),
    getTransfer: async () => OPEN_CLOSE,
  }));
  const body = JSON.stringify(res._json);
  assert.ok(!('rubric' in res._json), 'rubric must not be a field');
  assert.ok(!body.includes('memoization'), 'no rubric text may reach the client');
  assert.ok(!body.includes('learner_answer'), 'no answer field may reach the client');
});

test('result: an ANSWERED close is not re-posed (the learner already submitted)', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
    getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_active' }),
    getTransfer: async () => ({ ...OPEN_CLOSE, learner_answer: 'I would memoize on the argument tuple.' }),
  }));
  assert.equal(res._json.status, 'in_progress');
  assert.ok(!('transferPending' in res._json));
});

test('result: no close posed yet → plain in_progress', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
    getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_active' }),
    getTransfer: async () => null,
  }));
  assert.ok(!('transferPending' in res._json));
});

// FAIL-SOFT. A transfer read that throws costs the re-pose, never the result read —
// the learner lands in the scan (the pre-fix behaviour) rather than on an error.
// Counter-example: remove the try/catch around getTransfer → the handler rejects and
// the learner gets nothing at all, red here.
test('result: a THROWING transfer read still returns in_progress', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
    getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_active' }),
    getTransfer: async () => { throw new Error('db down'); },
  }));
  assert.equal(res._status, 200);
  assert.equal(res._json.status, 'in_progress');
  assert.ok(!('transferPending' in res._json));
});

// The deps entry is optional so no existing call site is forced to wire it.
test('result: works with NO getTransfer dep at all', async () => {
  const res = makeRes();
  await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
    getProbeResult: async () => ({ userId: 'u1', phase: 'probe_v2_active' }),
  }));
  assert.equal(res._json.status, 'in_progress');
});

// A FINISHED session must never re-pose. The close is only live while the scan is
// still open; once scoring has the answer (or the report exists) re-posing it would
// hand the learner a second, uncounted shot at the one unaided problem.
// Counter-example: hoist the transfer read above the switch → ready/incomplete/
// results_delayed start carrying transferPending, red here.
test('result: non-active phases never re-pose the close', async () => {
  for (const phase of ['probe_v2_report', 'probe_v2_incomplete', 'probe_v2_scoring']) {
    const res = makeRes();
    let called = false;
    await handleProbeV2Result(makeReq({ userId: 'u1', sessionId: 's1' }), res, makeDeps({
      getProbeResult: async () => ({ userId: 'u1', phase, studentReport: { s: 1 } }),
      getTransfer: async () => { called = true; return OPEN_CLOSE; },
    }));
    assert.ok(!('transferPending' in res._json), `${phase} must not re-pose`);
    assert.equal(called, false, `${phase} must not even read the transfer row`);
  }
});
