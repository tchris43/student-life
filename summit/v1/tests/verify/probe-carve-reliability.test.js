// @covers L2
//
// BUG (Taylor, 2026-09-19): "the decomposer is slow, it retries, and it feels random."
// Tracing it turned up three separate things, none of which is the prompt:
//
// 1. THE PROBE CARVE NEVER RETRIES. server.js's carve loop retries on a THROWN error
//    only. When runProbeCarve DECLINES — ok:false, which is exactly the no_tool_use /
//    invalid / truncated failures — the loop does not retry it. It falls straight
//    through to the LEGACY decomposer and breaks. One attempt, then a silent downgrade
//    to a different prompt. Nothing is marked failed, so the material looks fine and
//    the professor gets a probe carved by the old agent.
//
// 2. THE MODEL IS NEVER REQUIRED TO USE THE TOOL. The project carve sends
//    tool_choice (lib/decompose-runner.js:1295). The probe carve does not, so the model
//    may answer in prose and the code bails with `no_tool_use`. Forcing the tool makes
//    that outcome unreachable at the API level.
//
// 3. A DECLINE LEAVES NO RECORD. recordGenerationFailure fires in the catch block only,
//    so a decline is a console.warn and nothing else. There is no column, no counter,
//    and no reason anywhere — which is why "how often does this actually fail" has been
//    unanswerable on the path the pilot runs on.
//
// Together those explain the symptom exactly: the retries you wait through are real,
// but they are the LEGACY carve silently taking over, and nothing records that it did.
//
// WHAT THIS FILE DOES NOT COVER (honest floor): none of this makes the model fill in
// the form correctly more often. It makes a bad draw retryable, visible, and unable to
// dodge the tool. The underlying draw quality is a prompt question and stays Scott's.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const { runDecomposeJob } = require('../../server.js');
const probeCarveLib = require('../../lib/probe-carve.js');

const CARVE = {
  depth_target: 'explain it back',
  decomposition: [{ unit_id: 'n1', label: 'One' }],
};

// The professor's side of one upload. `carveResults` is a QUEUE: one entry per attempt,
// so a test can say "decline, then succeed" and see whether the second attempt happens
// at all. That queue is the whole instrument here.
function makeIo({ carveResults = [{ ok: true, payload: CARVE }] } = {}) {
  const calls = { probe: 0, legacy: 0, tag: 0 };
  const stored = [];
  const outcomes = [];
  const queue = carveResults.slice();
  return {
    calls,
    stored,
    outcomes,
    db: {
      insertGenerationFailure: async () => true,
      markProbeMaterialFailed: async () => true,
      setProbePayload: async (materialId, owner, payload) => { stored.push({ materialId, payload }); return true; },
      publishProbeMaterial: async () => true,
      // The instrumentation this bug needs. Absent on older doubles, so the job must
      // treat it as optional.
      recordProbeCarveOutcome: async (materialId, row) => { outcomes.push({ materialId, ...row }); return true; },
    },
    probeCarve: {
      runProbeCarve: async () => {
        calls.probe += 1;
        const next = queue.length > 1 ? queue.shift() : queue[0];
        return next.ok
          ? { ...next, payload: JSON.parse(JSON.stringify(next.payload)) }
          : next;
      },
    },
    probeV2: {
      runDecomposer: async () => {
        calls.legacy += 1;
        return { principle_hierarchy: [], seeds: [], depth_target: 'legacy' };
      },
      deriveGapfinderTargetAreas: () => null,
    },
    conceptTagger: { tagAndApply: async () => { calls.tag += 1; return 0; } },
  };
}

const OPTS = (io, extra = {}) => ({
  io,
  decomposerDeps: { callModelWithTool: null, systemPrompt: '', validatePayload: () => true },
  ...extra,
});

// ── 1. A declined carve must be retried, not silently downgraded ─────────────

test('a carve that declines is RETRIED before the legacy carve is considered', async () => {
  // THE REPORTED SYMPTOM, at its root. COUNTER-EXAMPLE: this is the live behaviour —
  // server.js falls through to `runDecomposer` and `break`s on the first decline, so
  // calls.probe is 1 and calls.legacy is 1.
  const io = makeIo({
    carveResults: [
      { ok: false, reason: 'invalid' },
      { ok: true, payload: CARVE },
    ],
  });
  await runDecomposeJob('mat-r1', 'prof-a', 'CHAPTER ONE', OPTS(io));

  assert.equal(io.calls.probe, 2, 'a declined carve must get another attempt');
  assert.equal(io.calls.legacy, 0, 'and must NOT drop to the legacy carve while attempts remain');
  assert.equal(io.stored.length, 1, 'the professor must end up with the probe carve');
  assert.equal(io.stored[0].payload.depth_target, 'explain it back');
});

test('the legacy carve is still the floor once every attempt is spent', async () => {
  // The negative case. The fallback exists because a professor whose material will not
  // decompose is a dead pilot surface — retrying must not remove the floor, only delay
  // reaching it. COUNTER-EXAMPLE: a fix that retries forever, or that fails the material
  // instead of falling back, strands the upload.
  const io = makeIo({ carveResults: [{ ok: false, reason: 'invalid' }] });
  await runDecomposeJob('mat-r2', 'prof-a', 'CHAPTER ONE', OPTS(io));

  assert.ok(io.calls.probe >= 2, 'every attempt should be spent before giving up');
  assert.equal(io.calls.legacy, 1, 'and then the legacy carve still runs');
  assert.equal(io.stored.length, 1, 'the professor still gets a usable material');
});

test('a DISABLED carve goes straight to legacy without burning attempts', async () => {
  // 'disabled' and 'not_a_probe' are not failures — they are the kill switch and the
  // project path. Retrying either wastes four minutes proving a flag is off.
  // COUNTER-EXAMPLE: retrying every non-ok reason makes turning the feature off slower
  // than leaving it on.
  const io = makeIo({ carveResults: [{ ok: false, reason: 'disabled' }] });
  await runDecomposeJob('mat-r3', 'prof-a', 'CHAPTER ONE', OPTS(io));

  assert.equal(io.calls.probe, 1, 'a kill-switched carve must not be retried');
  assert.equal(io.calls.legacy, 1);
});

test('TRUNCATED IS retried — thinking length varies, so the next draw may fit', async () => {
  // REVERSED 2026-09-22, and the original belief is worth keeping visible because it
  // is the reason this failure went five weeks without a fix.
  //
  // The old assertion here said a truncated carve must NOT be retried, quoting
  // lib/probe-carve.js: "the same cap truncates identically." That reasoning is only
  // sound when output length is DETERMINISTIC. It is not. Adaptive thinking is on for
  // this carve, thinking tokens share the single max_tokens budget with the JSON, and
  // the model spends a different amount of thinking on every draw of the same input.
  //
  // The last seven real runs, from token_usage, against the 32,000 cap:
  //   23,716 (74%) · 21,889 (68%) · 21,529 (67%) · 2,921 · 32,000 (TRUNCATED) ·
  //   30,089 (94%) · 30,083 (94%)
  //
  // Same prompt, same material, same model — output length swinging across a 10,000
  // token range and landing on the ceiling roughly one draw in three. That IS the
  // "fails about 1 in 3 on identical input" symptom, and it means a retry is the
  // cheapest fix available: most truncated draws succeed on the next attempt.
  //
  // COUNTER-EXAMPLE: removing 'truncated' from PROBE_CARVE_RETRYABLE_DECLINES sends
  // the one failure that actually happens straight to the legacy carve on attempt 1.
  const io = makeIo({
    carveResults: [
      { ok: false, reason: 'truncated' },
      { ok: true, payload: CARVE },
    ],
  });
  await runDecomposeJob('mat-r4', 'prof-a', 'CHAPTER ONE', OPTS(io));

  assert.equal(io.calls.probe, 2, 'a truncated carve must get another draw');
  assert.equal(io.calls.legacy, 0, 'a successful retry must not fall back to legacy');
});

// ── 2. A decline must leave a record ────────────────────────────────────────

test('every declined attempt is recorded with its reason', async () => {
  // THE MEASUREMENT GAP. COUNTER-EXAMPLE: today a decline is one console.warn and
  // nothing else — no column, no counter — which is why "how often does the carve
  // actually fail" cannot be answered on the pilot path at all.
  const io = makeIo({
    carveResults: [
      { ok: false, reason: 'no_tool_use' },
      { ok: true, payload: CARVE },
    ],
  });
  await runDecomposeJob('mat-r5', 'prof-a', 'CHAPTER ONE', OPTS(io));

  assert.ok(io.outcomes.length >= 1, 'a decline must be recorded somewhere durable');
  const declined = io.outcomes.find((o) => o.reason === 'no_tool_use');
  assert.ok(declined, `no row carried the decline reason; got ${JSON.stringify(io.outcomes)}`);
  assert.equal(declined.materialId, 'mat-r5');
});

test('the record says whether the LEGACY carve ended up being used', async () => {
  // The silent-downgrade signal. A professor whose probe was carved by the old agent
  // should be findable, because that is a different pedagogy from the one Scott wrote.
  // COUNTER-EXAMPLE: recording only the reason, so "it fell back" and "it recovered on
  // attempt 2" look identical afterwards.
  const io = makeIo({ carveResults: [{ ok: false, reason: 'invalid' }] });
  await runDecomposeJob('mat-r6', 'prof-a', 'CHAPTER ONE', OPTS(io));

  const final = io.outcomes[io.outcomes.length - 1];
  assert.ok(final, 'nothing was recorded at all');
  assert.equal(final.usedLegacy, true, 'a silent downgrade to the legacy carve must be visible');
});

test('a clean first-attempt carve records success, not silence', async () => {
  // Without this the table only ever contains failures, and a failure RATE needs a
  // denominator. COUNTER-EXAMPLE: recording only on decline — you can count failures
  // but never divide by anything.
  const io = makeIo();
  await runDecomposeJob('mat-r7', 'prof-a', 'CHAPTER ONE', OPTS(io));

  const final = io.outcomes[io.outcomes.length - 1];
  assert.ok(final, 'a successful carve must still be recorded');
  assert.equal(final.attempts, 1);
  assert.equal(final.usedLegacy, false);
  assert.equal(final.reason, null);
});

test('missing instrumentation must not break a carve', async () => {
  // Fail-soft. An older db double, or a deploy where the migration has not run, must
  // cost the professor nothing. COUNTER-EXAMPLE: calling the helper unguarded turns a
  // missing column into a dead upload.
  const io = makeIo();
  delete io.db.recordProbeCarveOutcome;
  await runDecomposeJob('mat-r8', 'prof-a', 'CHAPTER ONE', OPTS(io));
  assert.equal(io.stored.length, 1, 'the carve must still land');
});

// ── 3. The model must not be able to dodge the tool ─────────────────────────

test('the probe carve FORCES the tool call, like the project carve does', async () => {
  // COUNTER-EXAMPLE: lib/probe-carve.js sends model / effort / cache / stream /
  // thinking / max_tokens and no tool_choice, so the model is free to answer in prose
  // and the code bails with `no_tool_use`. The project carve has forced it since
  // lib/decompose-runner.js:1295.
  let seen = null;
  await probeCarveLib.runProbeCarve('SOURCE TEXT', {
    prompt: 'PROMPT',
    logger: { log() {}, warn() {}, error() {} },
    callModelWithTool: async (_sys, _msgs, tool, options) => {
      seen = { tool, options };
      return { stop_reason: 'tool_use', content: [] };
    },
  });
  assert.ok(seen, 'the model was never called');
  assert.deepEqual(seen.options.tool_choice, { type: 'tool', name: seen.tool.name },
    'the probe carve must require the tool it is handing over');
});
