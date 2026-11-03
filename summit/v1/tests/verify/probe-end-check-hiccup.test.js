// @covers L29
//
// BUG (intent-check on the tutor-ends-early fix, Taylor approved 2026-11-03): when the
// tutor ends a scan, the chat handler now checks "is this too short to score?" before
// telling the page anything. If that check itself fails (a database hiccup counting
// exchanges), the throw lands in the handler's catch: the learner sees "Something
// went wrong" and the page drops their answer, but the server has ALREADY saved the
// answer and the tutor's goodbye, and the scan stays open. A resend saves the answer
// twice and runs the tutor again on a history where it already said goodbye.
//
// THE CONTRACT (Taylor: "fall back to the old path"): a failed length check must not
// become a new failure. The handler carries on exactly as it did before the check
// existed: it tells the page "scoring" and fires the scoring trigger, whose own count
// decides "too short" (and whose /result poll recovers a transient failure).
//
// Counter-example: today's code (the check's throw reaches the catch) sends an SSE
// error, never sends phase_transition 'scoring', and never fires the trigger, so all
// three assertions go red.
//
// Run: node --test tests/verify/probe-end-check-hiccup.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handleProbeV2Chat } = require('../../lib/probe-v2.js');

// Fake res that captures SSE writes (same shape as tests/unit/probe-v2-prober.test.js).
function makeRes() {
  const res = {
    statusCode: null, _json: null, _sse: [], ended: false,
    writeHead(code) { res.statusCode = code; return res; },
    write(chunk) {
      const m = /^data: (.*)\n\n$/s.exec(chunk);
      if (m) { try { res._sse.push(JSON.parse(m[1])); } catch (_) { /* non-JSON */ } }
      return true;
    },
    end() { res.ended = true; },
    status(c) { res.statusCode = c; return res; },
    json(b) { res._json = b; return res; },
  };
  return res;
}

// A tutor turn that ends the scan (end_probe fired), while counting exchanges throws.
function tutorEndsWhileCountFails() {
  const calls = { runScoringTrigger: [] };
  const deps = {
    isValidSessionId: () => true,
    getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_active', materialId: 'm1' }),
    getPayload: async () => ({ seeds: [{ answer: 'A' }] }),
    loadProberPrompt: () => 'PROBER PROMPT',
    streamModel: async () => ({ __stream: true }),
    streamTokens: async () => ({ fullResponse: "That's everything I need.", toolDetected: true }),
    persist: async () => {},
    runScoringTrigger: async (sd, args) => { calls.runScoringTrigger.push(args); return { scored: false, reason: 'incomplete' }; },
    scoringDeps: {
      countExchanges: async () => { throw new Error('connection reset'); },
      setIncomplete: async () => { throw new Error('setIncomplete must not run when the count failed'); },
    },
    newEndId: () => 'end-1',
  };
  const req = { user_id: 'u1', body: { sessionId: 'probe-v2-session-001', messages: [{ role: 'user', content: 'just tell me' }] }, cookies: {}, headers: {} };
  return { deps, calls, req };
}

test('a failed length check sends the page to scoring, as before the check existed', async () => {
  const { deps, req } = tutorEndsWhileCountFails();
  const res = makeRes();
  await handleProbeV2Chat(req, res, deps);
  assert.ok(res._sse.some((e) => e.type === 'phase_transition' && e.to === 'scoring'),
    `expected phase_transition 'scoring'; got ${JSON.stringify(res._sse.filter((e) => e.type !== 'token'))}`);
});

test('a failed length check still fires the scoring trigger', async () => {
  const { deps, calls, req } = tutorEndsWhileCountFails();
  await handleProbeV2Chat(req, makeRes(), deps);
  assert.equal(calls.runScoringTrigger.length, 1);
});

test('a failed length check shows the learner no error', async () => {
  const { deps, req } = tutorEndsWhileCountFails();
  const res = makeRes();
  await handleProbeV2Chat(req, res, deps);
  assert.equal(res._sse.filter((e) => e.type === 'error').length, 0,
    `expected no SSE error; got ${JSON.stringify(res._sse.filter((e) => e.type === 'error'))}`);
});
