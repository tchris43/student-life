// Session Review wiring (item 7, S4 probe / S8 project), proven FREE: fake or mock model, fake or mock Jev,
// no network (Taylor 2026-11-13 14:07: "prove the wiring free"). The review runs AFTER the report is saved,
// in the background, and can never change or fail the session's scoring.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../../lib/probe/engine.js');
const { reviewAndStore } = require('../../lib/probe/session-review-run.js');
const { probeReviewInput } = require('../../lib/probe/session-review-probe.js');

const PAYLOAD = { decomposition: [{ unit_id: 'u1', label: 'Tree access', seed: { problem: 'p', answer: 'The answer is three, the second branch label.' } }] };
const ROWS = Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', content: `turn ${i}` }));

function world(runSessionReview) {
  const w = { report: null, phase: 'probe_v2_active', reviewCalls: [] };
  w.deps = {
    countExchanges: async () => ROWS.length,
    incompleteAtOrBelow: async () => 2,
    setIncomplete: async () => {},
    getPayload: async () => PAYLOAD,
    beginScoring: async () => true,
    getTranscript: async () => ROWS,
    runScorer: async () => ({ student_report: 'R', prof_report: 'P', principle_gaps: [{ principle_id: 'u1', score: 80 }], lecture_score: 80 }),
    markResultsDelayed: async () => {},
    persistReports: async (_sid, report) => { w.report = report; w.phase = 'probe_v2_report'; },
    ...(runSessionReview ? { runSessionReview: async (args) => { w.reviewCalls.push(args); return runSessionReview(args); } } : {}),
  };
  return w;
}
const flush = () => new Promise((r) => setImmediate(r));

test('given a probe is scored, when the review hook is wired, then it runs AFTER the report is saved, with the transcript and payload', async () => {
  let reportAtReview = null;
  const w = world(async () => { reportAtReview = w.report; });
  const out = await engine.runScoringTrigger(w.deps, { sessionId: 'probe-v2-1', userId: 'u', endId: 'e' });
  await flush();
  assert.equal(out.scored, true);
  assert.equal(w.reviewCalls.length, 1);
  assert.deepEqual(w.reviewCalls[0], { sessionId: 'probe-v2-1', transcript: ROWS, payload: PAYLOAD });
  assert.ok(reportAtReview, 'the report was saved before the review ran');
});

test('given the review throws, when a probe is scored, then the session is still scored and its report is unchanged', async () => {
  const w = world(async () => { throw new Error('review exploded'); });
  const out = await engine.runScoringTrigger(w.deps, { sessionId: 'probe-v2-1', userId: 'u', endId: 'e' });
  await flush();
  assert.equal(out.scored, true);
  assert.equal(w.phase, 'probe_v2_report');
  assert.equal(w.report.student, 'R');
});

test('given a slow review, when a probe is scored, then scoring returns without waiting for it', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  const w = world(() => gate);
  const out = await engine.runScoringTrigger(w.deps, { sessionId: 'probe-v2-1', userId: 'u', endId: 'e' });
  assert.equal(out.scored, true);
  release();
});

test('given SESSION_REVIEW is off (unset), when reviewAndStore runs, then no model call, no Jev call, nothing stored', async () => {
  const saved = process.env.SESSION_REVIEW; delete process.env.SESSION_REVIEW;
  try {
    const calls = [];
    const r = await reviewAndStore({ input: probeReviewInput({ sessionId: 's', transcript: ROWS, payload: PAYLOAD }), sessionId: 's' }, {
      callModelWithTool: async () => { calls.push('model'); }, jevAsk: async () => { calls.push('jev'); }, save: async () => { calls.push('save'); },
    });
    assert.equal(r, null);
    assert.deepEqual(calls, []);
  } finally { if (saved !== undefined) process.env.SESSION_REVIEW = saved; }
});

test('given SESSION_REVIEW is dark and the mock model + mock Jev, when a probe review runs end to end, then a dark review is stored (no network)', async () => {
  const savedR = process.env.SESSION_REVIEW; const savedM = process.env.TEST_MOCK_ANTHROPIC;
  process.env.SESSION_REVIEW = 'dark'; process.env.TEST_MOCK_ANTHROPIC = '1';
  try {
    const stored = [];
    const input = probeReviewInput({ sessionId: 'probe-v2-9', transcript: ROWS, payload: PAYLOAD });
    const r = await reviewAndStore({ input, sessionId: 'probe-v2-9' }, { save: async (sid, review) => { stored.push({ sid, review }); return true; } });
    assert.ok(r, 'a review came back');
    assert.equal(stored.length, 1);
    assert.equal(stored[0].sid, 'probe-v2-9');
    assert.equal(stored[0].review.visible, false);
    assert.equal(stored[0].review.moves.length, 4);              // 4 learner turns, all on u1 in the mock
    assert.ok(stored[0].review.forecast && typeof stored[0].review.forecast.score === 'number', 'the mock Jev answered');
  } finally {
    if (savedR === undefined) delete process.env.SESSION_REVIEW; else process.env.SESSION_REVIEW = savedR;
    if (savedM === undefined) delete process.env.TEST_MOCK_ANTHROPIC; else process.env.TEST_MOCK_ANTHROPIC = savedM;
  }
});

test('given the store fails, when reviewAndStore runs, then it returns null and does not throw', async () => {
  const saved = process.env.SESSION_REVIEW; process.env.SESSION_REVIEW = 'dark';
  try {
    const r = await reviewAndStore({ input: probeReviewInput({ sessionId: 's', transcript: ROWS, payload: PAYLOAD }), sessionId: 's' }, {
      callModelWithTool: async () => { throw new Error('model down'); }, jevAsk: async () => ({}),
    });
    assert.equal(r, null);
  } finally { if (saved === undefined) delete process.env.SESSION_REVIEW; else process.env.SESSION_REVIEW = saved; }
});

// ---- S8: the project path ----
const { reviewProjectSession } = require('../../lib/probe/session-review-run.js');
const MASTER = {
  decomposition: [{ unit_id: 'u1', label: 'First and rest', canonical_branch: { canonical_text: 'A list is a first element and the rest of the list.' } },
    { unit_id: 'u2', label: 'Walking', canonical_branch: { canonical_text: 'A walker moves while the original list stays put.' } }],
  curriculum: [{ session_index: 1, units: ['u1'] }, { session_index: 2, units: ['u2'] }],
};
const projectDeps = (closed, calls) => ({
  getProjectMasterGameplan: async (pid) => { calls.push(`master:${pid}`); return MASTER; },
  countClosedSessions: async ({ projectId, before }) => { calls.push(`count:${projectId}:${before}`); return closed; },
});

test('given SESSION_REVIEW is off, when a project session is scored, then the review reads nothing and calls nothing', async () => {
  const saved = process.env.SESSION_REVIEW; delete process.env.SESSION_REVIEW;
  try {
    const calls = [];
    const r = await reviewProjectSession({ sessionId: 's', meta: { projectId: 'p1', phase: 'closed' }, transcript: ROWS }, { ...projectDeps(0, calls), callModelWithTool: async () => calls.push('model') });
    assert.equal(r, null);
    assert.deepEqual(calls, []);
  } finally { if (saved !== undefined) process.env.SESSION_REVIEW = saved; }
});

test("given a project's 2nd session, when reviewed (at scoring time or later), then its place is the closed sessions created BEFORE it + 1, and the reference is that session's units", async () => {
  const saved = process.env.SESSION_REVIEW; process.env.SESSION_REVIEW = 'dark';
  try {
    const calls = []; let prompt = '';
    const deps = { ...projectDeps(1, calls), save: async () => true, jevAsk: async () => ({}),
      callModelWithTool: async (_s, m, tool) => { prompt = m[0].content; return { content: [{ type: 'tool_use', name: tool.name, input: { moves: [] } }] }; } };
    await reviewProjectSession({ sessionId: 's2', meta: { projectId: 'p1', phase: 'closed', createdAt: '2026-11-12T20:00:00Z' }, transcript: ROWS }, deps);
    assert.deepEqual(calls.filter((c) => c.startsWith('count')), ['count:p1:2026-11-12T20:00:00Z']);
    assert.ok(prompt.includes('A walker moves') && !prompt.includes('A list is a first element'), prompt.slice(0, 300));
  } finally { if (saved === undefined) delete process.env.SESSION_REVIEW; else process.env.SESSION_REVIEW = saved; }
});

test('given a session with no project, when scored, then no review runs', async () => {
  const saved = process.env.SESSION_REVIEW; process.env.SESSION_REVIEW = 'dark';
  try {
    const calls = [];
    assert.equal(await reviewProjectSession({ sessionId: 's', meta: { projectId: null }, transcript: ROWS }, projectDeps(0, calls)), null);
    assert.deepEqual(calls, []);
  } finally { if (saved === undefined) delete process.env.SESSION_REVIEW; else process.env.SESSION_REVIEW = saved; }
});
