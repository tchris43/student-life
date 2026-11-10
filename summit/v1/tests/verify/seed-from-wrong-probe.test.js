// @covers L18
//
// BUG (Taylor, 2026-09-19): reading a probe report, there is no way to turn that
// probe's gaps into a project. The endpoint that does it — POST
// /api/projects/seed-from-probe — has existed since the Seeded Session work and
// has never had a caller anywhere in the product.
//
// Wiring a button to it as-is would ship a SILENT wrong answer, which is what
// this file pins. The endpoint takes no session id: it seeds from
// `getMostRecentProbeWithGaps(user_id)` — the caller's NEWEST probe carrying a
// report. That is the right default for the post-checkout call site (there is no
// probe on screen there), and the wrong one for a button sitting underneath a
// specific report. A learner reading an older probe and clicking "create a
// project from these gaps" would get a real project, correctly built, about a
// DIFFERENT topic. Nothing errors. Nothing logs.
//
// THE CONTRACT (Taylor ruled 2026-09-19 — "yes add the session id"):
//   W1  an explicit sessionId seeds from THAT probe, not from the newest one
//   W2  the explicit id is ownership-checked against the caller, and the check is
//       what the seed runs on — a probe the caller does not own never seeds
//   W3  a sessionId that is not the caller's is refused BEFORE any seed happens,
//       and does not quietly fall back to the newest probe (the fallback is the
//       dangerous direction: it turns "not yours" into "here's a project anyway")
//   W4  no sessionId → unchanged most-recent behaviour, because success.html
//       calls it that way after checkout with no probe on screen
//
// RED BEFORE GREEN: today the handler never reads req.body, so W1 seeds the
// newest probe (expects 'probe-old', receives 'probe-new'), W2/W3 seed instead of
// refusing. W4 passes now and exists to stop the fix breaking the post-checkout
// path — a fix that made sessionId REQUIRED would go red here.
//
// NOT COVERED: the RPC's atomicity and the unique-index idempotency that makes a
// double-click yield one project — both RPC-level, same limitation documented in
// tests/unit/seed-from-probe-api.test.js. And this file says nothing about the
// probe.html button itself; that seam is pinned separately.
//
// Harness mirrors tests/unit/seed-from-probe-api.test.js: real Express app
// in-process, SUMMIT_TEST_AUTH=1 + X-Test-User-Id to skip JWT, db.* mocked by
// reassignment.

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
  getOwnedProbeWithGaps: db.getOwnedProbeWithGaps,
  seedProjectFromProbe: db.seedProjectFromProbe,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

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

const USER = 'learner-1';

function seedReq(body) {
  return fetch(`${baseUrl}/api/projects/seed-from-probe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': USER },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// The world every test below starts in: the learner has two probes with reports.
// 'probe-new' is the most recent; 'probe-old' is the one they are looking at.
function mockTwoProbes({ owned = ['probe-old', 'probe-new'] } = {}) {
  const seeded = [];
  db.isEnabled = () => true;
  // Access is a precondition since the gate landed (2026-09-19) — without it
  // every case here 402s before reaching the probe-selection behaviour it is
  // about. Granted as a subscription with zero credits, the just-paid state.
  // The gate itself is pinned in free-account-mints-projects.test.js.
  db.getProfile = async () => ({ userId: USER, creditBalance: 0, isBypass: false });
  db.getSubscription = async () => ({
    isActive: true, inGracePeriod: false, status: 'active',
    currentPeriodStart: '2026-09-01T00:00:00Z',
    currentPeriodEnd: '2026-10-01T00:00:00Z',
  });
  db.getPeriodSpendUsd = async () => 0;
  db.getMostRecentProbeWithGaps = async () => ({ session_id: 'probe-new' });
  db.getOwnedProbeWithGaps = async (userId, sessionId) => {
    if (userId !== USER) return null;               // ownership boundary
    return owned.includes(sessionId) ? { session_id: sessionId } : null;
  };
  db.seedProjectFromProbe = async (userId, sessionId) => {
    seeded.push({ userId, sessionId });
    return { projectId: 'proj-1', sessionId: 'new-session-1', topic: 'Recursion' };
  };
  return seeded;
}

// W1 — the load-bearing one. An explicit id must win over the newest probe.
// CE: dropping the req.body read → seeds 'probe-new' and this goes red.
test('W1: an explicit sessionId seeds from THAT probe, not the newest one', async (t) => {
  const seeded = mockTwoProbes();
  t.after(restoreDb);

  const res = await seedReq({ sessionId: 'probe-old' });

  assert.equal(res.status, 200);
  assert.equal(seeded.length, 1, 'exactly one seed call');
  assert.equal(
    seeded[0].sessionId, 'probe-old',
    'seeded from the probe the learner is looking at, not their newest one',
  );
});

// W2 — the explicit id is checked against the CALLER, and the checked row is what
// gets seeded. CE: passing req.body.sessionId straight to the RPC without the
// ownership read → this still passes on the happy path but W3 goes red, which is
// why both exist.
test('W2: the explicit sessionId is ownership-checked against the caller', async (t) => {
  const seen = [];
  mockTwoProbes();
  const inner = db.getOwnedProbeWithGaps;
  db.getOwnedProbeWithGaps = async (userId, sessionId) => {
    seen.push({ userId, sessionId });
    return inner(userId, sessionId);
  };
  t.after(restoreDb);

  const res = await seedReq({ sessionId: 'probe-old' });

  assert.equal(res.status, 200);
  assert.deepEqual(
    seen, [{ userId: USER, sessionId: 'probe-old' }],
    'the ownership read ran once, scoped to the authenticated caller',
  );
});

// W3 — a probe that is not the caller's is refused, and critically does NOT fall
// back to the newest probe. CE: an `|| getMostRecentProbeWithGaps(...)` fallback
// on the not-found branch → 200 + a seeded project, and this goes red.
test('W3: a sessionId the caller does not own is refused, with no seed and no fallback', async (t) => {
  const seeded = mockTwoProbes({ owned: ['probe-old', 'probe-new'] });
  t.after(restoreDb);

  const res = await seedReq({ sessionId: 'someone-elses-probe' });

  assert.equal(res.status, 422);
  assert.equal((await res.json()).error, 'no_probe_data');
  assert.deepEqual(seeded, [], 'nothing was seeded');
});

// W4 — the post-checkout call site keeps working. success.html has no probe on
// screen and calls this with no body at all.
// CE: making sessionId required (400 when absent) → this goes red.
test('W4: no sessionId → unchanged most-recent behaviour', async (t) => {
  const seeded = mockTwoProbes();
  t.after(restoreDb);

  const res = await seedReq({});

  assert.equal(res.status, 200);
  assert.equal(seeded.length, 1);
  assert.equal(seeded[0].sessionId, 'probe-new', 'fell back to the newest probe');
});

// W4b — the same path with NO body at all, which is what a bare fetch POST sends.
// Separate from W4 because `{}` and a missing body take different routes through
// express.json, and the post-checkout caller is the bare one.
test('W4b: a POST with no body at all still seeds from the newest probe', async (t) => {
  const seeded = mockTwoProbes();
  t.after(restoreDb);

  const res = await seedReq(undefined);

  assert.equal(res.status, 200);
  assert.equal(seeded.length, 1);
  assert.equal(seeded[0].sessionId, 'probe-new');
});
