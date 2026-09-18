// @covers S5 (seeded from risk_register.md — claim not yet confirmed by a human)
// Contract test for the A4 scoring surface: an over-long OPTIONAL field must
// never discard the score.
//
// ORIGIN — live outage 2026-08-04, session 275fbee9 (Scott, Isaiah 40). A4 emitted
// a 4,756-char `memory_summary` against its `maxLength: 4000`. Ajv rejects the whole
// tool input on any single violation, so four valid REQUIRED fields (score,
// starting_point, reasoning, gaps) were thrown away with it — three separate scoring
// events, six billed Sonnet calls, no score for the learner. `memory_summary` is not
// even in `required`: an optional field was destroying the required ones. The retry
// re-sent a byte-identical request, so attempt 2 reproduced attempt 1's error every
// time (visible in the Render logs as the same maxLength error on 1/2 and 2/2).
//
// The invariant these tests pin — the thing every future edit to SCORING_TOOL_SCHEMA
// or the retry loop must not break:
//   1. an over-long optional field is CLAMPED, and the score still lands;
//   2. a within-cap input is passed through untouched;
//   3. when a retry does happen, attempt 2 is TOLD what failed.
//
// COUNTER-EXAMPLES (what breaks each test):
//   C1/C2 — deleting the clampScoreInput call in scoreSession, or making it drop the
//           field instead of truncating.
//   C3    — clamping a field that is under its cap (silent data loss on valid input).
//   C4    — reverting `messages: scoringMessages` to `[{role:'user',content:userMessage}]`,
//           i.e. the blind retry that caused the doubled cost.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Ajv = require('ajv');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const db = require('../../db.js');
const {
  app, __setMockAnthropicClient, clampScoreInput, salvageScoreInput, SCORING_TOOL_SCHEMA,
} = require('../../server.js');

const validate = new Ajv({ allErrors: true, strict: false }).compile(SCORING_TOOL_SCHEMA);

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getSession: db.getSession,
  createScore: db.createScore,
  recordMemory: db.recordMemory,
  listProjectMemories: db.listProjectMemories,
  recordTokenUsage: db.recordTokenUsage,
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
  __setMockAnthropicClient(null);
  return new Promise((resolve) => server.close(resolve));
});

function validScore(extra = {}) {
  return {
    score: 62,
    starting_point: 45,
    reasoning: 'Learner built the argument outward from creation with two nudges.',
    gaps: 'The descending motions (mount/run/walk) did not fully arrive.',
    ...extra,
  };
}

// ---------------------------------------------------------------
// C1-C3 — clampScoreInput, pure
// ---------------------------------------------------------------

// C1: the exact live failure. 4,756-char memory_summary → clamped to the cap, and
// the result now VALIDATES (it did not before the fix).
test('C1: over-long memory_summary is clamped to the schema cap and then validates', () => {
  const long = 'x'.repeat(4756);
  const raw = validScore({ memory_summary: long });

  assert.equal(validate(raw), false, 'precondition: the raw input really is rejected');

  const clamped = clampScoreInput(raw);
  assert.equal(clamped.memory_summary.length, 4000, 'truncated to maxLength, not dropped');
  assert.equal(validate(clamped), true, 'the score survives');
});

// C2: the required fields must come through the clamp untouched — the whole point
// is that a side field cannot cost the learner their score.
test('C2: clamping preserves every required field byte-for-byte', () => {
  const raw = validScore({ memory_summary: 'y'.repeat(9000) });
  const clamped = clampScoreInput(raw);

  assert.equal(clamped.score, raw.score);
  assert.equal(clamped.starting_point, raw.starting_point);
  assert.equal(clamped.reasoning, raw.reasoning);
  assert.equal(clamped.gaps, raw.gaps);
  assert.equal(raw.memory_summary.length, 9000, 'caller object is not mutated');
});

// C3: a within-cap input is returned as-is. Guards the opposite failure — a clamp
// that quietly truncates valid data.
test('C3: within-cap input passes through unchanged (same object)', () => {
  const raw = validScore({ memory_summary: 'z'.repeat(4000) }); // exactly at the cap
  const clamped = clampScoreInput(raw);

  assert.equal(clamped, raw, 'no copy made when nothing needs clamping');
  assert.equal(validate(clamped), true);
});

// ---------------------------------------------------------------
// S1-S4 — salvageScoreInput, pure (last-resort partial score)
// ---------------------------------------------------------------

// S1: a malformed OPTIONAL field that clamping can't fix (bad enum) is dropped,
// and the four required fields survive.
// CE: deleting the salvage call in scoreSession → the whole score is discarded.
test('S1: malformed optional field is dropped, required fields survive', () => {
  const raw = validScore({ fluency_gaps: [{ term: 'sod', class: 'NOT_A_VALID_CLASS' }] });
  assert.equal(validate(raw), false, 'precondition: really invalid');

  const salvaged = salvageScoreInput(raw);
  assert.ok(salvaged, 'salvaged rather than discarded');
  assert.equal(salvaged.fluency_gaps, undefined, 'the bad optional field is gone');
  assert.equal(salvaged.score, 62);
  assert.equal(salvaged.gaps, raw.gaps);
  assert.equal(validate(salvaged), true);
});

// S2: THE LINE THAT MUST NOT MOVE — a broken REQUIRED field is never salvaged.
// A missing score/reasoning/gaps is a real A4 failure and has to stay loud.
// CE: letting salvage drop required fields → a score card with no `gaps`
// silently persists and the learner sees a half-empty report as if it were real.
test('S2: a missing REQUIRED field is NOT salvageable → null', () => {
  const broken = validScore();
  delete broken.gaps;
  assert.equal(salvageScoreInput(broken), null, 'must stay loud');

  const badType = validScore({ score: 'seventy' });
  assert.equal(salvageScoreInput(badType), null);
});

// S3: an already-valid input is returned untouched — salvage must not strip
// good optional data just because it ran.
// CE: unconditionally dropping optional fields → memory/style data lost on every score.
test('S3: already-valid input passes through with optional fields intact', () => {
  const raw = validScore({ memory_summary: 'short and fine', application_read: 'landed well' });
  const salvaged = salvageScoreInput(raw);
  assert.equal(salvaged.memory_summary, 'short and fine');
  assert.equal(salvaged.application_read, 'landed well');
});

// S4: multiple bad optional fields are all dropped (the loop terminates).
// CE: a single-pass implementation → the second bad field still fails validation.
test('S4: several bad optional fields are all dropped, loop terminates', () => {
  const raw = validScore({
    fluency_gaps: [{ term: 'sod', class: 'bogus' }],
    application_read: 12345, // wrong type
  });
  const salvaged = salvageScoreInput(raw);
  assert.ok(salvaged, 'still salvaged');
  assert.equal(salvaged.fluency_gaps, undefined);
  assert.equal(salvaged.application_read, undefined);
  assert.equal(validate(salvaged), true);
});

// ---------------------------------------------------------------
// C4-C5 — end to end through POST /api/session/score
// ---------------------------------------------------------------

function installScoreMocks(record) {
  db.isEnabled = () => true;
  db.recordTokenUsage = () => {};
  db.getSession = async () => ({
    meta: {
      sessionId: 'score-clamp-abc123', userId: 'u1', projectId: null,
      gameplan: null, consent: true,
    },
    messages: [
      { role: 'user', content: 'Who is the audience of Isaiah 40?' },
      { role: 'assistant', content: 'Judahites in Babylonian exile.' },
    ],
  });
  db.createScore = async (args) => { record.created.push(args); return { id: 'score-row-1' }; };
  db.listProjectMemories = async () => [];
  db.recordMemory = async () => ({ memoryId: 'm1', createdAt: 't' });
}

// The request object is reused across attempts (messages is a live array that the
// retry pushes onto), so a captured reference would show attempt 1 already holding
// attempt 2's messages. Snapshot per call or the retry assertions are meaningless.
function snapshot(req) {
  return { ...req, messages: (req.messages || []).map((m) => ({ ...m })) };
}

function mockAnthropic(record, inputsInOrder) {
  let call = 0;
  __setMockAnthropicClient({
    messages: {
      create: async (req) => {
        record.requests.push(snapshot(req));
        const input = inputsInOrder[Math.min(call, inputsInOrder.length - 1)];
        call += 1;
        return {
          content: [{ type: 'tool_use', id: `tu_${call}`, name: 'record_score', input }],
          usage: { input_tokens: 100, output_tokens: 50 },
          model: 'claude-sonnet-4-6',
        };
      },
    },
  });
}

async function postScore() {
  return fetch(`${baseUrl}/api/session/score`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
    body: JSON.stringify({ sessionId: 'score-clamp-abc123' }),
  });
}

// C4: THE OUTAGE, end to end. A4 returns the over-long memory_summary; the learner
// must still get a persisted score, on the FIRST attempt (no wasted retry).
test('C4: over-long memory_summary still produces a persisted score in one call', async (t) => {
  const record = { created: [], requests: [] };
  installScoreMocks(record);
  mockAnthropic(record, [validScore({ memory_summary: 'x'.repeat(4756) })]);
  t.after(restoreDb);

  const res = await postScore();
  assert.equal(res.status, 200, 'the score is returned, not scoring_invalid_output');
  assert.equal(record.created.length, 1, 'score persisted');
  assert.equal(record.created[0].scoreData.score, 62);
  assert.equal(
    record.created[0].scoreData.memory_summary.length, 4000,
    'the stored memory is clamped to the cap db.recordMemory also enforces',
  );
  assert.equal(record.requests.length, 1, 'no retry burned — attempt 1 succeeded');
});

// C5: when a retry IS needed, attempt 2 must carry the validation errors. Without
// this the retry re-sends the identical request and reproduces the same failure —
// the doubled-cost half of the 2026-08-04 outage.
test('C5: a failed attempt feeds its Ajv errors into the retry', async (t) => {
  const record = { created: [], requests: [] };
  installScoreMocks(record);
  // Attempt 1 omits a REQUIRED field (not clampable) → real Ajv failure. Attempt 2 is valid.
  const broken = validScore();
  delete broken.gaps;
  mockAnthropic(record, [broken, validScore()]);
  t.after(restoreDb);

  const res = await postScore();
  assert.equal(res.status, 200, 'the corrected retry lands');
  assert.equal(record.requests.length, 2, 'exactly two attempts');

  const retryMessages = record.requests[1].messages;
  assert.ok(retryMessages.length > 1, 'retry is not a byte-identical re-send');

  const toolResult = retryMessages
    .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
    .find((b) => b && b.type === 'tool_result');
  assert.ok(toolResult, 'retry carries a tool_result for the rejected call');
  assert.equal(toolResult.is_error, true, 'marked as a failed tool call');
  assert.match(String(toolResult.content), /gaps/, 'names the field that failed');
});

// ---------------------------------------------------------------
// D1-D3 — intent-check follow-ups (2026-08-04)
// ---------------------------------------------------------------

// D1: a degraded score must be DISTINGUISHABLE in the persisted row. Without the
// marker, a clamped card is byte-identical to a clean one and the upstream A4
// prompt defect stays invisible in production.
// CE: dropping the `_degraded` stamp → this assertion fails and prod goes quiet again.
test('D1: a clamped score persists a _degraded marker naming the field', async (t) => {
  const record = { created: [], requests: [] };
  installScoreMocks(record);
  mockAnthropic(record, [validScore({ memory_summary: 'x'.repeat(4756) })]);
  t.after(restoreDb);

  assert.equal((await postScore()).status, 200);
  const stored = record.created[0].scoreData;
  assert.ok(stored._degraded, 'row carries the degradation record');
  assert.deepEqual(stored._degraded.clamped, ['memory_summary']);
  assert.deepEqual(stored._degraded.dropped, []);
});

// D1b: a CLEAN score must stay byte-for-byte what it is today — no marker.
// CE: stamping unconditionally → every score row grows a misleading _degraded key.
test('D1b: a clean score carries NO _degraded key', async (t) => {
  const record = { created: [], requests: [] };
  installScoreMocks(record);
  mockAnthropic(record, [validScore({ memory_summary: 'short and fine' })]);
  t.after(restoreDb);

  assert.equal((await postScore()).status, 200);
  assert.equal('_degraded' in record.created[0].scoreData, false);
});

// D2: attempt 2 dying on a network error must NOT throw away a salvageable
// attempt-1 candidate. This is the "learner gets nothing" path the whole fix exists
// to close, reached through the error branch instead of the validation branch.
// CE: restoring the `return {error:'anthropic_failed'}` early-return → 500, no score.
test('D2: attempt-2 API error still salvages attempt 1', async (t) => {
  const record = { created: [], requests: [] };
  installScoreMocks(record);
  let call = 0;
  __setMockAnthropicClient({
    messages: {
      create: async (req) => {
        record.requests.push(snapshot(req));
        call += 1;
        if (call === 1) {
          return {
            content: [{
              type: 'tool_use',
              id: 'tu_1',
              name: 'record_score',
              // Unsalvageable-by-clamp but salvageable-by-drop: bad optional enum.
              input: validScore({ fluency_gaps: [{ term: 'sod', class: 'bogus' }] }),
            }],
            usage: { input_tokens: 100, output_tokens: 50 },
            model: 'claude-sonnet-4-6',
          };
        }
        throw new Error('simulated 500 from Anthropic');
      },
    },
  });
  t.after(restoreDb);

  const res = await postScore();
  assert.equal(res.status, 200, 'salvage outranks the retry error');
  assert.equal(record.created.length, 1, 'score persisted anyway');
  assert.deepEqual(record.created[0].scoreData._degraded.dropped, ['fluency_gaps']);
});

// D2b: when there is nothing to salvage, an attempt-2 API error must still fail
// loudly as anthropic_failed — salvage must not swallow a real outage.
// CE: returning 200 here → a total API failure looks like a successful score.
test('D2b: attempt-2 API error with nothing salvageable still fails', async (t) => {
  const record = { created: [], requests: [] };
  installScoreMocks(record);
  __setMockAnthropicClient({
    messages: { create: async (req) => { record.requests.push(req); throw new Error('down'); } },
  });
  t.after(restoreDb);

  const res = await postScore();
  assert.notEqual(res.status, 200, 'a real outage stays loud');
  assert.equal(record.created.length, 0, 'nothing persisted');
});

// D3: the no-tool-use path must also feed back, or attempt 2 is the blind
// byte-identical re-send that doubled cost for nothing.
// CE: reverting that branch to a bare `continue` → requests[1] equals requests[0].
test('D3: a no-tool_use attempt tells the retry to call the tool', async (t) => {
  const record = { created: [], requests: [] };
  installScoreMocks(record);
  let call = 0;
  __setMockAnthropicClient({
    messages: {
      create: async (req) => {
        record.requests.push(snapshot(req));
        call += 1;
        if (call === 1) {
          return {
            content: [{ type: 'text', text: 'Here is my assessment in prose.' }],
            usage: { input_tokens: 100, output_tokens: 50 },
            model: 'claude-sonnet-4-6',
          };
        }
        return {
          content: [{ type: 'tool_use', id: 'tu_2', name: 'record_score', input: validScore() }],
          usage: { input_tokens: 100, output_tokens: 50 },
          model: 'claude-sonnet-4-6',
        };
      },
    },
  });
  t.after(restoreDb);

  assert.equal((await postScore()).status, 200);
  assert.equal(record.requests.length, 2);
  assert.ok(
    record.requests[1].messages.length > record.requests[0].messages.length,
    'retry is not a byte-identical re-send',
  );
  assert.match(
    JSON.stringify(record.requests[1].messages), /record_score tool/,
    'the retry is told to call the tool',
  );
});
