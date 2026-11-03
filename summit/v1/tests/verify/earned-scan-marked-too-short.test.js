// @covers L29
//
// BUG (blast-radius on the early-end fix, Taylor ruled 2026-11-03: "wait for the save
// before counting"): when the tutor ends a scan, the too-short check counts the
// learner's transcript rows. But the ending turn's row is written in the background:
// db.recordChatExchange is fire-and-forget, so the handler's `await persist(...)`
// returns before the row lands, and the count usually misses the last answer. A scan
// exactly one answer over its minimum is then marked "too short" and never scored: the
// learner loses a report they earned, and nothing errors.
//
// The fakes in the other probe tests count synchronously, which is why none saw it.
// Here persist behaves like the real one: it resolves at once, and the row lands a
// moment later. It hands back `written`, the promise for that row.
//
// THE CONTRACT: on the turn that ends the scan, the count includes that turn.
//
// Counter-example: today's handler counts before the write lands (5 rows, minimum 5)
// and marks the scan incomplete, so both assertions go red.
//
// Run: node --test tests/verify/earned-scan-marked-too-short.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handleProbeV2Chat } = require('../../lib/probe-v2.js');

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

// Five learner rows already saved; this turn is the sixth, which clears "more than 5".
function scanOneOverTheMinimum() {
  const world = { rows: 5, setIncomplete: 0, triggered: 0 };
  const deps = {
    isValidSessionId: () => true,
    getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_active', materialId: 'm1' }),
    getPayload: async () => ({ seeds: [{ answer: 'A' }] }),
    loadProberPrompt: () => 'PROBER PROMPT',
    streamModel: async () => ({ __stream: true }),
    streamTokens: async () => ({ fullResponse: "That's everything I need.", toolDetected: true }),
    // Like the real persist: returns at once; the row lands ~20ms later.
    persist: async () => {
      const written = new Promise((ok) => setTimeout(() => { world.rows += 1; ok(); }, 20));
      return { written };
    },
    runScoringTrigger: async () => { world.triggered += 1; return { scored: true }; },
    scoringDeps: {
      countExchanges: async () => world.rows,
      setIncomplete: async () => { world.setIncomplete += 1; },
    },
    newEndId: () => 'end-1',
  };
  const req = { user_id: 'u1', body: { sessionId: 'probe-v2-session-001', messages: [{ role: 'user', content: 'my sixth answer' }] }, cookies: {}, headers: {} };
  return { world, deps, req };
}

test('a scan one answer over its minimum, ended by the tutor, goes to scoring', async () => {
  const { world, deps, req } = scanOneOverTheMinimum();
  const res = makeRes();
  await handleProbeV2Chat(req, res, deps);
  assert.ok(res._sse.some((e) => e.type === 'phase_transition' && e.to === 'scoring'),
    `expected phase_transition 'scoring'; got ${JSON.stringify(res._sse.filter((e) => e.type === 'phase_transition'))} (rows counted before the write: see header)`);
  assert.equal(world.triggered, 1, 'the scoring trigger ran');
});

test('a scan one answer over its minimum is never marked incomplete', async () => {
  const { world, deps, req } = scanOneOverTheMinimum();
  await handleProbeV2Chat(req, makeRes(), deps);
  assert.equal(world.setIncomplete, 0);
});
