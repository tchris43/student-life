const test = require('node:test');
const assert = require('node:assert');
const probeV2 = require('../../lib/probe-v2.js');

function fakeRes() {
  const out = { code: null, body: null };
  return {
    out,
    status(c) { out.code = c; return this; },
    json(b) { out.body = b; return this; },
  };
}

const OWNER = 'u1';
const ACTIVE = { userId: OWNER, phase: 'probe_v2_active' };

function baseDeps(over = {}) {
  return {
    isValidSessionId: () => true,
    getSessionMeta: async () => ACTIVE,
    runScoringTrigger: async () => ({ scored: true }),
    scoringDeps: {},
    newEndId: () => 'end-1',
    ...over,
  };
}

test('close: with a transfer to pose, it poses and does NOT score', async () => {
  let scored = false;
  const res = fakeRes();
  await probeV2.handleProbeV2Close({ user_id: OWNER, body: { sessionId: 's1' } }, res, baseDeps({
    poseTransfer: async () => ({ problem: 'Analyse this naive Fibonacci.' }),
    runScoringTrigger: async () => { scored = true; return { scored: true }; },
  }));
  assert.strictEqual(res.out.code, 200);
  assert.strictEqual(res.out.body.status, 'transfer');
  assert.match(res.out.body.problem, /Fibonacci/);
  assert.strictEqual(scored, false, 'scoring must wait for the answer');
});

// Counter-example: this fails if a pose failure ever strands the learner instead
// of falling back. A missing column, a one-seed material, or a thrown lookup all
// arrive here as null.
test('close: pose returns null → scores immediately, exactly as before', async () => {
  let scored = false;
  const res = fakeRes();
  await probeV2.handleProbeV2Close({ user_id: OWNER, body: { sessionId: 's1' } }, res, baseDeps({
    poseTransfer: async () => null,
    runScoringTrigger: async () => { scored = true; return { scored: true }; },
  }));
  assert.strictEqual(scored, true);
  assert.strictEqual(res.out.body.status, undefined);
});

test('close: no poseTransfer dep at all (flag off) → scores, untouched path', async () => {
  let scored = false;
  const res = fakeRes();
  await probeV2.handleProbeV2Close({ user_id: OWNER, body: { sessionId: 's1' } }, res, baseDeps({
    runScoringTrigger: async () => { scored = true; return { scored: true }; },
  }));
  assert.strictEqual(scored, true);
});

test('answer: stores the learner text verbatim, then scores', async () => {
  const writes = [];
  let scored = false;
  const res = fakeRes();
  await probeV2.handleProbeV2TransferAnswer(
    { user_id: OWNER, body: { sessionId: 's1', answer: "  I'd memoise on (i, sum).  " } },
    res,
    baseDeps({
      setTransfer: async (id, patch) => { writes.push(patch); return true; },
      runScoringTrigger: async () => { scored = true; return { scored: true }; },
    }),
  );
  assert.strictEqual(res.out.code, 200);
  assert.strictEqual(scored, true);
  // Verbatim: leading/trailing whitespace included. The answer is evidence.
  assert.strictEqual(writes[0].learner_answer, "  I'd memoise on (i, sum).  ");
  assert.ok(writes[0].answered_at);
});

// "I don't know" is evidence about what the learner produces cold. Rescuing it
// would destroy exactly what the close exists to collect.
test('answer: a blank answer is still an answer — it stores and scores', async () => {
  let scored = false;
  const res = fakeRes();
  await probeV2.handleProbeV2TransferAnswer(
    { user_id: OWNER, body: { sessionId: 's1', answer: '' } },
    res,
    baseDeps({ setTransfer: async () => true, runScoringTrigger: async () => { scored = true; return { scored: true }; } }),
  );
  assert.strictEqual(scored, true);
});

test('answer: a failed store still scores (never strands the learner)', async () => {
  let scored = false;
  const res = fakeRes();
  await probeV2.handleProbeV2TransferAnswer(
    { user_id: OWNER, body: { sessionId: 's1', answer: 'x' } },
    res,
    baseDeps({ setTransfer: async () => false, runScoringTrigger: async () => { scored = true; return { scored: true }; } }),
  );
  assert.strictEqual(scored, true);
});

test('answer: another user\'s session → 404, no leak, no scoring', async () => {
  let scored = false;
  const res = fakeRes();
  await probeV2.handleProbeV2TransferAnswer(
    { user_id: 'someone-else', body: { sessionId: 's1', answer: 'x' } },
    res,
    baseDeps({ setTransfer: async () => true, runScoringTrigger: async () => { scored = true; return {}; } }),
  );
  assert.strictEqual(res.out.code, 404);
  assert.strictEqual(scored, false);
});

test('answer: signed out → 401', async () => {
  const res = fakeRes();
  await probeV2.handleProbeV2TransferAnswer({ body: { sessionId: 's1' } }, res, baseDeps({ setTransfer: async () => true }));
  assert.strictEqual(res.out.code, 401);
});

test('answer: a session already scoring → 409, not a second score', async () => {
  let scored = false;
  const res = fakeRes();
  await probeV2.handleProbeV2TransferAnswer(
    { user_id: OWNER, body: { sessionId: 's1', answer: 'x' } },
    res,
    baseDeps({
      getSessionMeta: async () => ({ userId: OWNER, phase: 'probe_v2_scoring' }),
      setTransfer: async () => true,
      runScoringTrigger: async () => { scored = true; return {}; },
    }),
  );
  assert.strictEqual(res.out.code, 409);
  assert.strictEqual(scored, false);
});

test('answer: an absurdly long answer is capped, not rejected', async () => {
  const writes = [];
  const res = fakeRes();
  await probeV2.handleProbeV2TransferAnswer(
    { user_id: OWNER, body: { sessionId: 's1', answer: 'y'.repeat(50000) } },
    res,
    baseDeps({ setTransfer: async (id, p) => { writes.push(p); return true; } }),
  );
  assert.strictEqual(writes[0].learner_answer.length, 20000);
  assert.strictEqual(res.out.code, 200);
});

// ── The closing-problem notice (2026-08-17) ──────────────────────────────────
// The Gap-Finder ended its scan with "I'm putting your map together now", and a
// problem then appeared — a false ending, reported twice by Taylor. It says that
// because nothing tells it a step exists after its last turn. The notice is
// PRECONDITION-BOUND: injected only when a close is actually armed, so materials
// without a closing problem are untouched.
const { CLOSING_PROBLEM_NOTICE } = require('../../lib/probe-v2.js');

test('the notice exists, bans the announcement, and fixes the final line', () => {
  assert.ok(CLOSING_PROBLEM_NOTICE, 'the notice must be exported to be testable');
  assert.match(CLOSING_PROBLEM_NOTICE, /do NOT announce the map/);
  assert.match(CLOSING_PROBLEM_NOTICE, /That's everything I need\./);
  // It must state the REASON (a step it cannot see), not just forbid a phrase —
  // a bare ban gets pattern-matched around; the precondition is what holds.
  assert.match(CLOSING_PROBLEM_NOTICE, /step you cannot see/);
});
