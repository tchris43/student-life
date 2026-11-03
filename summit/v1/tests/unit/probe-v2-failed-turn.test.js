// @covers S4 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for the two traces a FAILED probe turn is supposed to leave, and the
// one place it must NOT leave one. Closes the two gaps `b4a581a` left open on the
// "Probe-v2 records nothing on turn failure" row (notes/pilot_hub.md).
//
// The two defects are measured DISJOINTLY on purpose — neither fix can make the
// other's test pass, so a bad number names its own cause:
//
//   1. THE EMPTY-TURN PATH RECORDED NOTHING. A model turn that came back empty
//      (after the empty-turn retry) was refused by the persist guard and did not
//      throw, so it never reached the catch that b4a581a instrumented: no failure
//      row, no transcript row, no error code, and a learner watching a pane that
//      simply stops. Measured here by: does an empty completion now produce a
//      generation_failures row AND a transcript row AND an SSE error?
//
//   2. THE FAILURE MARKER REACHED THE SCORER. TURN_FAILED_MARKER is correct for
//      the learner's pane and for db.countProbeExchanges, but the SAME rows are
//      what the Scorer grades — so it saw an assistant turn announcing its own
//      failure, paired with a question that then repeats verbatim on retry.
//      Measured here by: does a marker row reach the Scorer's model input?
//
// Run: node --test tests/unit/probe-v2-failed-turn.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handleProbeV2Chat, runScorer } = require('../../lib/probe-v2.js');
const { TURN_FAILED_MARKER } = require('../../lib/generation-failures.js');

// ── shared fakes (mirrors probe-mode-threading.test.js harness) ───────
function makeRes() {
  const res = {
    statusCode: null, _json: null, _sse: [], ended: false,
    writeHead(c) { res.statusCode = c; return res; },
    write(chunk) { const m = /^data: (.*)\n\n$/s.exec(chunk); if (m) { try { res._sse.push(JSON.parse(m[1])); } catch (_) {} } return true; },
    end() { res.ended = true; },
    status(c) { res.statusCode = c; return res; },
    json(b) { res._json = b; return res; },
  };
  return res;
}

function makeChatDeps(overrides = {}) {
  const calls = { persist: [], failures: [] };
  const deps = Object.assign(
    {
      isValidSessionId: () => true,
      getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_active', materialId: 'm1' }),
      getPayload: async () => ({ seeds: [{ answer: 'A' }] }),
      loadProberPrompt: () => 'PROBER PROMPT',
      streamModel: async () => ({ __stream: true }),
      streamTokens: async () => ({ fullResponse: 'agent text', toolDetected: false }),
      persist: async (args) => { calls.persist.push(args); },
      runScoringTrigger: async () => ({ scored: true }),
      scoringDeps: { countExchanges: async () => 10 },   // full-length scan: above the scorer's minimum
      newEndId: () => 'end-1',
      db: {
        isEnabled: () => true,
        insertGenerationFailure: async (row) => { calls.failures.push(row); return true; },
      },
    },
    overrides,
  );
  return { deps, calls };
}

const CHAT_REQ = (body = {}) => ({
  user_id: 'u1',
  body: Object.assign({ sessionId: 'probe-v2-s1', messages: [{ role: 'user', content: 'hi' }] }, body),
});

// A stream that comes back with nothing, every time — including the empty-turn
// retry, which is the case that reaches the persist guard.
const EMPTY_STREAM = async () => ({ fullResponse: '', toolDetected: false });

// Let the fire-and-forget recorder/persist settle before asserting on them.
const settle = () => new Promise((r) => setImmediate(() => setImmediate(r)));

// ── DEFECT 1 — the empty-turn path leaves all three traces ────────────

test('an empty completion writes a generation_failures row', async () => {
  const { deps, calls } = makeChatDeps({ streamTokens: EMPTY_STREAM });
  await handleProbeV2Chat(CHAT_REQ(), makeRes(), deps);
  await settle();
  assert.equal(calls.failures.length, 1);
  assert.equal(calls.failures[0].endpoint, 'probe-v2-chat');
  assert.equal(calls.failures[0].phase, 'stream');
  // Counter-example: fails if the empty branch goes back to a bare console.error.
  // Proven by restoring that branch and watching this go red.
});

test('an empty completion writes the TURN down, so the learner question is not lost', async () => {
  const { deps, calls } = makeChatDeps({ streamTokens: EMPTY_STREAM });
  await handleProbeV2Chat(CHAT_REQ(), makeRes(), deps);
  await settle();
  assert.equal(calls.persist.length, 1);
  assert.equal(calls.persist[0].fullResponse, TURN_FAILED_MARKER);
  // Counter-example: fails if the empty branch refuses to persist at all (the
  // pre-fix behavior) — no transcript row, message ids running consecutive with
  // no gap, exactly the state that made 2026-08-18 undiagnosable.
});

test('an empty completion emits an error code the client can act on', async () => {
  const { deps } = makeChatDeps({ streamTokens: EMPTY_STREAM });
  const res = makeRes();
  await handleProbeV2Chat(CHAT_REQ(), res, deps);
  const err = res._sse.find((e) => e.type === 'error');
  assert.ok(err, 'expected an SSE error event');
  assert.equal(err.error, 'handler_failed');
  // Counter-example: fails if the branch stays silent — the pane just stops and
  // the learner has nothing to act on. `handler_failed` is the code probe.html
  // ALREADY renders; this path deliberately adds no new one.
});

test('a SILENT CLOSE (end_probe fired, no prose) is NOT treated as a failure', async () => {
  // The negative case. An empty response WITH the tool is a legitimate close, and
  // recording it as a failed turn would both lie in the failure table and write a
  // marker row into a transcript that is about to be scored.
  const { deps, calls } = makeChatDeps({
    streamTokens: async () => ({ fullResponse: '', toolDetected: true }),
    runScoringTrigger: async () => ({ scored: true }),
  });
  const res = makeRes();
  await handleProbeV2Chat(CHAT_REQ(), res, deps);
  await settle();
  assert.equal(calls.failures.length, 0);
  assert.equal(calls.persist.length, 0);
  assert.equal(res._sse.filter((e) => e.type === 'error').length, 0);
  // Counter-example: fails if the empty guard keys off emptiness alone and
  // forgets `!toolDetected` — every natural end would be logged as a failure.
});

// ── DEFECT 2 — the marker never reaches the Scorer's input ────────────

async function scorerInputFor(transcript) {
  let seen = null;
  await runScorer({ transcript, payload: { seeds: [] } }, {
    callModelWithTool: async (_sys, messages) => {
      seen = messages[0].content;
      return { content: [{ type: 'tool_use', input: { student_report: 's', prof_report: 'p' } }] };
    },
    systemPrompt: 'SCORER',
    validateReports: null,
  });
  return seen;
}

test('the failure marker is excluded from the Scorer input', async () => {
  const input = await scorerInputFor([
    { role: 'user', content: 'what is a closure?' },
    { role: 'assistant', content: TURN_FAILED_MARKER },
    { role: 'user', content: 'what is a closure?' },
    { role: 'assistant', content: 'Say more about the scope chain.' },
  ]);
  assert.ok(!input.includes(TURN_FAILED_MARKER), 'marker must not reach the Scorer');
  // Counter-example: fails if _formatTranscript maps the raw rows again —
  // proven by removing the strip and watching this go red.
});

test('the repeated question is excluded with it, so the retry does not read as no progress', async () => {
  const input = await scorerInputFor([
    { role: 'user', content: 'what is a closure?' },
    { role: 'assistant', content: TURN_FAILED_MARKER },
    { role: 'user', content: 'what is a closure?' },
    { role: 'assistant', content: 'Say more about the scope chain.' },
  ]);
  assert.equal((input.match(/what is a closure\?/g) || []).length, 1);
  // Counter-example: fails if only the assistant marker row is dropped and its
  // paired user row is left behind — the learner's question still appears twice
  // and the Scorer can read the retry as a learner failing to progress.
});

test('a real turn that merely MENTIONS the marker text is untouched (assistant-role, exact match only)', async () => {
  const spoof = `I think it said: ${TURN_FAILED_MARKER}`;
  const input = await scorerInputFor([
    { role: 'user', content: spoof },
    { role: 'assistant', content: 'Interesting — say more.' },
  ]);
  assert.ok(input.includes(spoof), 'a learner turn quoting the marker is real production');
  assert.ok(input.includes('Interesting'));
  // Counter-example: fails if the strip uses `includes` instead of an exact match
  // on an ASSISTANT row — a learner could then delete their own graded turns by
  // typing the sentence, which is the same spoof surface db.countProbeExchanges
  // reasons about at db.js:6280.
});

test('a transcript with NO failures is byte-identical to before the strip', async () => {
  const clean = [
    { role: 'user', content: 'a' },
    { role: 'assistant', content: 'b' },
  ];
  const input = await scorerInputFor(clean);
  assert.ok(input.includes('user: a\nassistant: b'));
  // Counter-example: fails if the strip drops or reorders rows on the happy path
  // — the common case must be unchanged, since every scored probe runs it.
});

// ── THE WIRING — the recorder must actually reach the database ────────
//
// The gap these pin, found by the 2026-08-28 intent-check and NOT catchable by any
// existing test: `recordGenerationFailure` reads `deps.db.insertGenerationFailure`
// and returns false when it is absent. `buildProberDeps` did not inject `db`, so
// every probe-v2 failure row -- b4a581a's and this commit's -- was silently inert
// in production. The recorder still printed its `[GENERATION-FAILURE]` console
// line, which is exactly what made it look wired.
//
// generation-failures.test.js greps the LIB files for the call, so it stayed green
// throughout. The call site was never the problem; the deps object was. These tests
// assert against the real builder rather than the source text, so a future deps
// refactor that drops `db` again goes red instead of silent.

const server = require('../../server.js');

const DEPS_REQ = { user_id: 'u1', body: {}, headers: {}, cookies: {} };

test('buildProberDeps injects the db the recorder needs', () => {
  const deps = server.buildProberDeps(DEPS_REQ);
  assert.equal(typeof deps.db, 'object');
  assert.ok(deps.db, 'deps.db must be present');
  assert.equal(typeof deps.db.insertGenerationFailure, 'function');
  // Counter-example: fails if `db` is dropped from the builder -- the exact state
  // the code shipped in until 2026-08-28. Proven by removing the key.
});

test('the recorder actually writes when handed the REAL prober deps', async () => {
  // The behavioral half. Asserting the key exists proves the shape; this proves the
  // recorder's own guard passes with it, which is the thing that was returning false.
  const { recordGenerationFailure, PHASE } = require('../../lib/generation-failures.js');
  const deps = server.buildProberDeps(DEPS_REQ);
  const rows = [];
  // The spy copies the REAL db and overrides the insert ONLY if the real one is
  // there. Synthesizing the method instead would make this test pass whether or
  // not the builder carries db, which is the exact thing under test.
  const dbCopy = Object.assign({}, deps.db);
  if (typeof (deps.db && deps.db.insertGenerationFailure) === 'function') {
    dbCopy.insertGenerationFailure = async (row) => { rows.push(row); return true; };
  }
  const spied = Object.assign({}, deps, { db: dbCopy });
  const wrote = await recordGenerationFailure(spied, {
    sessionId: 'probe-v2-s1', endpoint: 'probe-v2-chat', phase: PHASE.STREAM, error: new Error('x'),
  });
  assert.notEqual(wrote, false, 'the recorder must not short-circuit on the real deps');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].endpoint, 'probe-v2-chat');
  // Counter-example: fails if the builder stops carrying db -- the recorder's own
  // `typeof db.insertGenerationFailure !== 'function'` guard returns false and
  // nothing is written, while the console line still prints.
});
