// Unit tests for the carve's self-diagnostics — migration 101.
//
// WHY THIS FILE EXISTS. On 2026-09-04 a learner's carve failed, retried and hung, and
// afterwards the row could say only `failed / process_lost` — a verdict the stale reaper
// synthesizes from silence, not an observation. Three things were unknowable, and each
// one is a test here:
//
//   1. WHY the failed attempt failed. The reason existed and was discarded, because the
//      retry wrapper suppresses the status write it rode on.
//   2. WHERE a hung attempt stopped, and WHETHER it was hung at all.
//   3. HOW LONG the learner waits to find out — fifteen minutes, because a healthy carve
//      used to be silent for minutes and silence had to be given the benefit of the doubt.
//
// Each test names the code change that makes it fail, because a regression test whose
// counter-example nobody wrote is decoration.
//
// Run: node --test tests/unit/decompose-diagnostics.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  runProjectDecompose,
  runProjectDecomposeWithRetry,
  deriveDecomposeState,
  createRunDiag,
  bucketForReason,
  STALE_RUNNING_MS,
  STALE_RUNNING_HEARTBEAT_MS,
  HEARTBEAT_MS,
  MODEL_STREAM_IDLE_TIMEOUT_MS,
  MAX_AUTO_ATTEMPTS,
  MAX_TIMEOUT_ATTEMPTS,
} = require('../../lib/decompose-runner.js');
const masterSchema = require('../../lib/master-gameplan-schema.js');

const silent = { log() {}, error() {}, warn() {} };

const GOOD_PAYLOAD = {
  decomposed_source_material: 'Teaching prose for the source.',
  decomposition: [
    {
      unit_id: 'u1',
      label: 'One',
      depends_on: [],
      canonical_branch: { label: 'One', canonical_text: 'the kernel' },
      leaves: [{ leaf_key: 'u1.a', label: 'a term', kind: 'conceptual' }],
    },
  ],
  links: [],
};

// Fails the #258 validator, which returns 'decomposition_invalid' — a TRANSIENT reason,
// so the wrapper suppresses the status and retries. That is exactly the 2026-09-04 shape.
const INVALID_PAYLOAD = {
  decomposed_source_material: 'prose',
  decomposition: [{ unit_id: 'u1' }],
  links: [],
};

function toolMessage(input) {
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'decompose_source', input }] };
}

// A db double that RECORDS every status write, which is the whole point here — these
// tests are about what lands on the row, not about what the carve returns.
function makeDeps({ payload = GOOD_PAYLOAD, model = null } = {}) {
  const writes = [];
  let attempts = 0;
  const deps = {
    decomposeSplitEnabled: true,
    DECOMPOSE_SOURCE_TOOL_SCHEMA: { type: 'object', properties: {} },
    validateDecomposePayload: masterSchema.validateDecomposePayload,
    db: {
      async getProjectDecomposedSource() { return null; },
      async getProjectDecomposition() { return null; },
      async getProjectSourceText() { return 'SOURCE TEXT'; },
      async getProject() { return { scopeDescription: 'a scope' }; },
      async listProjectSourceFiles() { return [{ filename: 'source.md' }]; },
      async listProjectMemories() { return null; },
      async setProjectDecomposeOutput() { return { updated: true }; },
      async setProjectDecomposeStatus(projectId, payloadIn) {
        if (payloadIn.incrementAttempt) attempts += 1;
        writes.push({ ...payloadIn, attemptsAfter: attempts });
        return { updated: true };
      },
    },
    async callModelWithTool(systemPrompt, messages, tool, options) {
      if (model) return model(options);
      return toolMessage(payload);
    },
  };
  return { deps, writes };
}

// The diag writes are fire-and-forget by contract, so a test has to let the microtask
// queue drain before reading them. setImmediate, not a timer: nothing here waits on wall
// clock, and a sleeping test is a flaky test.
const settle = () => new Promise((resolve) => setImmediate(resolve));

// ---------------------------------------------------------------------------
// 1. WHY the failed attempt failed — survives the AC3 suppression.
// ---------------------------------------------------------------------------

test('a suppressed failure records its reason without telling the learner', async () => {
  const { deps, writes } = makeDeps({ payload: INVALID_PAYLOAD });
  const diag = createRunDiag({ deps, projectId: 'p1', logger: silent });

  const r = await runProjectDecompose({
    projectId: 'p1', userId: 'u1', deps, logger: silent, suppressFailedStatus: true, diag,
  });
  await settle();

  assert.equal(r.reason, 'decomposition_invalid');
  // AC3 is intact: nothing written here tells the learner the attempt failed.
  assert.equal(writes.some((w) => w.status === 'failed'), false,
    'a suppressed attempt must not write a failed status');
  // But the reason is now held by the run, and rides the next write it makes.
  assert.equal(diag.snapshot().last_attempt_reason, 'decomposition_invalid');

  diag.phase('backoff');
  await settle();
  const last = writes[writes.length - 1];
  assert.equal(last.diag.last_attempt_reason, 'decomposition_invalid');
  assert.equal(last.status, 'running', 'the learner-facing status is untouched');
  // COUNTER-EXAMPLE: delete the `runDiag.attemptFailed(result.reason)` call in
  // runProjectDecompose and this goes null — precisely the state project 650df0e5 was
  // left in, where a completed $0.445 Opus call was rejected for a reason nobody kept.
});

test('a retried run names the earlier attempt on the row while still reading running', async () => {
  const { deps, writes } = makeDeps({ payload: INVALID_PAYLOAD });

  await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: silent, maxAttempts: 2, sleep: async () => {},
  });
  await settle();

  const backoff = writes.find((w) => w.diag && w.diag.phase === 'backoff');
  assert.ok(backoff, 'the backoff between attempts must be recorded, not left as silence');
  assert.equal(backoff.diag.last_attempt_reason, 'decomposition_invalid');
  assert.equal(backoff.status, 'running');
  assert.equal(backoff.onlyIfStatus, 'running',
    'every mid-run write is guarded so it cannot resurrect a row the reaper flipped');
  // COUNTER-EXAMPLE: drop the `diag.phase('backoff')` before the sleep and a 60-second
  // gap with no model call is indistinguishable from a hang again.
});

// ---------------------------------------------------------------------------
// 2. WHERE it stopped, and whether it was hung at all.
// ---------------------------------------------------------------------------

test('the terminal write carries per-phase timings, so 296 seconds is not one number', async () => {
  const { deps, writes } = makeDeps();
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  await settle();

  assert.equal(r.ran, true);
  const done = writes.find((w) => w.status === 'ready');
  assert.ok(done && done.diag, 'the success write must carry the diagnostics');
  assert.equal(done.diag.phase, 'done');
  assert.ok(Object.prototype.hasOwnProperty.call(done.diag.timings_ms, 'model'),
    'the model call must be timed separately from everything around it');
  assert.ok(Object.prototype.hasOwnProperty.call(done.diag.timings_ms, 'total'));
  // COUNTER-EXAMPLE: remove `d.phase('model', ...)` from runOneTurn and the model key
  // disappears — the run reports one total and nothing about where it went.
});

// REAL SDK error objects, not hand-made ones. The first version of this test built
// `{name:'AbortError'}` — a shape @anthropic-ai/sdk never produces — so it passed
// against a detection branch that was dead on the real client. Every Anthropic error
// inherits `.name === 'Error'`; the constructor is what distinguishes them.
const Anthropic = require('@anthropic-ai/sdk');

test('the SDK errors this detection relies on really do look the way it assumes', () => {
  for (const Ctor of [Anthropic.APIUserAbortError, Anthropic.APIConnectionTimeoutError]) {
    const e = new Ctor({});
    assert.equal(e.name, 'Error',
      `${Ctor.name}.name is 'Error' — any detection matching on .name is dead code`);
    assert.equal(e.constructor.name, Ctor.name);
  }
  // COUNTER-EXAMPLE: this is the assumption test. If a future SDK starts setting a real
  // `.name`, this goes red and the detection below can be simplified — and if the
  // constructor names change, it goes red before production silently stops classifying
  // stalls. Pinning the assumption is the point; the branch below cannot self-check.
});

test('an aborted stream fails as model_timeout, not as a generic model_failed', async () => {
  // What the watchdog's stream.abort() actually surfaces.
  const { deps } = makeDeps({ model: () => { throw new Anthropic.APIUserAbortError({}); } });
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.ran, false);
  assert.equal(r.reason, 'model_timeout');

  // And the SDK's own request timeout, for completeness.
  const { deps: deps2 } = makeDeps({
    model: () => { throw new Anthropic.APIConnectionTimeoutError({}); },
  });
  const r2 = await runProjectDecompose({ projectId: 'p2', userId: 'u1', deps: deps2, logger: silent });
  assert.equal(r2.reason, 'model_timeout');

  assert.equal(bucketForReason('model_timeout'), 'transient',
    'a stalled stream is a network event — the learner must still be auto-retried');
  // COUNTER-EXAMPLE: revert the catch block to matching on `e.name === 'AbortError'` and
  // both of these report 'model_failed' — which is exactly what shipped in the first
  // draft of this change and what the hand-made error object hid.
});

test('an ordinary model failure is still model_failed', async () => {
  for (const err of [
    new Error('overloaded_error'),
    new Anthropic.APIConnectionError({ message: 'Connection error.' }),
  ]) {
    const { deps } = makeDeps({ model: () => { throw err; } });
    const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
    assert.equal(r.reason, 'model_failed', `${err.message} must NOT read as a stall`);
  }
  // The negative case for the test above. A plain connection error is the near-miss that
  // matters: it is an SDK error, it is retryable, and calling it a stall would make
  // 'model_timeout' as uninformative as the name it replaced.
});

test('the carve asks for a stream watchdog, and asks for an IDLE one', async () => {
  let seen = null;
  const { deps } = makeDeps({ model: (options) => { seen = options; return toolMessage(GOOD_PAYLOAD); } });
  await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });

  assert.equal(seen.idleTimeoutMs, MODEL_STREAM_IDLE_TIMEOUT_MS);
  assert.equal(seen.timeoutMs, undefined,
    'a request timeout would be a no-op: the SDK default is already 600000ms, and that '
    + 'timer is cleared when response headers arrive, before the body streams');
  assert.equal(seen.stream, true, 'the watchdog only exists on the streaming path');
  // COUNTER-EXAMPLE: drop `idleTimeoutMs` and server.js reverts to awaiting
  // finalMessage() with nothing watching the body — the unbounded stall comes straight
  // back. Swap it for `timeoutMs` and the code looks fixed while changing nothing.
});

// ---------------------------------------------------------------------------
// 3. HOW LONG the learner waits to be told.
// ---------------------------------------------------------------------------

test('a row that has heartbeat is called dead in minutes, not a quarter of an hour', () => {
  const now = Date.now();
  const aged = new Date(now - (STALE_RUNNING_HEARTBEAT_MS + 1000)).toISOString();
  const ctx = { hasSource: true, hasMasterGameplan: false };

  const beating = deriveDecomposeState(
    { status: 'running', reason: null, attempts: 1, updatedAt: aged, diag: { hb: 3 } }, ctx, now,
  );
  assert.equal(beating.state, 'failed_retryable');
  assert.equal(beating.reason, 'process_lost');
  assert.equal(beating.canRetry, true);
  // COUNTER-EXAMPLE: change `staleAfter` back to a flat STALE_RUNNING_MS and this row
  // reads 'running' — the learner keeps staring at a spinner over a dead process for
  // another thirteen minutes.
});

test('a row with no heartbeat keeps the long window, so a mixed deploy cannot false-reap', () => {
  const now = Date.now();
  const aged = new Date(now - (STALE_RUNNING_HEARTBEAT_MS + 1000)).toISOString();
  const ctx = { hasSource: true, hasMasterGameplan: false };

  for (const diag of [null, undefined, {}, { hb: 0 }]) {
    const s = deriveDecomposeState(
      { status: 'running', reason: null, attempts: 1, updatedAt: aged, diag }, ctx, now,
    );
    assert.equal(s.state, 'running',
      `a row with diag=${JSON.stringify(diag)} predates the heartbeat and must keep the long window`);
  }

  // ...and the long window still fires, so the pre-existing detector is not disabled.
  const veryOld = new Date(now - (STALE_RUNNING_MS + 1000)).toISOString();
  const s = deriveDecomposeState(
    { status: 'running', reason: null, attempts: 1, updatedAt: veryOld, diag: null }, ctx, now,
  );
  assert.equal(s.state, 'failed_retryable');
  // COUNTER-EXAMPLE: make the short window unconditional and every pre-101 row, plus
  // every row an older instance writes during a rolling deploy, gets reaped two minutes
  // into a perfectly healthy five-minute carve.
});

test('the short window is six heartbeats, not one — a write outage is survivable', () => {
  assert.equal(STALE_RUNNING_HEARTBEAT_MS, 6 * HEARTBEAT_MS);
  assert.ok(STALE_RUNNING_HEARTBEAT_MS < STALE_RUNNING_MS);
  // Three minutes, not two: a Supabase write outage is indistinguishable from process
  // loss out here (db.js swallows the failed write), and those outages last minutes.
  assert.ok(STALE_RUNNING_HEARTBEAT_MS >= 3 * 60 * 1000,
    'must cover a multi-minute write outage without reaping a live carve');
  // COUNTER-EXAMPLE: set it to 1 * HEARTBEAT_MS and one dropped status write — which
  // db.js swallows by design — declares a live $0.45 carve dead.
});

// ---------------------------------------------------------------------------
// How long the learner waits, and what it costs them — MAX_TIMEOUT_ATTEMPTS.
// ---------------------------------------------------------------------------

test('a stalling endpoint costs two Opus calls, not three', async () => {
  let calls = 0;
  const { deps } = makeDeps({
    model: () => { calls += 1; throw new Anthropic.APIUserAbortError({}); },
  });

  const r = await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: silent, sleep: async () => {},
  });

  assert.equal(r.reason, 'model_timeout');
  assert.equal(calls, MAX_TIMEOUT_ATTEMPTS,
    'a stream that opened and died twice does not get a third ~$0.45 attempt');
  assert.ok(MAX_TIMEOUT_ATTEMPTS < MAX_AUTO_ATTEMPTS, 'otherwise this whole branch is dead code');
  // COUNTER-EXAMPLE: delete the MAX_TIMEOUT_ATTEMPTS branch in the retry loop and this
  // reads 3 — ~$1.35 and ~6 minutes spent proving a provider is down, against a $10 cap.
});

test('giving up early still LANDS the failure — it does not leave the row running', async () => {
  const { deps, writes } = makeDeps({
    model: () => { throw new Anthropic.APIUserAbortError({}); },
  });

  await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: silent, sleep: async () => {},
  });
  await settle();

  const status = writes.filter((w) => w.status);
  assert.equal(status[status.length - 1].status, 'failed');
  assert.equal(status[status.length - 1].reason, 'model_timeout');
  // COUNTER-EXAMPLE: `return last` without the writeStatus above. Attempt 2 ran with
  // suppressFailedStatus true (attempts still remained when it started), so the row
  // stays 'running' and the learner waits out the full stale window for a run that
  // already gave up — the exact invisible failure of 2026-09-04, reintroduced.
});

test('a 429 still gets all three attempts — the cap is the reason, not the bucket', async () => {
  let calls = 0;
  const { deps } = makeDeps({
    model: () => { calls += 1; throw new Error('overloaded_error'); },
  });

  await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: silent, sleep: async () => {},
  });

  assert.equal(calls, MAX_AUTO_ATTEMPTS,
    'the 2026-08-11 ruling: an ordinary transient failure is retried twice before the learner sees it');
  // The negative case. COUNTER-EXAMPLE: implement the cap by moving 'model_timeout' into
  // its own bucket, or by lowering MAX_AUTO_ATTEMPTS, and this drops to 2 — a rate limit
  // that would have cleared on the third try now fails a paying learner's first carve.
});

// ---------------------------------------------------------------------------
// The floor: diagnostics may never cost a carve.
// ---------------------------------------------------------------------------

test('a database that rejects every diagnostic write does not fail the carve', async () => {
  const { deps } = makeDeps();
  deps.db.setProjectDecomposeStatus = async () => { throw new Error('status table on fire'); };

  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  await settle();
  assert.equal(r.ran, true, 'the carve completes and stores even with every status write failing');
  // COUNTER-EXAMPLE: await the diag writes at their call sites instead of firing and
  // forgetting, and a status-table outage takes down every carve with it.
});

test('the heartbeat actually fires, and its count is what shortens the window', async () => {
  // Driven through the REAL run, not by calling startHeartbeat() by hand — the thing
  // that can silently regress is the run forgetting to start it at all.
  const { deps, writes } = makeDeps({
    // A model call slow enough to span several beats, so the heartbeat is exercised
    // exactly where it matters: inside the long call that used to look like a hang.
    model: async () => { await new Promise((r) => setTimeout(r, 40)); return toolMessage(GOOD_PAYLOAD); },
  });
  deps.heartbeatMs = 2;   // a 2ms beat, so this asserts the mechanism, not wall clock

  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  await settle();
  assert.equal(r.ran, true);

  // Mid-run beats only. The terminal 'ready' write also carries hb (it carries the final
  // snapshot), and counting it would let this pass with the timer never started.
  const beats = writes.filter((w) => w.diag && w.diag.hb >= 1 && w.status === 'running');
  assert.ok(beats.length >= 1,
    'a live run must rewrite its own row on a timer WHILE the model call is in flight');
  const beat = beats[beats.length - 1];
  assert.equal(beat.onlyIfStatus, 'running',
    'a heartbeat must never resurrect a row the reaper already flipped to failed, nor '
    + 'stamp over a carve that completed as ready in the meantime');
  assert.equal(beat.reason, null);
  // COUNTER-EXAMPLE: delete `d.startHeartbeat()` from runDecomposeCore and hb stays 0
  // forever — every row keeps the 15-minute window and this change is inert in exactly
  // the way that looks like it works. Or drop `onlyIfStatus` from the heartbeat payload
  // and a stray beat can stamp over a carve that finished as 'ready'.
});

test('the heartbeat stops on every exit path, including a failed run', async () => {
  // Success.
  const ok = makeDeps();
  const okDiag = createRunDiag({ deps: ok.deps, projectId: 'p1', logger: silent, heartbeatMs: 2 });
  await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps: ok.deps, logger: silent, diag: okDiag });
  assert.equal(okDiag.isBeating(), false, 'a completed carve must leave no heartbeat behind');

  // Failure, from inside the chunk loop — after the timer was started.
  const bad = makeDeps({ payload: INVALID_PAYLOAD });
  const badDiag = createRunDiag({ deps: bad.deps, projectId: 'p2', logger: silent, heartbeatMs: 2 });
  await runProjectDecompose({ projectId: 'p2', userId: 'u1', deps: bad.deps, logger: silent, diag: badDiag });
  assert.equal(badDiag.isBeating(), false, 'a failed carve must leave no heartbeat behind either');

  // Store failure — the last exit before success, and the one most likely to be missed.
  const thrower = makeDeps();
  thrower.deps.db.setProjectDecomposeOutput = async () => { throw new Error('store down'); };
  const tDiag = createRunDiag({ deps: thrower.deps, projectId: 'p3', logger: silent, heartbeatMs: 2 });
  await runProjectDecompose({ projectId: 'p3', userId: 'u1', deps: thrower.deps, logger: silent, diag: tDiag });
  assert.equal(tDiag.isBeating(), false);
  // COUNTER-EXAMPLE: delete `d.stopHeartbeat()` from runDecomposeCore's finally block and
  // all three go true — a dead run keeps refreshing decompose_updated_at forever, so the
  // staleness detector can never fire and the learner's spinner never resolves.
});

// ---------------------------------------------------------------------------
// Deploy ordering: the diagnostics must not be able to break the status machine.
// ---------------------------------------------------------------------------

const db = require('../../db.js');

// A supabase-js double narrow enough to answer one question: what does
// setProjectDecomposeStatus do when the database rejects the new column?
function fakeClient({ failOnDiag = true }) {
  const updates = [];
  return {
    updates,
    client: {
      from() {
        let fields = null;
        const q = {
          update(f) { fields = f; return q; },
          eq() { return q; },
          select() { return q; },
          maybeSingle: async () => ({ data: { decompose_attempts: 0 }, error: null }),
          // supabase-js resolves the builder itself; that is the await point.
          then(resolve) {
            updates.push(fields);
            const undefinedColumn = failOnDiag
              && fields && Object.prototype.hasOwnProperty.call(fields, 'decompose_diag');
            resolve(undefinedColumn
              ? { error: { code: '42703', message: `column "decompose_diag" of relation "projects" does not exist` } }
              : { error: null });
          },
        };
        return q;
      },
    },
  };
}

test.afterEach(() => { db.__setMockClient(null); });

test('a database without migration 101 still gets its status written', async () => {
  const fake = fakeClient({ failOnDiag: true });
  db.__setMockClient(fake.client);

  const r = await db.setProjectDecomposeStatus('p1', {
    status: 'failed', reason: 'decomposition_invalid', diag: { phase: 'model', hb: 2 },
  });

  assert.equal(r.updated, true, 'the status write must survive the column being absent');
  assert.equal(fake.updates.length, 2, 'it retries exactly once, without the diagnostics');
  assert.ok(Object.prototype.hasOwnProperty.call(fake.updates[0], 'decompose_diag'));
  assert.equal(Object.prototype.hasOwnProperty.call(fake.updates[1], 'decompose_diag'), false);
  assert.equal(fake.updates[1].decompose_status, 'failed');
  assert.equal(fake.updates[1].decompose_reason, 'decomposition_invalid');
  // COUNTER-EXAMPLE: delete the 42703 branch in db.js and this returns updated:false with
  // NOTHING written — and because this function swallows by contract, that failure is
  // silent. Every carve would then sit at 'running' forever, on any instance whose
  // database has not run migration 101: a rolling deploy, a rollback, a branch database.
  // The diagnostics would have taken down the machine they exist to explain.
});

test('with the column present, the diagnostics ride the first write and there is no retry', async () => {
  const fake = fakeClient({ failOnDiag: false });
  db.__setMockClient(fake.client);

  const r = await db.setProjectDecomposeStatus('p1', { status: 'ready', reason: null, diag: { phase: 'done' } });
  assert.equal(r.updated, true);
  assert.equal(fake.updates.length, 1, 'the fallback must not fire on a healthy database');
  assert.deepEqual(fake.updates[0].decompose_diag, { phase: 'done' });
  // The negative case for the test above: a fallback that fired unconditionally would
  // double every status write and quietly drop the diagnostics on a working database.
});

// ---------------------------------------------------------------------------
// CONTRACT: the heartbeat field must actually REACH deriveDecomposeState.
// ---------------------------------------------------------------------------
// Found by the blast-radius pass, not by any of the tests above: `hb` is the one
// diagnostic field with behavior attached, and it is delivered through a hand-built
// object literal at three separate call sites in server.js. Miss one and that site
// silently keeps the 15-minute window; miss the db mapping and ALL of them do — the
// change then ships, passes every unit test, and does nothing in production.

const fs = require('node:fs');
const path = require('node:path');

test('db.getProject exposes decompose_diag, or every call site loses the heartbeat', async () => {
  const row = { id: 'p1', decompose_status: 'running', decompose_diag: { hb: 7 } };
  db.__setMockClient({
    from(table) {
      let cols = null;
      const q = {
        // HONORS THE SELECT LIST on purpose. A double that hands back the whole row
        // regardless of what was asked for cannot fail when a column is dropped from
        // the query — which is one of the two ways this contract actually breaks.
        select(list) { cols = String(list).split(',').map((c) => c.trim()); return q; },
        eq() { return q; },
        order() { return q; },
        maybeSingle: async () => {
          if (table !== 'projects') return { data: null, error: null };
          const projected = {};
          for (const c of cols) if (c in row) projected[c] = row[c];
          return { data: projected, error: null };
        },
        then(resolve) { resolve({ data: [], error: null }); },
      };
      return q;
    },
  });

  const project = await db.getProject('user-1', 'p1');
  assert.equal(project.decomposeDiag.hb, 7,
    'the raw diagnostics must survive the row → project mapping');
  // COUNTER-EXAMPLE: drop `decompose_diag` from the .select() list in db.getProject, or
  // drop the decomposeDiag line from the mapping, and this is undefined — every
  // deriveDecomposeState call in server.js then sees hb 0 and quietly keeps the
  // 15-minute window. Nothing errors; the feature is simply inert.
});

test('every deriveDecomposeState call site in server.js passes the diagnostics', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  // Each call site hand-builds its row literal, and `updatedAt:` is the field that has
  // always been there — so it is the reliable marker for "this is a decompose row".
  const rowLiterals = src.match(/updatedAt:\s*\w+\.decomposeUpdatedAt,/g) || [];
  assert.ok(rowLiterals.length >= 3, 'expected the three known decompose row literals');
  const withDiag = (src.match(/diag:\s*\w+\.decomposeDiag,/g) || []).length;
  assert.equal(withDiag, rowLiterals.length,
    'a decompose row built without `diag` reaches deriveDecomposeState with hb 0 and '
    + 'silently keeps the 15-minute window — the failure mode is inertness, not an error');
  // COUNTER-EXAMPLE: add a fourth call site (or delete one `diag:` line) and the counts
  // diverge. This is a source-shape assertion precisely because the coupling is a
  // hand-copied object literal, which nothing else can catch.
});

// ---------------------------------------------------------------------------
// 4. WHEN the stream went quiet — shared-todo #361, 2026-09-11.
// ---------------------------------------------------------------------------
// Scott could not carve Isaiah 53 across 19 attempts. Every failure was model_timeout at
// 301-316 SECONDS of model time, while a carve that SUCCEEDED the day before ran 344s —
// so the watchdog was aborting live generations, not catching dead ones. Two changes
// follow, and each is a test here: the window is wider and tunable without a deploy, and
// a stall now records WHERE it landed so the next failure is readable.

test('the idle window is wide enough to outlast a long thinking turn', () => {
  assert.ok(MODEL_STREAM_IDLE_TIMEOUT_MS >= 180 * 1000,
    'Isaiah 53 stalled with ~210s of streaming behind it; a 90s window aborts that '
    + 'generation while it is still alive');
  // COUNTER-EXAMPLE: put the constant back to 90 * 1000 and this fails — which is the
  // value that produced 19 consecutive aborted carves.
});

test('the idle window is tunable from the environment, and cannot be turned off', () => {
  const KEY = 'DECOMPOSE_IDLE_TIMEOUT_MS';
  const original = process.env[KEY];
  const modulePath = require.resolve('../../lib/decompose-runner.js');
  const reload = () => { delete require.cache[modulePath]; return require(modulePath); };
  try {
    process.env[KEY] = '240000';
    assert.equal(reload().MODEL_STREAM_IDLE_TIMEOUT_MS, 240000,
      'the whole point of the override is tuning against a real stall without a deploy');

    // Every one of these must fall back, not disable the watchdog. An unbounded stream
    // is the 2026-09-04 hang this timer exists to end, and a typo in a Render env var
    // must not silently reopen it.
    //
    // '180' is the load-bearing case: the seconds-for-milliseconds slip anyone tuning
    // this number would make. Unclamped it arms a 180ms watchdog, aborts every carve,
    // and reports model_timeout — indistinguishable from the bug being fixed.
    for (const bad of ['0', '-1', 'abc', '', '180', '30', '36000000']) {
      process.env[KEY] = bad;
      assert.equal(reload().MODEL_STREAM_IDLE_TIMEOUT_MS, 180 * 1000,
        `${JSON.stringify(bad)} must fall back to the default, not disarm or absurdly `
        + 'widen the watchdog');
    }

    // The clamp must not swallow legitimate tuning at the edges of the band.
    for (const good of ['30000', '600000']) {
      process.env[KEY] = good;
      assert.equal(reload().MODEL_STREAM_IDLE_TIMEOUT_MS, Number(good),
        'the boundary values of the allowed band are allowed');
    }

    delete process.env[KEY];
    assert.equal(reload().MODEL_STREAM_IDLE_TIMEOUT_MS, 180 * 1000);
  } finally {
    if (original === undefined) delete process.env[KEY]; else process.env[KEY] = original;
    delete require.cache[modulePath];
    require(modulePath);
  }
});

test('the carve hands the watchdog a way to say WHERE the stall landed', async () => {
  let seen = null;
  const { deps } = makeDeps({ model: (options) => { seen = options; return toolMessage(GOOD_PAYLOAD); } });
  await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });

  assert.equal(typeof seen.onIdleAbort, 'function',
    'without this the row records total time to abort, which is streamed-time PLUS the '
    + 'idle window — it cannot tell a stream that died at 3s from one that died at 210s');
  // COUNTER-EXAMPLE: drop the onIdleAbort line from the call options and this fails.
  // Nothing else breaks — the carve still aborts, still retries, still reports
  // model_timeout — which is exactly why the gap survived the first fix.
});

test('a recorded stall rides the failed row, so the next Isaiah 53 is diagnosable', async () => {
  const { deps, writes } = makeDeps();
  const diag = createRunDiag({ deps, projectId: 'p1', logger: silent });
  diag.attemptStarted(1, { status: 'running', reason: null, incrementAttempt: true });

  // The shape the watchdog actually passes: it streamed for 210s, emitted 84 frames,
  // then nothing for the whole 180s window.
  diag.stall({ streamedMs: 210000, events: 84, idleMs: 180000 });
  diag.attemptFailed('model_timeout');

  const snap = diag.snapshot();
  assert.equal(snap.stalls[0].streamed_ms, 210000);
  assert.equal(snap.stalls[0].events, 84);
  assert.equal(snap.stalls[0].idle_ms, 180000);
  assert.equal(snap.stalls[0].attempt, 1, 'a sample that cannot be tied to an attempt cannot be compared');
  assert.ok(snap.stalls[0].at, 'a stall with no timestamp cannot be lined up against token_usage');

  // It has to reach the DATABASE, not just the in-memory mirror — the whole value is a
  // human reading the row days later. This is the shape the runner's own failure writes
  // use (see the `diag.finish('failed')` call sites in runProjectDecomposeWithRetry).
  await deps.db.setProjectDecomposeStatus('p1', {
    status: 'failed', reason: 'model_timeout', diag: diag.finish('failed'),
  });
  await settle();
  const failed = writes.filter((w) => w.status === 'failed').pop();
  assert.equal(failed.diag.stalls[0].streamed_ms, 210000);
  assert.equal(failed.diag.last_attempt_reason, 'model_timeout');
  // COUNTER-EXAMPLE: have stall() write to a local instead of `state`, and snapshot()
  // returns a row with no stall block — the failure looks identical to every pre-#361
  // timeout and the experiment this change exists to run cannot be read.
});

test('each attempt keeps its OWN stall sample, so they can be compared', async () => {
  const { deps } = makeDeps();
  const diag = createRunDiag({ deps, projectId: 'p1', logger: silent });

  diag.attemptStarted(1, { status: 'running', reason: null, incrementAttempt: true });
  diag.stall({ streamedMs: 210000, events: 84, idleMs: 180000 });
  diag.attemptStarted(2, { status: 'running', reason: null, incrementAttempt: true });
  diag.stall({ streamedMs: 213000, events: 86, idleMs: 180000 });

  const { stalls } = diag.snapshot();
  assert.equal(stalls.length, 2, 'attempt 2 must not overwrite attempt 1');
  assert.deepEqual(stalls.map((s) => s.attempt), [1, 2]);
  assert.deepEqual(stalls.map((s) => s.streamed_ms), [210000, 213000]);

  // Bounded, so a pathological run cannot grow the JSONB column without limit.
  for (let i = 0; i < 20; i += 1) diag.stall({ streamedMs: 1, events: 1, idleMs: 1 });
  assert.ok(diag.snapshot().stalls.length <= MAX_TIMEOUT_ATTEMPTS + 1,
    'the array is capped one wider than the retry ladder can produce');

  // COUNTER-EXAMPLE: revert stall() to a single `state.stall = {...}` slot and the
  // length assertion drops to 1 — the row then answers "did it stall" but not "did both
  // attempts stall at the SAME point", which is the only question that told us the
  // watchdog was cutting off live generations rather than catching dead ones.
});

test('a stall block is absent, not null-filled, when nothing stalled', async () => {
  const { deps } = makeDeps();
  const diag = createRunDiag({ deps, projectId: 'p1', logger: silent });
  diag.attemptStarted(1, { status: 'running', reason: null, incrementAttempt: true });
  assert.equal(diag.snapshot().stalls, undefined,
    'a healthy carve must not carry an empty stalls array — a reader scanning rows for '
    + 'stalls would have to distinguish "no stall" from "stall with no numbers"');
  diag.stall(null);
  assert.equal(diag.snapshot().stalls, undefined, 'a callback fired with nothing records nothing');
  // COUNTER-EXAMPLE: initialise `stalls: []` in the state literal, or drop the
  // `if (!info) return` guard, and every successful carve grows a meaningless field.
});
