// The Jev door (lib/jev.js): the one place Summit asks TypeSafe's Jev typed questions.
// Rulings #152 (what Jev may receive) and #153 (the interface; fail loud, no stand-in).
// Every test drives a fake transport or the mock, so none of them proves the real
// TypeSafe side (ruling #60) — that needs an opt-in live call.
//
// Run: node --test tests/unit/jev-door.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { jevAsk, JevUnavailableError, __setJevTransport } = require('../../lib/jev.js');

const QUESTIONS = {
  committed: { type: 'noul', instructions: 'Has the candidate committed to an answer?' },
  intent: { type: 'choice', instructions: 'What is the candidate doing?', criteria: { move_on: 'Wants to move on.', other: 'Anything else.' } },
  rung: { type: 'score', instructions: 'How good is the best approach?', criteria: ['Wrong', 'Too slow', 'Tight'] },
};
const INPUT = {
  stage: 'approach',
  history: [{ role: 'interviewer', text: 'How would you start?' }, { role: 'student', text: 'Two nested loops.' }],
  problem: { statement: 'Find a pair summing to k.', constraints: ['n <= 1e5'] },
  code: 'def f(a, k): pass',
};
const GOOD_ANSWERS = {
  committed: { type: 'noul', noul: 0.8 },
  intent: { type: 'choice', choice: 'other', probabilities: { move_on: 0.1, other: 0.9 } },
  rung: { type: 'score', score: 1 },
};

// A fake fetch that records each request body and replies with the next response.
function fakeFetch(responses) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    return { ok: r.status === 200, status: r.status, text: async () => JSON.stringify(r.body) };
  };
  return { fetch, calls };
}

function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] == null) delete process.env[k]; else process.env[k] = vars[k]; }
  return Promise.resolve().then(fn).finally(() => {
    for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    __setJevTransport(null);
  });
}

test('given the mock, then typed answers come back in Jev\'s format', () => withEnv({ TEST_MOCK_ANTHROPIC: '1', TYPESAFE_API_KEY: null }, async () => {
  const a = await jevAsk(QUESTIONS, INPUT);
  assert.deepStrictEqual(Object.keys(a).sort(), ['committed', 'intent', 'rung']);
  assert.strictEqual(a.committed.type, 'noul');
  assert.ok(a.committed.noul >= 0 && a.committed.noul <= 1);
  assert.strictEqual(a.intent.type, 'choice');
  assert.ok(['move_on', 'other'].includes(a.intent.choice));
  assert.strictEqual(a.rung.type, 'score');
  assert.strictEqual(typeof a.rung.score, 'number');
}));

test('given Jev times out, then the turn fails loud, never a silent Claude fallback', () => withEnv({ TEST_MOCK_ANTHROPIC: null, TYPESAFE_API_KEY: 'k' }, async () => {
  let calls = 0;
  const hang = (url, init) => { calls++; return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))); };
  __setJevTransport({ fetch: hang, timeoutMs: 20 });
  await assert.rejects(jevAsk(QUESTIONS, INPUT), (e) => e instanceof JevUnavailableError && e.reason === 'timeout');
  assert.strictEqual(calls, 1, 'a timeout is not retried: a second wait doubles the stall on a live turn');
}));

test('given a caller adds a user id or name, then only stage, history, problem and code reach Jev', () => withEnv({ TEST_MOCK_ANTHROPIC: null, TYPESAFE_API_KEY: 'k' }, async () => {
  const f = fakeFetch([{ status: 200, body: { answers: GOOD_ANSWERS } }]);
  __setJevTransport({ fetch: f.fetch });
  await jevAsk(QUESTIONS, { ...INPUT, userId: 'u-123', sessionId: 's-1', email: 'a@example.edu', name: 'Ada' });
  assert.deepStrictEqual(Object.keys(f.calls[0].state).sort(), ['code', 'history', 'problem', 'stage']);
  assert.ok(!JSON.stringify(f.calls[0]).includes('u-123'));
}));

test('given Jev answers in a shape that does not match the question, then it fails loud', () => withEnv({ TEST_MOCK_ANTHROPIC: null, TYPESAFE_API_KEY: 'k' }, async () => {
  const bad = { ...GOOD_ANSWERS, committed: { type: 'noul', probability: 0.8 } };   // renamed field
  __setJevTransport({ fetch: fakeFetch([{ status: 200, body: { answers: bad } }]).fetch });
  await assert.rejects(jevAsk(QUESTIONS, INPUT), (e) => e instanceof JevUnavailableError && e.reason === 'bad_shape');
}));

test('given an answer is missing, then it fails loud rather than leaving the judgment blank', () => withEnv({ TEST_MOCK_ANTHROPIC: null, TYPESAFE_API_KEY: 'k' }, async () => {
  const { rung, ...missingRung } = GOOD_ANSWERS;
  __setJevTransport({ fetch: fakeFetch([{ status: 200, body: { answers: missingRung } }]).fetch });
  await assert.rejects(jevAsk(QUESTIONS, INPUT), (e) => e instanceof JevUnavailableError && e.reason === 'bad_shape');
}));

test('given no TYPESAFE_API_KEY outside mock mode, then it fails loud without calling out', () => withEnv({ TEST_MOCK_ANTHROPIC: null, TYPESAFE_API_KEY: null }, async () => {
  const f = fakeFetch([{ status: 200, body: { answers: GOOD_ANSWERS } }]);
  __setJevTransport({ fetch: f.fetch });
  await assert.rejects(jevAsk(QUESTIONS, INPUT), (e) => e instanceof JevUnavailableError && e.reason === 'no_key');
  assert.strictEqual(f.calls.length, 0);
}));

test('given a rate limit then success, then it asks once more and returns the answers', () => withEnv({ TEST_MOCK_ANTHROPIC: null, TYPESAFE_API_KEY: 'k' }, async () => {
  const f = fakeFetch([{ status: 429, body: { error: 'slow down' } }, { status: 200, body: { answers: GOOD_ANSWERS } }]);
  __setJevTransport({ fetch: f.fetch, retryDelayMs: 0 });
  const a = await jevAsk(QUESTIONS, INPUT);
  assert.strictEqual(f.calls.length, 2);
  assert.deepStrictEqual(a, GOOD_ANSWERS);
}));

test('given a 400 from Jev, then it is not retried and fails loud', () => withEnv({ TEST_MOCK_ANTHROPIC: null, TYPESAFE_API_KEY: 'k' }, async () => {
  const f = fakeFetch([{ status: 400, body: { error: 'bad question' } }]);
  __setJevTransport({ fetch: f.fetch, retryDelayMs: 0 });
  await assert.rejects(jevAsk(QUESTIONS, INPUT), (e) => e instanceof JevUnavailableError && e.reason === 'http_400');
  assert.strictEqual(f.calls.length, 1);
}));

test('the gateway is the door: ai-gateway exports the same jevAsk', () => {
  const gateway = require('../../lib/ai-gateway.js');
  assert.strictEqual(gateway.jevAsk, jevAsk);
});

// ── #378: the scorer pins its model and records every answer ─────────────────
// Counter-example: ignore opts.model and send JEV_MODEL (the scorer would drift to jev-latest).
test('given opts.model, then that model is sent and the record names it with the reply id', () => withEnv({ TEST_MOCK_ANTHROPIC: null, TYPESAFE_API_KEY: 'k' }, async () => {
  const f = fakeFetch([{ status: 200, body: { answers: GOOD_ANSWERS, model: 'jev-1.13.0', request_id: 'req-9' } }]);
  __setJevTransport({ fetch: f.fetch });
  const records = [];
  await jevAsk(QUESTIONS, INPUT, { model: 'jev-1.13.0', record: (r) => records.push(r) });
  assert.strictEqual(f.calls[0].model, 'jev-1.13.0');
  assert.strictEqual(records.length, 1);
  assert.deepStrictEqual([records[0].model, records[0].modelReported, records[0].requestId], ['jev-1.13.0', 'jev-1.13.0', 'req-9']);
  assert.deepStrictEqual(records[0].answers, GOOD_ANSWERS);
}));

// Counter-example: let a record() throw escape — a logging bug would fail a learner's turn.
test('given record() throws, then the answers still come back', () => withEnv({ TEST_MOCK_ANTHROPIC: null, TYPESAFE_API_KEY: 'k' }, async () => {
  const f = fakeFetch([{ status: 200, body: { answers: GOOD_ANSWERS } }]);
  __setJevTransport({ fetch: f.fetch });
  const err = console.error; console.error = () => {};
  try {
    const a = await jevAsk(QUESTIONS, INPUT, { record: () => { throw new Error('disk full'); } });
    assert.deepStrictEqual(a, GOOD_ANSWERS);
  } finally { console.error = err; }
}));
