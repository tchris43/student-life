// @covers M2 (seeded from risk_register.md — claim not yet confirmed by a human)
// CHARACTERIZATION TEST — the Curriculum Designer is free AND ungated, on purpose.
//
// This suite does NOT assert a bug is fixed. It pins an ACCEPTED GAP so it
// cannot change without someone noticing.
//
// WHAT IS TRUE TODAY (verified in prod 2026-09-01):
// /api/chat routes a first turn on a null-master project to the Curriculum
// Designer at server.js:2978 and RETURNS. The Phase 2B paywall gate — the only
// place a credit-less user is turned away with a 402 — does not begin until
// server.js:3021. So the designer runs BEFORE anybody checks whether the
// learner can pay, and a non-bypass user holding ZERO credits is served the
// full design conversation for free.
//
// Design being free is a deliberate ruling (lib/curriculum-designer.js:949 —
// "No credit gate — design precedes teaching and consumes no credit"). Design
// being *ungated* is a separate fact, and it is the one this file pins.
//
// THE COST, measured not guessed (prod token_usage, 41 completed designs,
// non-test rows): avg $0.20, max $0.64 per completed design, against a credit
// worth $0.32. A single learner can repeat this without limit.
//
// TAYLOR RULED 2026-09-01: leave it — accept the spend as acquisition cost.
// Not fixed, not forgotten. Revisit if non-bypass signups grow: as of the
// ruling, 66 of 67 design sessions in prod were bypass accounts and exactly
// ONE was a real paying user, which is why the exposure was acceptable.
//
// COUNTER-EXAMPLE (what makes this a real test and not decoration): test 1
// FAILS the moment anyone adds a credit check above the designer dispatch, or
// moves that dispatch below the paywall gate at server.js:3021. That is the
// intended fix if the ruling is ever reversed — so this test going red is the
// signal to update the ruling here, not to "repair" the test.
//
// WHY THIS SUITE EXISTS SEPARATELY: tests/unit/paywall-gate.test.js pins
// CURRICULUM_DESIGNER_ENABLED to '0' precisely because the designer preempts
// the gate. That made this behavior invisible to the suite that would
// otherwise own it. This file is the same gate with the designer ON.
//
// Run: node --test tests/unit/design-credit-leak.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
// The whole point of this suite: designer ON, unlike paywall-gate.test.js.
// Read at server.js module load, so it must be set before require().
process.env.CURRICULUM_DESIGNER_ENABLED = '1';
// Keep the decompose gate out of the way — it can 409 before the designer
// dispatch and would mask the credit question we are actually asking.
process.env.DECOMPOSE_SPLIT_ENABLED = '0';

const db = require('../../db.js');
const curriculumDesigner = require('../../lib/curriculum-designer.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getSessionMeta: db.getSessionMeta,
  getProfile: db.getProfile,
  getProject: db.getProject,
  getProjectMasterGameplan: db.getProjectMasterGameplan,
  getProbeMaterialStatusById: db.getProbeMaterialStatusById,
  getPublishedProbeMaterialByCourse: db.getPublishedProbeMaterialByCourse,
  insertSessionStub: db.insertSessionStub,
  atomicDecrementCredit: db.atomicDecrementCredit,
  recordChatExchange: db.recordChatExchange,
};
const ORIGINAL_DESIGN_CHAT = curriculumDesigner.handleDesignChat;

function restoreAll() {
  Object.assign(db, ORIGINAL);
  curriculumDesigner.handleDesignChat = ORIGINAL_DESIGN_CHAT;
}

// `creditBalance` is the dial each test turns; everything else is scenery
// arranged so the request reaches the designer dispatch and stops there.
function installMocks(record, { creditBalance, isBypass = false }) {
  db.isEnabled = () => true;
  db.getSessionMeta = async () => null;              // null = first turn
  db.getProfile = async (userId) => ({
    userId, creditBalance, totalPaidSessions: 0, isBypass,
  });
  // Null master = "this project has no curriculum yet" = the designer's trigger.
  db.getProjectMasterGameplan = async () => null;
  // No probe opt-in and no source: skips the probe branch and the decompose
  // gate, so the designer dispatch is the next thing the request meets.
  db.getProject = async () => ({
    projectId: 'p-leak', userId: 'u-leak', stage: 'normal',
    probeOptIn: false, probeMaterialId: null, courseId: null,
    sourceFiles: [], masterGameplan: null,
    decomposeStatus: null, decomposeReason: null,
    decomposeAttempts: 0, decomposeUpdatedAt: null,
  });
  db.getProbeMaterialStatusById = async () => null;
  db.getPublishedProbeMaterialByCourse = async () => null;
  db.insertSessionStub = async (args) => { record.sessionStubs.push(args); };
  db.atomicDecrementCredit = async () => {
    record.decrements += 1;
    return { success: true, newBalance: 0 };
  };
  db.recordChatExchange = () => true;

  // Spy: record that the billable work was reached, and answer cheaply so the
  // test never makes a model call.
  curriculumDesigner.handleDesignChat = async (req, res) => {
    record.designChatCalls += 1;
    return res.status(200).json({ stubbed: 'design-chat-reached' });
  };
}

function newRecord() {
  return { designChatCalls: 0, decrements: 0, sessionStubs: [] };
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
  restoreAll();
  return new Promise((resolve) => server.close(resolve));
});

async function postProjectFirstTurn(userId) {
  return fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({
      sessionId: 'test-session-' + Math.random().toString(36).slice(2, 10),
      testerName: 'test',
      consent: false,
      projectId: 'p-leak',
      messages: [{ role: 'user', content: 'design my curriculum' }],
    }),
  });
}

// ---------------------------------------------------------------
// THE ACCEPTED GAP (Taylor ruled 2026-09-01: acquisition spend).
//
// A non-bypass learner with ZERO credits starts a project and is served
// the full design conversation — no 402, no decrement. This is the
// documented current behavior, deliberately left in place.
//
// Counter-example: fails if a credit check is added above the designer
// dispatch, or the dispatch moves below the gate at server.js:3021.
// If this goes red, the ruling changed — update the header, not the test.
// ---------------------------------------------------------------
test('accepted gap: zero-credit non-bypass user IS served the designer, free', async (t) => {
  const record = newRecord();
  installMocks(record, { creditBalance: 0, isBypass: false });
  t.after(restoreAll);

  const res = await postProjectFirstTurn('u-zero-credit');

  assert.equal(
    record.designChatCalls, 1,
    'ACCEPTED GAP: designer runs for a user with no credits (see file header)',
  );
  assert.notEqual(res.status, 402, 'the paywall gate is never reached on this path');
  assert.equal(
    record.decrements, 0,
    'design consumes no credit by ruling (curriculum-designer.js:949)',
  );
});

// ---------------------------------------------------------------
// A credited learner reaches the designer and is likewise NOT charged.
// Pins the free-by-ruling half independently of the ungated half, so a
// future change that starts CHARGING for design is caught here even if
// the gating question is settled some other way.
// ---------------------------------------------------------------
test('credited user reaches the designer, still uncharged', async (t) => {
  const record = newRecord();
  installMocks(record, { creditBalance: 5, isBypass: false });
  t.after(restoreAll);

  const res = await postProjectFirstTurn('u-has-credit');

  assert.equal(res.status, 200, 'a credited learner must be able to design');
  assert.equal(record.designChatCalls, 1, 'designer should run for a credited learner');
  assert.equal(
    record.decrements, 0,
    'design is free by ruling — charging here would reverse it silently',
  );
});

// ---------------------------------------------------------------
// Bypass users (Taylor/Scott — 66 of the 67 design sessions in prod)
// are exempt from the paywall and must stay exempt.
// ---------------------------------------------------------------
test('zero-credit BYPASS user reaches the designer', async (t) => {
  const record = newRecord();
  installMocks(record, { creditBalance: 0, isBypass: true });
  t.after(restoreAll);

  const res = await postProjectFirstTurn('u-bypass');

  assert.equal(res.status, 200, 'bypass must not be paywalled');
  assert.equal(record.designChatCalls, 1, 'designer should run for a bypass user');
  assert.equal(record.decrements, 0, 'bypass is never charged');
});
