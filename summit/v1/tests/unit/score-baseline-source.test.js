// Contract test — where the score card's STARTING POINT comes from.
//
// WHY (2026-08-03). A4 must always emit `starting_point`, but on a first session with
// nothing measured it INFERS one from intake prose — its own reasoning on the live
// session said "No prior score is stored; intake evidence places them at approximately
// 10". The card rendered "62 ↑52 starting from 10", which reads as two measurements and
// a proven 52-point jump. Taylor: "these numbers feel so random and misleading to me."
//
// Two defects, one root: (1) the learner's PROBE had measured them at 14, but that lives
// on the probe session (sessions.probe_lecture_score) and getMostRecentScore only reads
// `scores`, so A4 was told there was no prior while a real measurement sat one table
// over; (2) nothing distinguished an estimated baseline from a measured one, so the UI
// did arithmetic on a guess.
//
// THE INVARIANT: baseline_source is decided by the SERVER from what it actually
// injected — never by the model — and a delta is only honest off a measured baseline.
//
// Counter-examples (must turn these red):
//   * dropping the probe fallback → test 2 reports 'estimated'
//   * letting the model supply baseline_source → tests 1-3 stop being deterministic
//   * preferring the probe over a real prior session score → test 1
//
// Run: node --test tests/unit/score-baseline-source.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app, __setMockAnthropicClient } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getSessionMeta: db.getSessionMeta,
  getSession: db.getSession,
  createScore: db.createScore,
  recordMemory: db.recordMemory,
  listProjectMemories: db.listProjectMemories,
  recordTokenUsage: db.recordTokenUsage,
  setSessionCloseState: db.setSessionCloseState,
  recordChatExchange: db.recordChatExchange,
  getMostRecentScore: db.getMostRecentScore,
  getMostRecentProbeScore: db.getMostRecentProbeScore,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

const SID = 'baseline-src-test-0001';
let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });
});
test.after(() => { restoreDb(); __setMockAnthropicClient(null); return new Promise((r) => server.close(r)); });

// Capture the prompt A4 is sent, so the injected block can be asserted directly.
let lastUserMessage = '';
function mockScorer() {
  __setMockAnthropicClient({
    messages: {
      create: async (req) => {
        try {
          const msg = req && req.messages && req.messages[0];
          lastUserMessage = typeof msg.content === 'string'
            ? msg.content
            : (msg.content || []).map((b) => b.text || '').join('');
        } catch (_) { lastUserMessage = ''; }
        return {
          content: [{
            type: 'tool_use',
            name: 'record_score',
            input: { score: 62, starting_point: 10, reasoning: 'r', gaps: 'g' },
          }],
          usage: { input_tokens: 100, output_tokens: 50 },
          model: 'claude-opus-4-7',
        };
      },
    },
  });
}

function installMocks({ priorScore = null, probeScore = null }) {
  db.isEnabled = () => true;
  db.recordTokenUsage = () => {};
  const meta = {
    sessionId: SID, userId: 'u1', phase: 'awaiting_close_response',
    pendingClose: { application_problem: 'Apply it.' },
    projectId: 'proj-1', consent: true,
  };
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({
    meta,
    messages: [{ role: 'user', content: 'teach me' }, { role: 'assistant', content: 'the problem' }],
  });
  db.createScore = async () => ({ id: 'score-1' });
  db.listProjectMemories = async () => [];
  db.recordMemory = async () => ({ memoryId: 'm1', createdAt: 't' });
  db.setSessionCloseState = async () => {};
  db.recordChatExchange = () => true;
  db.getMostRecentScore = async () => priorScore;
  db.getMostRecentProbeScore = async () => probeScore;
}

async function closeAndReadScoreEvent() {
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
    body: JSON.stringify({ sessionId: SID, messages: [{ role: 'user', content: 'my answer' }] }),
  });
  const body = await res.text();
  const line = body.split('\n').find((l) => l.startsWith('data: ') && l.includes('"type":"score"'));
  assert.ok(line, 'a score event should have been emitted');
  return JSON.parse(line.slice(6));
}

test('a stored prior SESSION score wins and reports baseline_source=prior_session', async (t) => {
  t.after(restoreDb);
  installMocks({ priorScore: 48, probeScore: 14 });
  mockScorer();

  const evt = await closeAndReadScoreEvent();
  assert.equal(evt.baseline_source, 'prior_session');
  assert.match(lastUserMessage, /STORED PRIOR SCORE/);
  assert.match(lastUserMessage, /\n48\n/);
  assert.doesNotMatch(lastUserMessage, /DIAGNOSTIC PROBE SCORE/,
    'the probe must not also be injected when a real session score exists');
});

// THE REGRESSION: this is the live case (project d18c272c) — no scored session yet, but
// the probe had measured the learner at 14 and nothing was reaching A4.
test('no session score but a PROBE score → the probe is injected, baseline_source=probe', async (t) => {
  t.after(restoreDb);
  installMocks({ priorScore: null, probeScore: 14 });
  mockScorer();

  const evt = await closeAndReadScoreEvent();
  assert.equal(evt.baseline_source, 'probe');
  assert.match(lastUserMessage, /DIAGNOSTIC PROBE SCORE/);
  assert.match(lastUserMessage, /\n14\n/);
  assert.match(lastUserMessage, /BEFORE any teaching session/,
    'the probe must be labelled as a different instrument, not as a prior session score');
});

test('nothing measured → baseline_source=estimated and NO prior block is injected', async (t) => {
  t.after(restoreDb);
  installMocks({ priorScore: null, probeScore: null });
  mockScorer();

  const evt = await closeAndReadScoreEvent();
  assert.equal(evt.baseline_source, 'estimated',
    'this is the value the card uses to refuse to draw a delta');
  assert.doesNotMatch(lastUserMessage, /STORED PRIOR SCORE/);
  assert.doesNotMatch(lastUserMessage, /DIAGNOSTIC PROBE SCORE/);
});

test('a probe-score read error degrades to estimated, never blocks the score', async (t) => {
  t.after(restoreDb);
  installMocks({ priorScore: null });
  db.getMostRecentProbeScore = async () => { throw new Error('replica lag'); };
  mockScorer();

  const evt = await closeAndReadScoreEvent();
  assert.equal(evt.baseline_source, 'estimated');
  assert.equal(evt.payload.score, 62, 'the learner still gets the score they earned');
});
