// Unit tests for the PROBE carve cache — migration 103, server.js runDecomposeJob.
//
// PLAIN LANGUAGE. A probe carve costs ~$1 and ~255 seconds, and the professor watches
// every one of those seconds on a screen he cannot interrupt. Uploading the same material
// twice used to pay all of it again for an answer we already had. These tests pin the
// three properties that make the reuse safe rather than merely cheap:
//
//   1. A SECOND UPLOAD OF IDENTICAL MATERIAL MAKES NO MODEL CALL. That is the saving.
//   2. A DIFFERENT OWNER WITH THE SAME HASH GETS NO HIT. That is the safety. A cache that
//      served one professor another professor's carve would put his STUDENTS on a
//      diagnostic built from material he never uploaded — silent, and undetectable
//      downstream. Strictly worse than no cache.
//   3. THE PROJECT CARVE IS NOT CACHED. It varies with the project's scope description and
//      the learner's gap map, neither of which is in this key. Taylor ruled the cache onto
//      the probe path for exactly that reason (2026-09-16), and a well-meaning future edit
//      "restoring" it on the project path is the regression this file exists to catch.
//
// Run: node --test tests/unit/probe-carve-cache.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { runDecomposeJob } = require('../../server.js');
const { runProjectDecompose, sourceHashOf } = require('../../lib/decompose-runner.js');

// A Probe Decomposer payload in the shape the real one has — `depth_target` plus a
// `decomposition` array, NOT the legacy carve's `principle_hierarchy`. The shape matters
// to more than realism: the concept tagger reads `principle_hierarchy` only, so it is a
// no-op on this shape, which is why a cache hit can run it without paying for it.
const CARVE = {
  depth_target: 'explain it back',
  decomposition: [{ id: 'n1', label: 'One' }],
};

// ---------------------------------------------------------------------------
// An in-memory stand-in for the probe_carve_cache TABLE, not for the db helpers: it is
// keyed the way the UNIQUE constraint is keyed, so a test that scopes a lookup wrongly
// fails here the same way it would fail against Postgres.
// ---------------------------------------------------------------------------
function makeCache() {
  const rows = new Map();          // `${userId} ${hash}` -> row
  const key = (u, h) => `${u} ${h}`;
  return {
    rows,
    calls: { get: [], put: [], hit: [] },
    async getProbeCarveCacheEntry(userId, sourceHash) {
      this.calls.get.push({ userId, sourceHash });
      if (!userId || !sourceHash) return null;
      const row = rows.get(key(userId, sourceHash));
      return row ? { ...row } : null;
    },
    async putProbeCarveCacheEntry(userId, sourceHash, { payload, carvedBy } = {}) {
      this.calls.put.push({ userId, sourceHash, payload, carvedBy });
      rows.set(key(userId, sourceHash), {
        id: `cache-${rows.size + 1}`, hitCount: 0, payload, carvedBy,
      });
      return { stored: true };
    },
    async recordProbeCarveCacheHit(entryId, previousHitCount) {
      this.calls.hit.push({ entryId, previousHitCount });
      return { recorded: true };
    },
  };
}

// The professor's side of the world: one upload's worth of collaborators. `calls` counts
// every place a model would actually be spoken to on this path — the probe carve, the
// legacy fallback carve, and the concept tagger.
function makeIo(cache, { carveResult = { ok: true, payload: CARVE }, persistThrows = false } = {}) {
  const calls = { probe: 0, legacy: 0, tag: 0 };
  const stored = [];
  const io = {
    calls,
    stored,
    db: {
      insertGenerationFailure: async () => true,
      markProbeMaterialFailed: async () => true,
      setProbePayload: async (materialId, owner, payload) => {
        if (persistThrows) throw new Error('persist exploded');
        stored.push({ materialId, owner, payload });
        return true;
      },
      publishProbeMaterial: async () => true,
    },
    probeCarve: {
      // A FRESH COPY of the payload per carve. tagAndApply mutates a payload in place, so a
    // shared fixture would let one run's mutation leak into another's premise.
    runProbeCarve: async () => {
      calls.probe += 1;
      return carveResult.ok
        ? { ...carveResult, payload: JSON.parse(JSON.stringify(carveResult.payload)) }
        : carveResult;
    },
    },
    probeV2: {
      runDecomposer: async () => {
        calls.legacy += 1;
        return { principle_hierarchy: [], seeds: [], depth_target: 'legacy' };
      },
      deriveGapfinderTargetAreas: () => null,
    },
    // The tagger, which the real one matches on this payload shape: called, tags nothing,
    // spends no model call. `calls.tag` counts the invocation so a test can see that a
    // served carve follows the same post-carve path a fresh one does.
    conceptTagger: { tagAndApply: async () => { calls.tag += 1; return 0; } },
  };
  if (cache) {
    io.db.getProbeCarveCacheEntry = (...a) => cache.getProbeCarveCacheEntry(...a);
    io.db.putProbeCarveCacheEntry = (...a) => cache.putProbeCarveCacheEntry(...a);
    io.db.recordProbeCarveCacheHit = (...a) => cache.recordProbeCarveCacheHit(...a);
  }
  return io;
}

// decomposerDeps is supplied so the job never loads a real prompt file off disk.
const OPTS = (io, extra = {}) => ({
  io,
  decomposerDeps: { callModelWithTool: null, systemPrompt: '', validatePayload: () => true },
  ...extra,
});

// =====================================================================
// 1. THE SAVING
// =====================================================================
// COUNTER-EXAMPLE, RUN 2026-09-16: changing the cache-hit guard in server.js from
// `if (hit && hit.carvedBy === PROBE_CARVE_CACHE_WRITER)` to `if (false)` — so the lookup
// still happens and its answer is thrown away — turns this red with `probe` 2 instead of 1.
// Restoring it turns it green.
test('a second upload of identical material makes NO model call', async () => {
  const cache = makeCache();

  const first = makeIo(cache);
  await runDecomposeJob('mat-1', 'prof-a', 'CHAPTER ONE', OPTS(first));
  assert.equal(first.calls.probe, 1, 'the FIRST upload must be carved, not served');
  assert.equal(cache.rows.size, 1, 'and the carve must be remembered');

  const second = makeIo(cache);
  await runDecomposeJob('mat-2', 'prof-a', 'CHAPTER ONE', OPTS(second));

  assert.equal(second.calls.probe, 0, 'the second upload must not call the carve model at all');
  assert.equal(second.calls.legacy, 0, 'and must not fall through to the legacy carve either');
  // Tagging still RUNS on a hit — deliberately, because it is a no-op on this payload
  // shape (the tagger reads `principle_hierarchy`, which a probe carve does not have), and
  // a served carve should not take a different post-carve path from a fresh one.
  assert.equal(second.calls.tag, 1, 'a served carve follows the same post-carve path');
  // And the professor must actually HAVE the carve. A cheap run that persists nothing is
  // not a cache hit, it is a material stranded at 'decomposing'.
  assert.equal(second.stored.length, 1);
  assert.equal(second.stored[0].payload.depth_target, CARVE.depth_target,
    'the served payload is the stored carve, tags included');
});

// =====================================================================
// 2. THE SAFETY
// =====================================================================
// COUNTER-EXAMPLE, RUN 2026-09-16: changing the double's lookup to ignore userId
// (`for (const row of rows.values()) return row`) — i.e. modelling a helper that filtered
// on the hash alone — turns this red with `probe` 0 and prof-b served prof-a's carve. It is
// green only while BOTH halves of the key reach the lookup.
test('a DIFFERENT owner with the same source hash gets no hit', async () => {
  const cache = makeCache();

  const a = makeIo(cache);
  await runDecomposeJob('mat-a', 'prof-a', 'CHAPTER ONE', OPTS(a));
  assert.equal(a.calls.probe, 1);

  const b = makeIo(cache);
  await runDecomposeJob('mat-b', 'prof-b', 'CHAPTER ONE', OPTS(b));

  assert.equal(b.calls.probe, 1, "prof-b pays for their own carve — the correct trade");
  for (const c of cache.calls.get) {
    assert.ok(c.userId, 'every cache lookup carries the owner');
    assert.ok(c.sourceHash, 'every cache lookup carries the source hash');
  }
  assert.equal(cache.rows.size, 2, 'each owner has their OWN row, not one shared one');
});

// The negative half of test 1. Without it, a cache that returned its single row for ANY
// input would pass the hit test.
//
// COUNTER-EXAMPLE, RUN 2026-09-16: making the double's getProbeCarveCacheEntry ignore
// sourceHash and return the first row it holds turns this red at `probe` 0.
test('DIFFERENT material for the same owner is a miss', async () => {
  const cache = makeCache();
  const a = makeIo(cache);
  await runDecomposeJob('mat-1', 'prof-a', 'CHAPTER ONE', OPTS(a));
  const b = makeIo(cache);
  await runDecomposeJob('mat-2', 'prof-a', 'CHAPTER TWO', OPTS(b));
  assert.equal(b.calls.probe, 1);
  assert.equal(cache.rows.size, 2);
});

// =====================================================================
// 3. THE INPUTS THE KEY CANNOT SEE
// =====================================================================
// A DEV-DRAFT prompt carve must neither be stored nor served. Draft and published prompts
// are live AT THE SAME TIME, alternating per browser (Scott's is normally on drafts), so a
// cache that ignored this would serve a draft carve to a production upload and vice versa
// — the one case where a wrong answer is guaranteed rather than unlikely.
//
// COUNTER-EXAMPLE, RUN 2026-09-16: removing `&& !opts.draftProbeDecomposer` from the
// `cacheable` expression in server.js turns this red — the draft run writes a row
// (`rows.size` 1) and the published run that follows is served from it (`probe` 0).
test('a DEV-DRAFT carve is neither stored nor served', async () => {
  const cache = makeCache();

  const draftRun = makeIo(cache);
  await runDecomposeJob('mat-1', 'prof-a', 'CHAPTER ONE',
    OPTS(draftRun, { draftProbeDecomposer: 'A DRAFT PROMPT' }));
  assert.equal(draftRun.calls.probe, 1);
  assert.equal(cache.rows.size, 0, 'a draft carve must not enter the cache');
  assert.equal(cache.calls.get.length, 0, 'and a draft run must not even look');

  // The published run that follows pays its own way rather than inheriting the draft.
  const liveRun = makeIo(cache);
  await runDecomposeJob('mat-2', 'prof-a', 'CHAPTER ONE', OPTS(liveRun));
  assert.equal(liveRun.calls.probe, 1);
});

// classFraming is inert today — no route passes one — but it is an input to the carve that
// this key does not cover. The day the Intake's notes are wired in, the cache must turn
// itself OFF rather than serve a framing-blind carve.
//
// COUNTER-EXAMPLE, RUN 2026-09-16: removing `&& !opts.classFraming` from `cacheable` turns
// this red — the framed run stores a row (`rows.size` 1).
test('a carve with a classFraming block is neither stored nor served', async () => {
  const cache = makeCache();
  const framed = makeIo(cache);
  await runDecomposeJob('mat-1', 'prof-a', 'CHAPTER ONE',
    OPTS(framed, { classFraming: '=== THE CLASS ===\nsophomores' }));
  assert.equal(framed.calls.probe, 1);
  assert.equal(cache.rows.size, 0);
  assert.equal(cache.calls.get.length, 0);
});

// Only a Probe Decomposer payload may be served back. carved_by is checked on the way OUT
// as well as stamped on the way in, so a future second writer with a different carve shape
// cannot be handed to a professor by accident.
//
// COUNTER-EXAMPLE, RUN 2026-09-16: dropping `&& hit.carvedBy === PROBE_CARVE_CACHE_WRITER`
// from the hit guard turns this red — `probe` becomes 0 and the foreign payload is
// persisted to the material.
test('a row written by something OTHER than the probe carve is ignored', async () => {
  const cache = makeCache();
  const hash = sourceHashOf('CHAPTER ONE');
  cache.rows.set(`prof-a ${hash}`, {
    id: 'cache-x', hitCount: 0, carvedBy: 'some-future-writer',
    payload: { not: 'a probe carve' },
  });

  const io = makeIo(cache);
  await runDecomposeJob('mat-1', 'prof-a', 'CHAPTER ONE', OPTS(io));
  assert.equal(io.calls.probe, 1, 'a foreign row must not satisfy the lookup');
  assert.equal(io.stored[0].payload.depth_target, CARVE.depth_target,
    'the material gets a freshly carved payload, not the foreign row');
  assert.ok(!('not' in io.stored[0].payload), "and nothing of the foreign row's shape");
});

// The legacy fallback carve has a different payload shape and is not what this table holds.
//
// COUNTER-EXAMPLE, RUN 2026-09-16: dropping `payloadFromProbeCarve` from the store
// condition in server.js turns this red — the legacy payload is written to the cache and
// then served on the next upload.
test('a LEGACY fallback carve is never stored', async () => {
  const cache = makeCache();
  const io = makeIo(cache, { carveResult: { ok: false, reason: 'no_prompt' } });
  await runDecomposeJob('mat-1', 'prof-a', 'CHAPTER ONE', OPTS(io));
  assert.equal(io.calls.legacy, 1, 'the decline must still fall through to the legacy carve');
  assert.equal(cache.rows.size, 0, 'but the legacy carve must not enter the cache');
});

// =====================================================================
// 4. VISIBILITY AND FAILURE SHAPES
// =====================================================================
// A reused carve writes no token_usage row, so without a reuse counter cost analysis sees
// a carve that was free and concludes carves got cheaper.
//
// COUNTER-EXAMPLE, RUN 2026-09-16: deleting the `recordProbeCarveCacheHit` block from the
// hit path turns this red at `calls.hit.length` 0.
test('a cache hit is COUNTED on the row', async () => {
  const cache = makeCache();
  await runDecomposeJob('mat-1', 'prof-a', 'CHAPTER ONE', OPTS(makeIo(cache)));
  await runDecomposeJob('mat-2', 'prof-a', 'CHAPTER ONE', OPTS(makeIo(cache)));
  assert.equal(cache.calls.hit.length, 1);
  assert.equal(cache.calls.hit[0].previousHitCount, 0, 'the increment reads the stored count');
});

// A carve that was produced but LOST must not be remembered as served. Otherwise the
// professor's material is 'failed' while the cache holds a carve he never received, and the
// re-upload he is told to attempt is answered instantly with the carve behind the failure.
//
// COUNTER-EXAMPLE, RUN 2026-09-16: dropping `persisted &&` from the store condition turns
// this red — `rows.size` becomes 1 on a material that ended up 'failed'.
test('a carve whose persist failed is NOT remembered', async () => {
  const cache = makeCache();
  const io = makeIo(cache, { persistThrows: true });
  await runDecomposeJob('mat-1', 'prof-a', 'CHAPTER ONE', OPTS(io));
  assert.equal(io.calls.probe, 1);
  assert.equal(cache.rows.size, 0);
});

// The whole path must degrade to today's behavior when the helpers are absent — which is
// what a database without migration 103, or any older test double, looks like.
//
// COUNTER-EXAMPLE, RUN 2026-09-16: removing the
// `typeof io.db.getProbeCarveCacheEntry === 'function'` clause from `cacheable` alone does
// NOT turn this red — the try/catch around the lookup swallows the TypeError and the run
// falls through to a normal carve. Removing BOTH the clause and that catch does: the job
// throws out of a background job whose whole contract is that it never throws, and nothing
// is persisted. Worth knowing which of the two is actually load-bearing — it is the catch.
test('no cache helpers on the db → a normal carve, nothing thrown', async () => {
  const io = makeIo(null);
  await assert.doesNotReject(() => runDecomposeJob('mat-1', 'prof-a', 'CHAPTER ONE', OPTS(io)));
  assert.equal(io.calls.probe, 1);
  assert.equal(io.stored.length, 1);
});

// =====================================================================
// 5. THE PROJECT CARVE IS NOT CACHED
// =====================================================================
// Taylor ruled 2026-09-16 that the project path stays uncached: its carve varies with the
// project's scope description and the learner's gap map, and neither is in this key, so a
// hit there could serve one project's carve to a differently-scoped project. Two
// assertions, because they fail in different ways: the behavioral one catches a cache
// wired back in, and the source one catches a DORMANT half-cache that reads as working.
//
// COUNTER-EXAMPLE, RUN 2026-09-16: re-adding the cache read block to
// runDecomposeCore (restored from this branch's first commit) turns BOTH red — the second
// run comes back with `modelCalls` 1 and `cached: true`, and the source assertion names
// getProbeCarveCacheEntry in decompose-runner.js.
test('the PROJECT carve is not cached, even with the helpers in reach', async () => {
  const masterSchema = require('../../lib/master-gameplan-schema.js');
  const GOOD = {
    decomposed_source_material: 'Teaching prose for the source.',
    decomposition: [{
      unit_id: 'u1',
      label: 'One',
      depends_on: [],
      canonical_branch: { label: 'One', canonical_text: 'the kernel' },
      leaves: [{ leaf_key: 'u1.a', label: 'a term', kind: 'conceptual' }],
    }],
    links: [],
  };
  const cache = makeCache();
  const modelCalls = [];
  const silent = { log() {}, error() {} };

  // A project whose stored carve has been cleared, which is what a re-upload does.
  const makeDeps = () => ({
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
      async setProjectDecomposeStatus() { return { updated: true }; },
      // Deliberately IN REACH. The point is that the runner does not touch them.
      getProbeCarveCacheEntry: (...a) => cache.getProbeCarveCacheEntry(...a),
      putProbeCarveCacheEntry: (...a) => cache.putProbeCarveCacheEntry(...a),
      recordProbeCarveCacheHit: (...a) => cache.recordProbeCarveCacheHit(...a),
    },
    // RECORD THE TOOL NAME, not just "a call happened". The runner makes more than one
    // model call per decompose — the carve, then leaf-triage — and triage sits behind a
    // flag, so a bare count is 2 in an env with no .env and 4 with one. That is how this
    // test passed in a worktree (no .env) and failed in the main checkout (real .env).
    // Counting carves specifically is the claim being made anyway.
    async callModelWithTool(_sys, _msgs, tool) {
      modelCalls.push(tool && tool.name);
      return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'decompose_source', input: GOOD }] };
    },
  });

  // A PROJECT ID UNIQUE TO THIS FILE, and that is load-bearing rather than tidy.
  // decompose-runner keeps a module-level `_inFlight` Set keyed by projectId, and
  // node --test runs every unit file in ONE process — five other files already use
  // 'p1'. With a shared id the second call here returns `already_in_flight`, the model
  // is never called twice, and this test fails for a reason that has nothing to do with
  // caching. It passed alone and failed in the full run, which is exactly that shape.
  const PROJECT = 'p1-probe-carve-cache-isolation';
  const r1 = await runProjectDecompose({ projectId: PROJECT, userId: 'prof-a', deps: makeDeps(), logger: silent });
  assert.equal(r1.ran, true);
  const r2 = await runProjectDecompose({ projectId: PROJECT, userId: 'prof-a', deps: makeDeps(), logger: silent });

  const carves = modelCalls.filter((n) => n === 'decompose_source').length;
  assert.equal(carves, 2, 'the project carve pays every time — by design');
  assert.equal(r2.cached, undefined, 'and never reports a reuse');
  assert.equal(cache.calls.get.length, 0, 'it must not even consult the cache');
  assert.equal(cache.rows.size, 0, 'and must not populate it');

  // No DORMANT half-cache either. A cache nobody reads is worse than none: the next person
  // assumes it works. This catches the wiring coming back even if it is never reached.
  const runnerSrc = fs.readFileSync(path.join(__dirname, '../../lib/decompose-runner.js'), 'utf-8');
  assert.ok(
    !/ProbeCarveCache/.test(runnerSrc),
    'lib/decompose-runner.js must not touch the probe carve cache at all',
  );
});

// =====================================================================
// 6. ONE definition of "the same bytes"
// =====================================================================
// #273's attempt-budget reset and this cache both read this digest. The day they disagree,
// a project gets a fresh attempt budget for material the cache calls identical.
//
// COUNTER-EXAMPLE, RUN 2026-09-16: adding `.trim()` inside sourceHashOf turns the
// trailing-whitespace assertion red.
test('sourceHashOf is sha256 of the text exactly as extracted', () => {
  const crypto = require('node:crypto');
  const text = '=== source.md ===\nSome material.\n';
  assert.equal(sourceHashOf(text), crypto.createHash('sha256').update(text).digest('hex'));
  // No normalisation of any kind: whitespace is a real difference in the bytes the model
  // receives.
  assert.notEqual(sourceHashOf(text), sourceHashOf(`${text} `));
  // Empty / non-string is not a hash, it is "no answer" — an empty source read is
  // indistinguishable from a read error upstream and must never key a cache row.
  assert.equal(sourceHashOf(''), null);
  assert.equal(sourceHashOf(null), null);
});
