// @covers P7 L8 L27
//
// CONTRACT — the probe engine's FOURTH answer: "what may this student see of their
// result?"
//
// WHAT THE BORDER IS. GET /api/probe/v2/:sessionId/result is the only door a learner
// reads their own outcome through. It answers by phase: in progress, results delayed,
// incomplete, or the report. This file pins what crosses that door through the handler
// export the route calls, so it holds on both sides of the probe-engine move (Design
// B, rulings #111/#115).
//
// WHY IT IS SILENT-EXPENSIVE. The same session row holds the professor's report and,
// beside the closing problem, the closing problem's RUBRIC. A field that slips into
// this payload is on the learner's screen (or in their dev tools) with nothing
// erroring. And the privacy notice a resumed learner sees must be the one their own
// scan was locked to.
//
// WHAT EACH TEST PINS, in plain words:
//   * only the owner reads it (404 to anyone else — never 403, never a leak)
//   * the report payload is an ALLOWLIST: student report, scores, cards, closing
//     read, headline, project id, and the disclosure — never the professor's report
//   * scores cross on the learner's display scale; the colour status is decided on
//     the RAW score; the raw score rides only as a sort key
//   * an unprobed card stays "no score", never a number
//   * in progress with a closing problem open -> the PROBLEM only, never its rubric
//   * the disclosure sentence comes from the session's own LOCKED mode
//
// Run: node --test tests/contracts/probe-engine-result.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const probeV2 = require('../../lib/probe-v2.js');
const { toLearnerScore, rawStatus } = require('../../lib/learner-score-display.js');

function httpRes() {
  return { statusCode: null, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
}
async function read(row, { userId = 'u1', transfer } = {}) {
  const res = httpRes();
  await probeV2.handleProbeV2Result({ user_id: userId, params: { sessionId: 's1' } }, res, {
    isValidSessionId: () => true,
    getProbeResult: async () => row,
    getTransfer: async () => transfer,
  });
  return res;
}

const REPORT_ROW = () => ({
  userId: 'u1', phase: 'probe_v2_report', shareMode: 'named_gaps', projectId: 'proj-1',
  studentReport: 'STUDENT REPORT', profReport: 'PROF REPORT — NEVER TO THE LEARNER',
  principleGaps: [{ principle_id: 'p1', score: 42 }],
  gapClasses: [{ principle_id: 'p1', class: 'term' }],
  cards: [{ principle_id: 'p1', kind: 'gap', score: 42 }, { principle_id: 'p2', kind: 'unprobed', score: null }],
  transfer: { problem: 'Q', read: { did: 'x' } },
  lectureScore: 55, headline: 'You can X. You cannot yet Y.',
  scoringStartedAt: null,
});

test('only the owner reads a result (404 otherwise; 401 signed out)', async () => {
  assert.equal((await read(REPORT_ROW(), { userId: 'u2' })).statusCode, 404);
  assert.equal((await read(null)).statusCode, 404);
  assert.equal((await read(REPORT_ROW(), { userId: null })).statusCode, 401);
  // COUNTER-EXAMPLE: return 403 for another user's session and the endpoint reveals
  // that the session exists.
});

test('report: the payload is an allowlist — never the professor report', async () => {
  const res = await read(REPORT_ROW());
  assert.equal(res.statusCode, 200);
  assert.deepEqual(Object.keys(res.body), [
    'status', 'studentReport', 'principleGaps', 'gapClasses', 'cards', 'transfer',
    'lectureScore', 'headline', 'projectId', 'shareMode', 'disclosureNotice',
  ]);
  assert.equal(res.body.status, 'ready');
  assert.ok(!JSON.stringify(res.body).includes('PROF REPORT'));
  assert.equal(res.body.studentReport, 'STUDENT REPORT');
  assert.equal(res.body.projectId, 'proj-1');
  assert.deepEqual(res.body.transfer, { problem: 'Q', read: { did: 'x' } });
  // COUNTER-EXAMPLE: spread the row into the response and profReport crosses.
});

test('report: scores cross on the display scale, status decided on the RAW score', async () => {
  const res = await read(REPORT_ROW());
  const g = res.body.principleGaps[0];
  assert.equal(g.score, toLearnerScore(42));
  assert.equal(g.scoreStatus, rawStatus(42));
  assert.equal(g.scoreRank, 42, 'raw score rides only as a sort key');
  assert.equal(res.body.lectureScore, toLearnerScore(55));
  const [probed, unprobed] = res.body.cards;
  assert.equal(probed.score, toLearnerScore(42));
  assert.equal(unprobed.score, null, 'an unprobed card never turns into a number');
  assert.equal(unprobed.scoreRank, null);
  // COUNTER-EXAMPLE: derive scoreStatus from the shifted number and a bombed
  // principle paints green.
});

test('the other phases: incomplete, results delayed, in progress', async () => {
  assert.deepEqual((await read({ userId: 'u1', phase: 'probe_v2_incomplete', shareMode: 'none' })).body,
    { status: 'incomplete', shareMode: 'none', disclosureNotice: null });
  const fresh = new Date().toISOString();
  assert.equal((await read({ userId: 'u1', phase: 'probe_v2_scoring', shareMode: 'none', scoringStartedAt: fresh })).body.status, 'results_delayed');
  assert.deepEqual((await read({ userId: 'u1', phase: 'probe_v2_active', shareMode: 'none' })).body,
    { status: 'in_progress', shareMode: 'none', disclosureNotice: null });
});

test('in progress with the closing problem open: the PROBLEM only, never its rubric', async () => {
  const res = await read({ userId: 'u1', phase: 'probe_v2_active', shareMode: 'none' },
    { transfer: { problem: 'Closing Q', rubric: 'RUBRIC — ANSWER KEY', learner_answer: null } });
  assert.deepEqual(res.body, { status: 'in_progress', transferPending: true, transferProblem: 'Closing Q', shareMode: 'none', disclosureNotice: null });
  assert.ok(!JSON.stringify(res.body).includes('RUBRIC'));
  const answered = await read({ userId: 'u1', phase: 'probe_v2_active', shareMode: 'none' },
    { transfer: { problem: 'Closing Q', rubric: 'R', learner_answer: 'mine' } });
  assert.equal(answered.body.transferPending, undefined);
  // COUNTER-EXAMPLE: spread the transfer row and the rubric reaches the learner.
});

test('the disclosure sentence comes from the session LOCKED mode', async () => {
  const shared = await read({ userId: 'u1', phase: 'probe_v2_active', shareMode: 'named_gaps' });
  assert.equal(shared.body.shareMode, 'named_gaps');
  assert.equal(shared.body.disclosureNotice, probeV2.DISCLOSURE_NOTICES.named_gaps);
  assert.ok(shared.body.disclosureNotice);
  const none = await read({ userId: 'u1', phase: 'probe_v2_active' });
  assert.equal(none.body.shareMode, 'none');
  assert.equal(none.body.disclosureNotice, null);
});
