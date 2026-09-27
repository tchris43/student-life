// Contract test for the Curriculum Designer's stream idle watchdog.
//
// WHY THIS EXISTS. lib/curriculum-designer.js runs the same Opus-5 carve as the headless
// Decomposer, and until 2026-09-15 it ran that carve with NO idle timer at all —
// unbounded the way decompose-runner.js was before 2026-09-04. The headless path gets its
// watchdog for free from callModelWithTool's `streamEvent` emitter (server.js ~L1761);
// this path drains toReadableStream()/getReader() instead, so it needed its own timer and
// therefore its own test. Diagnosis: notes/specs/decompose_dense_source_timeout_spec.md,
// "CORRECTION 2".
//
// The three things this file pins, each of which has a way of being written so it does
// nothing:
//
//   1. A stream that goes quiet is ABORTED AND THROWS. Aborting alone is not enough on
//      this path: the SDK's iterator swallows an abort and closes the ReadableStream
//      cleanly, so a watchdog that only aborted would hand the caller a normal-looking
//      end-of-stream carrying a half-accumulated tool input.
//   2. A slow but LIVE stream is never cut short. Every chunk re-arms.
//   3. Both call sites read ONE configured value. Two timers that drift apart is the bug
//      the fix exists to prevent, not to create.
//
// These are mock-level assertions: they verify the WIRING and the timer arithmetic. They
// cannot prove how long a real Opus-5 carve actually goes quiet for — the one measurement
// that exists (117,496ms, a successful Isaiah 53 carve, 2026-09-11) is the honest floor
// under the 180s default, and it came from a live run, not from here.
//
// Run: node --test tests/unit/curriculum-designer-stream-watchdog.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const designer = require('../../lib/curriculum-designer.js');
const { StreamIdleTimeoutError } = designer;
const { openTurn } = require('../../lib/model-stream.js');

// SINCE 2026-09-26 the watchdog lives inside the model-stream border (ruling #58): the
// designer arms it where it OPENS the turn (streamModel's `idleTimeoutMs`) and drains
// the turn afterwards. This adapter reproduces that pairing so the tests below keep
// exercising the same behavior end to end — border timer + designer cost/margin rules.
function streamWithToolDetection(stream, res, toolName, usageMeta = null, options = {}) {
  const idleMs = options.idleTimeoutMs;
  const turn = openTurn(stream, { idleMs, label: usageMeta && usageMeta.endpoint });
  const meta = idleMs ? { ...(usageMeta || {}), idleBudgetMs: idleMs } : usageMeta;
  return designer.streamWithToolDetection(turn, res, toolName, meta);
}

const TOOL_NAME = 'decompose_source';

// A `res` double. streamWithToolDetection only ever writes SSE frames to it.
function makeRes() {
  const frames = [];
  return {
    frames,
    write(chunk) { frames.push(chunk); return true; },
    writableEnded: false,
  };
}

// An SDK-`Stream`-shaped double: the only surface the helper touches is
// toReadableStream() and (on abort) .controller. `events` are enqueued on the schedule
// given, then the stream either closes or goes silent forever.
//
// Deliberately built on a real ReadableStream rather than a fake reader, because the
// behavior under test is the interaction between a pending read() and a timer — and a
// hand-rolled reader is exactly where that interaction gets assumed instead of exercised.
function makeStream({ events = [], gapMs = 5, stallAfter = false }) {
  let aborted = false;
  let closed = false;
  const controller = { abort() { aborted = true; } };
  const readable = new ReadableStream({
    async start(ctrl) {
      for (const evt of events) {
        await new Promise((r) => setTimeout(r, gapMs));
        if (aborted) return;
        ctrl.enqueue(new TextEncoder().encode(`${JSON.stringify(evt)}\n`));
      }
      if (stallAfter) return; // never close — THE STALL
      closed = true;
      ctrl.close();
    },
  });
  return {
    controller,
    toReadableStream: () => readable,
    wasAborted: () => aborted,
    wasClosed: () => closed,
  };
}

// The content-bearing frames of a forced-tool carve turn, in SDK shape.
const CARVE_EVENTS = [
  { type: 'message_start', message: { model: 'claude-opus-5', usage: { input_tokens: 5 } } },
  { type: 'content_block_start', content_block: { type: 'tool_use', name: TOOL_NAME } },
  { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{"ok":' } },
  { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: 'true}' } },
  { type: 'content_block_stop' },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 7 } },
];

test('a stream that goes silent mid-carve throws StreamIdleTimeoutError', async () => {
  // Three frames arrive, then nothing, ever. The idle budget is 60ms against a 5ms
  // inter-frame gap, so the only thing that can fire the timer is the silence.
  const stream = makeStream({ events: CARVE_EVENTS.slice(0, 3), gapMs: 5, stallAfter: true });
  const res = makeRes();

  await assert.rejects(
    streamWithToolDetection(stream, res, TOOL_NAME, { endpoint: 'architect-decompose' }, { idleTimeoutMs: 60 }),
    (err) => {
      assert.ok(err instanceof StreamIdleTimeoutError, `got ${err && err.name}`);
      assert.equal(err.idleMs, 60);
      // THE DIAGNOSTICS ARE THE POINT, not decoration. 301-316s of clustered
      // `model_ms` is what proved the headless watchdog was cutting off live
      // generations, and it only proved it once streamed-ms was separable from the
      // idle window. An event count of 3 with real streamed time says "died
      // mid-generation"; 0 events says "the connection never opened".
      assert.equal(err.events, 3, 'must report how many frames arrived before the silence');
      assert.ok(err.streamedMs >= 0, 'streamedMs must be the time spent STREAMING, not total');
      assert.ok(err.streamedMs < 60, 'streamedMs must exclude the idle window it waited out');
      return true;
    },
  );

  // COUNTER-EXAMPLE, RUN 2026-09-15: delete the `reject(new StreamIdleTimeoutError(...))`
  // and keep only the two abort calls — the shape a "just cancel the request" fix takes.
  // This test then FAILS with "Missing expected rejection": the helper RESOLVES, handing
  // back { toolDetected: true, toolInputParsed: null, stopReason: null }, which
  // classifyDesignTurn reads as a model failure. Verified by making that edit and
  // watching the assertion go red, then restoring it.
});

test('the underlying request is actually cancelled, not just abandoned', async () => {
  // An abandoned Opus turn keeps generating and keeps billing. The timer firing is
  // worthless if it does not stop the call.
  const stream = makeStream({ events: CARVE_EVENTS.slice(0, 2), gapMs: 5, stallAfter: true });
  const res = makeRes();

  await assert.rejects(
    streamWithToolDetection(stream, res, TOOL_NAME, null, { idleTimeoutMs: 60 }),
    StreamIdleTimeoutError,
  );
  assert.equal(stream.wasAborted(), true, 'controller.abort() must fire — otherwise the carve bills on');

  // COUNTER-EXAMPLE, RUN 2026-09-15: remove the `anthropicStream.controller.abort()` line
  // and this assertion goes red (wasAborted() stays false) while the test above still
  // passes — which is why the two are separate tests. Restored after watching it fail.
});

test('a slow but LIVE stream is never cut short — every chunk re-arms the watchdog', async () => {
  // Six frames at 10ms against a 45ms idle budget: total elapsed time far exceeds the
  // budget, but there is never 45ms of silence. This is the healthy long carve — 187.9s
  // of model time on the real Isaiah 53 run — and it must survive.
  const stream = makeStream({ events: CARVE_EVENTS, gapMs: 10 });
  const res = makeRes();

  const result = await streamWithToolDetection(
    stream, res, TOOL_NAME, { endpoint: 'architect-decompose' }, { idleTimeoutMs: 45 },
  );

  assert.equal(stream.wasAborted(), false, 'a stream that keeps talking must never be aborted');
  assert.equal(result.toolDetected, true);
  assert.deepEqual(result.toolInputParsed, { ok: true });
  assert.equal(result.stopReason, 'tool_use');

  // COUNTER-EXAMPLE, RUN 2026-09-15: arm the timer ONCE outside readNextChunk (an
  // overall deadline rather than an idle one) instead of per-read. This test then fails
  // with a StreamIdleTimeoutError at ~45ms — which at production values means aborting
  // every carve that runs longer than the budget, i.e. all of them. Restored after
  // watching it fail.
});

test('no idleTimeoutMs leaves the old unwatched behavior exactly as it was', async () => {
  // The re-commit call site (~L1601) and every future caller pass no options at all.
  // A watchdog that armed itself by default would change a path nobody asked to change.
  const stream = makeStream({ events: CARVE_EVENTS, gapMs: 1 });
  const res = makeRes();

  const result = await streamWithToolDetection(stream, res, TOOL_NAME);

  assert.equal(result.toolDetected, true);
  assert.deepEqual(result.toolInputParsed, { ok: true });
  assert.equal(stream.wasAborted(), false);

  // COUNTER-EXAMPLE: make the watchdog unconditional (default idleMs to the runner's
  // value) and the intake/propose turns start paying for a timer sized by carve
  // evidence — see the AUDIT at the decompose call site for why that rationale does
  // not transfer.
});

test('a frame that cannot be parsed still counts as liveness', async () => {
  // A decode/parse failure proves the stream is ALIVE. Stamping liveness only on
  // successfully-parsed frames would abort a working call over a malformed one.
  const garbage = { type: 'unknown_future_event', payload: 'x'.repeat(10) };
  const stream = makeStream({
    events: [garbage, garbage, garbage, ...CARVE_EVENTS],
    gapMs: 10,
  });
  const res = makeRes();

  const result = await streamWithToolDetection(stream, res, TOOL_NAME, null, { idleTimeoutMs: 45 });
  assert.equal(result.toolDetected, true);
  assert.equal(stream.wasAborted(), false);

  // COUNTER-EXAMPLE: move the liveness stamp below the `try { evt = JSON.parse(chunk) }
  // ... catch { continue }` guard and the three unparsed-then-slow frames stop re-arming
  // the timer, aborting a stream that was talking the whole time.
});

test('text deltas reach the professor as SSE while the watchdog is armed', async () => {
  // Guards the obvious way to break this: wrapping reader.read() in a way that drops
  // chunks. The forwarding is what the professor sees, so a silent regression here is
  // a blank screen, not an error.
  const stream = makeStream({
    events: [
      { type: 'message_start', message: { model: 'claude-opus-5', usage: { input_tokens: 1 } } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hello ' } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'world' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
    ],
    gapMs: 2,
  });
  const res = makeRes();

  const result = await streamWithToolDetection(stream, res, TOOL_NAME, null, { idleTimeoutMs: 60 });
  assert.equal(result.fullResponse, 'hello world');
  assert.equal(result.textDeltaCount, 2);
  assert.ok(res.frames.some((f) => f.includes('hello ')), 'the token frames must still be written');
});

test('a stalled run does not log a margin report claiming headroom', async () => {
  // THE MISREAD THIS GUARDS. max_gap only advances when a chunk ARRIVES, so the silence
  // that killed the stream is never measured into it. A stats line on the abort path
  // would therefore print a max_gap BY CONSTRUCTION below idle_budget — reading as
  // comfortable headroom on the one run that blew straight through the window. Reading
  // "the window was fine" off a stalled carve is the same mistake that cost 19 Opus
  // attempts on shared-todo #361; printing nothing is strictly better.
  const logged = [];
  const realLog = console.log;
  console.log = (...a) => { logged.push(a.join(' ')); };
  try {
    const stalled = makeStream({ events: CARVE_EVENTS.slice(0, 3), gapMs: 5, stallAfter: true });
    await assert.rejects(
      streamWithToolDetection(stalled, makeRes(), TOOL_NAME, { endpoint: 'architect-decompose' }, { idleTimeoutMs: 60 }),
      StreamIdleTimeoutError,
    );
    assert.equal(
      logged.filter((l) => l.includes('stream stats')).length, 0,
      'a stalled run must not emit a margin report — its max_gap is not the gap that killed it',
    );

    // ...and the healthy run still DOES, because that line is the only evidence for ever
    // moving the window. Suppressing both would make the fix a deletion.
    logged.length = 0;
    await streamWithToolDetection(
      makeStream({ events: CARVE_EVENTS, gapMs: 5 }), makeRes(), TOOL_NAME,
      { endpoint: 'architect-decompose' }, { idleTimeoutMs: 60 },
    );
    const stats = logged.filter((l) => l.includes('stream stats'));
    assert.equal(stats.length, 1, 'a healthy armed run must report its margin');
    assert.match(stats[0], /max_gap=\d+ms idle_budget=60ms events=6/);
  } finally {
    console.log = realLog;
  }

  // COUNTER-EXAMPLE, RUN 2026-09-15: change `if (idleMs && !idleFired)` back to
  // `if (idleMs)` and the first assertion goes red — the stalled run logs
  // "max_gap=5ms idle_budget=60ms", i.e. 55ms of apparent headroom on a stream that
  // had been silent for 60. Verified, then restored.
});

// ---------------------------------------------------------------------------
// COST ATTRIBUTION ON A STALL (Taylor ruled 2026-09-15)
// ---------------------------------------------------------------------------
// An idle abort arrives after message_start (usageModel + input_tokens set) and before
// message_delta (the only frame carrying output_tokens), so a cost row written on that
// path says output_tokens: 0 — the most expensive call in the system reading as a
// completed cheap one. Ruled: write NO row, matching the headless carve, because a
// missing row is findable (attempts vs rows) and a zero-output row is not.
//
// The module object is monkey-patched rather than mocked through a loader because
// curriculum-designer.js looks `recordTokenUsage` up off the module at CALL time
// (`tokenUsage.recordTokenUsage(...)`), so the patch is what production actually calls.

test('an idle abort writes NO token_usage row', async () => {
  const tokenUsage = require('../../token-usage.js');
  const real = tokenUsage.recordTokenUsage;
  const rows = [];
  tokenUsage.recordTokenUsage = (row) => { rows.push(row); };
  try {
    const stalled = makeStream({ events: CARVE_EVENTS.slice(0, 3), gapMs: 5, stallAfter: true });
    await assert.rejects(
      streamWithToolDetection(
        stalled, makeRes(), TOOL_NAME,
        { endpoint: 'architect-decompose', sessionId: null, startedAt: Date.now() },
        { idleTimeoutMs: 60 },
      ),
      StreamIdleTimeoutError,
    );
    assert.equal(rows.length, 0, 'a stalled carve must record nothing rather than record zero output');
  } finally {
    tokenUsage.recordTokenUsage = real;
  }

  // COUNTER-EXAMPLE, RUN 2026-09-15: change `if (!idleFired) recordStreamUsage()` back
  // to a bare `recordStreamUsage()` and this goes red with one row whose outputTokens is
  // 0 and whose inputTokens is 5 — i.e. a real-looking, nearly-free row for a call that
  // burned a full Opus generation. Verified, then restored.
});

test('a healthy turn still records its real cost', async () => {
  // THE DIRECTION IS THE LOAD-BEARING HALF. Suppressing on an abort must not turn into
  // suppressing generally — migration 066 exists because this helper recorded NOTHING
  // and the Architect was absent from the cost table entirely.
  const tokenUsage = require('../../token-usage.js');
  const real = tokenUsage.recordTokenUsage;
  const rows = [];
  tokenUsage.recordTokenUsage = (row) => { rows.push(row); };
  try {
    await streamWithToolDetection(
      makeStream({ events: CARVE_EVENTS, gapMs: 5 }), makeRes(), TOOL_NAME,
      { endpoint: 'architect-decompose', sessionId: null, startedAt: Date.now() },
      { idleTimeoutMs: 60 },
    );
    assert.equal(rows.length, 1, 'a completed carve must still be costed');
    assert.equal(rows[0].endpoint, 'architect-decompose');
    assert.equal(rows[0].inputTokens, 5);
    assert.equal(rows[0].outputTokens, 7, 'the real output count, read off message_delta');
  } finally {
    tokenUsage.recordTokenUsage = real;
  }
});

test('a mid-stream throw that is NOT a stall still records', async () => {
  // Anthropic bills what it already generated, and a design turn that broke for some
  // other reason is exactly the one worth costing. Only the idle abort is exempt.
  const tokenUsage = require('../../token-usage.js');
  const real = tokenUsage.recordTokenUsage;
  const rows = [];
  tokenUsage.recordTokenUsage = (row) => { rows.push(row); };
  try {
    // A stream that yields message_start and then ERRORS, which surfaces out of
    // reader.read() as a rejection rather than as silence.
    const boom = new Error('connection reset');
    let aborted = false;
    const readable = new ReadableStream({
      async start(ctrl) {
        ctrl.enqueue(new TextEncoder().encode(`${JSON.stringify(CARVE_EVENTS[0])}\n`));
        await new Promise((r) => setTimeout(r, 5));
        ctrl.error(boom);
      },
    });
    const stream = {
      controller: { abort() { aborted = true; } },
      toReadableStream: () => readable,
    };
    await assert.rejects(
      streamWithToolDetection(
        stream, makeRes(), TOOL_NAME,
        { endpoint: 'architect-decompose', sessionId: null, startedAt: Date.now() },
        { idleTimeoutMs: 2000 },
      ),
      /connection reset/,
    );
    assert.equal(aborted, false, 'a stream that errored on its own needs no abort');
    assert.equal(rows.length, 1, 'a non-stall failure must still be costed');
  } finally {
    tokenUsage.recordTokenUsage = real;
  }

  // COUNTER-EXAMPLE: guard the cost write on something broader than idleFired — e.g.
  // wrapping it in the same `if (idleMs)` the stats line uses — and this goes red,
  // silently un-costing every broken design turn on the armed path.
});

// ---------------------------------------------------------------------------
// ONE NUMBER, TWO CALL SITES
// ---------------------------------------------------------------------------
// This is the half of the fix that is not about timers at all. The brief for this work
// says it plainly: two timers that can drift apart is the bug this is meant to prevent,
// not create. The designer reads decompose-runner's already-resolved constant, so the
// env var, its 30s-600s clamp and its loud fallback exist in exactly one place.

test('the designer arms the watchdog with the runner\'s exact configured value', () => {
  const { MODEL_STREAM_IDLE_TIMEOUT_MS } = require('../../lib/decompose-runner.js');

  // Sanity: the value is real and inside its own documented clamp.
  assert.equal(typeof MODEL_STREAM_IDLE_TIMEOUT_MS, 'number');
  assert.ok(MODEL_STREAM_IDLE_TIMEOUT_MS >= 30 * 1000);
  assert.ok(MODEL_STREAM_IDLE_TIMEOUT_MS <= 10 * 60 * 1000);

  // And the designer's carve call site reads THAT symbol rather than a literal. A source
  // assertion, because the alternative is standing up a whole design turn to observe one
  // number — and what would regress is someone typing `180 * 1000` here, which source is
  // the direct evidence for.
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', 'lib', 'curriculum-designer.js'), 'utf8',
  );
  assert.match(
    src,
    /idleTimeoutMs:\s*require\('\.\/decompose-runner\.js'\)\.MODEL_STREAM_IDLE_TIMEOUT_MS/,
    'the carve must read the runner\'s constant, never a second hardcoded number',
  );
  // EVERY arming site, not just the first. The invariant is "no second number", not
  // "no second call site" — there are two now (the carve and the forced re-commit),
  // and a third would be fine as long as it reads the same symbol. Counting sites
  // instead of checking each one is what would let a literal in past this test.
  const armingSites = src.match(/idleTimeoutMs:[^,\r\n]*/g) || [];
  assert.ok(armingSites.length >= 2, `expected the carve and the re-commit, found ${armingSites.length}`);
  for (const site of armingSites) {
    assert.match(
      site,
      /require\('\.\/decompose-runner\.js'\)\.MODEL_STREAM_IDLE_TIMEOUT_MS/,
      `this call site arms a number of its own: ${site.trim()}`,
    );
  }

  // COUNTER-EXAMPLE, RUN 2026-09-15: replace the require with `180 * 1000` and both
  // assertions go red. Verified.
});

test('neither load order closes a require cycle between the two modules', () => {
  // THE CYCLE. decompose-runner.js requires curriculum-designer.js at its top (for
  // RECONCILE_INSTRUCTION, loadDesignPrompt and buildDesignContextBlock). A top-level
  // require in the other direction closes the loop, and Node resolves a cycle by handing
  // the second requirer a PARTIAL exports object — so whichever module loaded first
  // leaves the other holding `undefined` for every name it destructured. NOTHING THROWS:
  // Node emits a process warning and carries on, and the runner silently loses its
  // reconcile instruction. That is why the fix is a lazy require at the call site, and
  // why this test watches stderr rather than the exports (the exports look fine either
  // way — each module still exports its own names correctly; it is the *captured*
  // bindings inside the other module that are gone).
  const { execFileSync } = require('node:child_process');
  const path = require('node:path');
  const v1 = path.join(__dirname, '..', '..');

  for (const [first, second] of [
    ['./lib/decompose-runner.js', './lib/curriculum-designer.js'],
    ['./lib/curriculum-designer.js', './lib/decompose-runner.js'],
  ]) {
    let stderr = '';
    const out = execFileSync(process.execPath, ['-e', `
      const a = require('${first}');
      const b = require('${second}');
      const mods = { ...a, ...b };
      if (typeof mods.RECONCILE_INSTRUCTION !== 'string' || mods.RECONCILE_INSTRUCTION.length === 0) {
        throw new Error('RECONCILE_INSTRUCTION missing');
      }
      if (typeof mods.MODEL_STREAM_IDLE_TIMEOUT_MS !== 'number') {
        throw new Error('MODEL_STREAM_IDLE_TIMEOUT_MS missing');
      }
      process.stdout.write('ok');
    `], {
      cwd: v1,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    assert.equal(out, 'ok', `load order ${first} then ${second} lost a name outright`);
  }

  // The load-order runs above are the cheap half; this is the assertion that actually
  // catches the hoist. Node's warning is the ONLY runtime signal a partial-exports read
  // leaves behind.
  const probe = require('node:child_process').spawnSync(
    process.execPath,
    ['-e', "require('./lib/curriculum-designer.js'); require('./lib/decompose-runner.js');"],
    { cwd: v1, encoding: 'utf8' },
  );
  assert.equal(probe.status, 0, probe.stderr);
  assert.doesNotMatch(
    probe.stderr,
    /circular dependency/i,
    'loading the designer first must not leave the runner reading a partial exports object',
  );

  // COUNTER-EXAMPLE, RUN 2026-09-15: hoist the call site's require to the top of
  // curriculum-designer.js as `const { MODEL_STREAM_IDLE_TIMEOUT_MS } =
  // require('./decompose-runner.js')` — the natural tidy-up. stderr then carries
  // "Warning: Accessing non-existent property 'RECONCILE_INSTRUCTION' of module exports
  // inside circular dependency" (plus the same for loadDesignPrompt and
  // buildDesignContextBlock) and this assertion goes red. Verified, then restored.
  //
  // A CHILD PROCESS, not an inline require: both modules are already in this test
  // process's require cache before any test runs, so load order cannot be observed
  // in-process at all — testing it here would pass unconditionally.
});
