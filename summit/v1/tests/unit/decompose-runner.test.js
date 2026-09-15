// Unit tests for lib/decompose-runner.js — the headless at-creation Decomposer
// (shared-todo #256, pipeline re-order).
//
// The three properties that matter, and why each one is here:
//   1. STANDARD-BLIND. The whole point of #256. The turn must carry no learner
//      conversation and no mastery standard — the carve is derived from the source
//      alone. Asserted structurally (one content-free user message), not by reading
//      prompt wording.
//   2. NEVER THROWS. It runs detached from any request, so an escaped rejection is a
//      process-level event. Every failure returns {ran:false, reason}.
//   3. THE FALLBACK STAYS INTACT. Nothing is stored on any failure path, so the
//      in-handler decompose gate carves on demand exactly as it did before.
//
// Run: node --test tests/unit/decompose-runner.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { runProjectDecompose, scheduleProjectDecompose } = require('../../lib/decompose-runner.js');
const masterSchema = require('../../lib/master-gameplan-schema.js');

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

function toolMessage(input) {
  return {
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', name: 'decompose_source', input }],
  };
}

// A db double with just the reads/writes the runner touches. `stored` captures the
// atomic write so tests can assert on what would land in Postgres.
function makeDeps({ sourceText = 'SOURCE TEXT', payload = GOOD_PAYLOAD, prose = null, decomp = null, calls, storeThrows = false } = {}) {
  const stored = {};
  return {
    deps: {
      decomposeSplitEnabled: true,
      DECOMPOSE_SOURCE_TOOL_SCHEMA: { type: 'object', properties: {} },
      validateDecomposePayload: masterSchema.validateDecomposePayload,
      db: {
        async getProjectDecomposedSource() { return prose; },
        async getProjectDecomposition() { return decomp; },
        async getProjectSourceText() { return sourceText; },
        async getProject() { return { scopeDescription: 'a scope' }; },
        async listProjectSourceFiles() { return [{ filename: 'source.md' }]; },
        async listProjectMemories() { return null; },
        async setProjectDecomposeOutput(projectId, args) {
          if (storeThrows) throw new Error('write failed');
          Object.assign(stored, { projectId, ...args });
          return { updated: true };
        },
      },
      async callModelWithTool(systemPrompt, messages, tool, options) {
        if (calls) calls.push({ systemPrompt, messages, tool, options });
        return toolMessage(typeof payload === 'function' ? payload(calls ? calls.length : 1) : payload);
      },
    },
    stored,
  };
}

const silent = { log() {}, error() {} };

test('happy path: carves and stores prose + decomposition + links atomically', async () => {
  const calls = [];
  const { deps, stored } = makeDeps({ calls });
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.ran, true);
  assert.equal(stored.prose, 'Teaching prose for the source.');
  assert.equal(stored.decomposition.length, 1);
  assert.deepEqual(stored.links, []);
});

// #256's defining property. CE: fails the moment someone threads a session transcript
// or an intake summary into this turn — which is exactly the standard-dependent carve
// the todo reverses (contract #197).
test('STANDARD-BLIND: the turn carries exactly one content-free user message', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls });
  await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].messages.length, 1);
  assert.equal(calls[0].messages[0].role, 'user');
  // No standard, no goal, no learner words anywhere in the turn's messages.
  const asText = JSON.stringify(calls[0].messages).toLowerCase();
  assert.equal(asText.includes('standard_of_mastery'), false);
  assert.equal(asText.includes('mastery'), false);
});

test('the decompose turn is labelled separately for cost tracking', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls });
  await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(calls[0].options.endpoint, 'decompose-runner');
  assert.equal(calls[0].options.max_tokens, 128000);
});

// CE: fails if anyone reverts the carve to AGENT_CONFIG.synthesis (claude-haiku-4-5) by
// dropping the per-call-site model override, or moves `effort` to the top level where the
// API ignores it silently. Both are silent regressions — the carve still succeeds, just
// on a weaker model or at default effort, and nothing surfaces until the pedagogy is worse
// downstream. Pinned 2026-08-13 when Taylor moved the Master Decomposer to Opus 5.
test('the decompose turn runs on Opus 5 at medium effort', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls });
  await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(calls[0].options.model, 'claude-opus-5');
  assert.deepEqual(calls[0].options.output_config, { effort: 'medium' });
  assert.equal(calls[0].options.effort, undefined, 'effort must live inside output_config');
});

// ---------------------------------------------------------------------------
// THE TWO SILENCE FIXES (2026-09-15) — why the carve stopped being killed mid-flight
// ---------------------------------------------------------------------------
// Measured cause, not a guess. decompose_diag on real production runs showed max_gap_ms
// reaching 166,681 on a carve that then COMPLETED, against a 180,000ms idle watchdog —
// so the watchdog was hanging up on live calls, and every retry we paid for was our own.
// Two independent sources of that silence, both documented API defaults:
//
//   1. On Opus 5, thinking.display defaults to 'omitted' (it was 'summarized' on Opus
//      4.6). Thinking runs and bills identically; the blocks just arrive empty, so a
//      long reasoning pass is indistinguishable from a dead stream.
//   2. Tool inputs are BUFFERED server-side by default. This carve puts ~15,000 output
//      tokens inside one tool input, so the buffer window is the silence.
//
// These two tests are what stop either from being quietly dropped in a cleanup pass —
// neither has a visible symptom until carves start timing out again weeks later.

// CE: remove `thinking` from the call site, or change display to 'omitted'. Asserting
// the DISPLAY rather than merely that thinking exists is the point: thinking is already
// on by default on Opus 5, so a test that only checked `thinking !== undefined` would
// pass while the stream went right back to looking dead.
test('the carve asks for summarized thinking, not the silent default', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls });
  await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.deepEqual(calls[0].options.thinking, { type: 'adaptive', display: 'summarized' });
});

// CE: drop eager_input_streaming from the tool definition. It is a field on the TOOL,
// not on options — asserting it in the wrong place is how this silently stops applying.
test('the carve streams its tool input instead of waiting for the whole buffer', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls });
  await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(calls[0].tool.eager_input_streaming, true,
    'eager_input_streaming belongs on the tool object, not on options');
});

// CE: remove the `stop_reason === 'max_tokens'` line from extractToolInput. This is the
// guard eager streaming made necessary: with buffering, a truncated call arrived as a
// MISSING tool block and was caught by the shape check. Without buffering, the SDK's
// tolerant parser can return a real object that is simply missing half the carve — and
// a partial principle hierarchy can be SCHEMA-VALID, because the units it kept are
// well-formed and the ones it lost are just absent. Nothing downstream can tell a short
// source from a cut-off one, so it has to be rejected here.
test('a truncated carve is refused, even though it arrives as a well-formed object', async () => {
  const { deps, stored } = makeDeps({});
  // The shape eager streaming makes possible and buffering never did: stop_reason says
  // the model was cut off, and the tool block is present with a VALID payload anyway.
  deps.callModelWithTool = async () => ({
    stop_reason: 'max_tokens',
    content: [{ type: 'tool_use', name: 'decompose_source', input: GOOD_PAYLOAD }],
  });
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.reason, 'truncated', 'a max_tokens stop is truncation, whatever arrived with it');
  assert.deepEqual(stored, {}, 'and nothing is stored');
});

// CE: fails if anyone drops `stream: true` while max_tokens stays high, or raises
// max_tokens on a non-streaming call. The Anthropic SDK throws client-side — before
// any network request — when a NON-streaming call projects past its 10-minute default
// timeout: 3600 * max_tokens / 128000 > 600, i.e. above 21,333
// (node_modules/@anthropic-ai/sdk/client.js, _calculateNonstreamingTimeout). #256
// shipped 32000 without streaming, so the headless carve threw on every single run for
// two weeks and reported the generic 'model_failed'.
//
// The invariant is the PAIR, not either value alone — asserting only max_tokens would
// pass the moment someone removed the streaming flag, which is the exact regression
// that costs another two silent weeks.
test('a high max_tokens is always paired with streaming (else every call throws)', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls });
  await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  const { max_tokens: maxTokens, stream } = calls[0].options;
  const withinNonStreamingCeiling = (3600 * maxTokens) / 128000 <= 600;
  assert.ok(
    stream === true || withinNonStreamingCeiling,
    `max_tokens=${maxTokens} exceeds the 21,333 non-streaming ceiling and stream is `
    + `${stream} — the SDK will throw before the request is sent. Keep stream: true, `
    + 'or drop max_tokens to 21000.',
  );
});

// ---------------------------------------------------------------------------
// Idempotence + the guards that keep a warm start cheap
// ---------------------------------------------------------------------------
test('already decomposed → no model call at all', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls, prose: 'stored', decomp: [{ unit_id: 'u1' }] });
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.ran, false);
  assert.equal(r.reason, 'already_decomposed');
  assert.equal(calls.length, 0);
});

// CE: fails if the pre-check ever collapses a read ERROR into "absent" — the #187
// cost loop, where a transient blip triggers a forced 32k Opus call.
test('a pre-check READ ERROR skips the run (never re-carves on a blip)', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls });
  deps.db.getProjectDecomposition = async () => { throw new Error('read replica lag'); };
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.ran, false);
  assert.equal(r.reason, 'precheck_read_error');
  assert.equal(calls.length, 0);
});

test('source-less project → no model call, no error', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls, sourceText: '' });
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.reason, 'no_source');
  assert.equal(calls.length, 0);
});

test('flag off → does nothing', async () => {
  const { deps } = makeDeps({});
  deps.decomposeSplitEnabled = false;
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.reason, 'flag_off');
});

// ---------------------------------------------------------------------------
// Failure paths — nothing stored, nothing thrown, gate left as the backstop
// ---------------------------------------------------------------------------
test('an INVALID #258 payload is never stored', async () => {
  const bad = { ...GOOD_PAYLOAD, decomposition: [{ unit_id: 'u1', label: 'One', depends_on: [] }] }; // no branch/leaves
  const { deps, stored } = makeDeps({ payload: bad });
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.ran, false);
  assert.equal(r.reason, 'decomposition_invalid');
  assert.deepEqual(stored, {});
});

test('a model throw returns a reason, never propagates', async () => {
  const { deps, stored } = makeDeps({});
  deps.callModelWithTool = async () => { throw new Error('anthropic 529'); };
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.reason, 'model_failed');
  assert.deepEqual(stored, {});
});

test('a truncated turn (no tool block) is reported as truncated, not stored', async () => {
  const { deps, stored } = makeDeps({});
  deps.callModelWithTool = async () => ({ stop_reason: 'max_tokens', content: [] });
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.reason, 'truncated');
  assert.deepEqual(stored, {});
});

// CE: fails if the validator dep is ever allowed to be optional — an unvalidated carve
// that stores is the silent-store → approve-409 dead-end #258's gate exists to close.
test('a missing validator fails CLOSED', async () => {
  const { deps, stored } = makeDeps({});
  delete deps.validateDecomposePayload;
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.reason, 'validator_unwired');
  assert.deepEqual(stored, {});
});

test('a store failure is reported, not thrown', async () => {
  const { deps } = makeDeps({ storeThrows: true });
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.reason, 'store_failed');
});

// ---------------------------------------------------------------------------
// Map-reduce: chunks run BACK-TO-BACK in this process (the #256 latency claim)
// ---------------------------------------------------------------------------
// CE: fails if the loop ever stops handing each chunk what the previous ones produced.
// That carry-forward is the entire reason the chunks are sequential — without it a
// later chunk cannot write depends_on against a unit from a chapter it never read.
test('a large source runs every chunk then a reconcile, carrying units forward', async () => {
  const calls = [];
  // Big enough to plan to multiple chunks (CHUNK_MAX is 120k).
  const bigSource = ('paragraph of source material.\n\n'.repeat(4000) + '\n\n').repeat(3);
  const payloadFor = (n) => ({
    decomposed_source_material: `prose chunk ${n}`,
    decomposition: [
      {
        unit_id: `u${n}`,
        label: `Unit ${n}`,
        depends_on: [],
        canonical_branch: { label: `Unit ${n}`, canonical_text: `kernel ${n}` },
        leaves: [{ leaf_key: `u${n}.a`, label: 'term', kind: 'conceptual' }],
      },
    ],
    links: [],
  });
  const { deps, stored } = makeDeps({ calls, sourceText: bigSource, payload: payloadFor });
  const r = await runProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent });
  assert.equal(r.ran, true);
  assert.ok(r.chunks > 1, `expected a chunked plan, got ${r.chunks}`);
  // One turn per chunk PLUS the reconcile stitch.
  assert.equal(calls.length, r.chunks + 1);
  // The second chunk's context must name the first chunk's unit.
  assert.ok(calls[1].systemPrompt.includes('u1'), 'chunk 2 did not receive the carry-forward');
  // The reconcile output REPLACES the per-chunk units; the prose is joined.
  assert.equal(stored.decomposition.length, 1);
  assert.ok(stored.prose.includes('prose chunk 1'));
  assert.ok(stored.prose.split('\n\n').length > 1);
});

// ---------------------------------------------------------------------------
// scheduleProjectDecompose — the debounce + the designed-project guard
// ---------------------------------------------------------------------------
// CE: fails if the timer stops resetting per call — which is the multi-file upload bug
// (three files → the first carve runs on a third of the material, the rest skip).
test('a burst of uploads coalesces into ONE carve', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls });
  deps.db.getProject = async () => ({ masterGameplan: null });
  scheduleProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent, delayMs: 20 });
  scheduleProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent, delayMs: 20 });
  scheduleProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent, delayMs: 20 });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(calls.length, 1);
});

// CE: fails if the guard is dropped — re-carving a live course renumbers the unit_ids
// its sessions, its fluency word bank and the learner's own production all hang off.
test('a source added to a DESIGNED project never re-carves', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls });
  let cleared = false;
  deps.db.getProject = async () => ({ masterGameplan: { curriculum: [] } });
  deps.db.clearProjectDecomposeOutput = async () => { cleared = true; };
  scheduleProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent, delayMs: 10 });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(calls.length, 0);
  assert.equal(cleared, false);
});

// A source change on an UNDESIGNED project must clear the stale carve first, or the
// already-decomposed check would skip and leave a decomposition describing the old source.
test('a source change on an undesigned project clears the stale carve, then re-carves', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls, prose: 'stale', decomp: [{ unit_id: 'old' }] });
  let cleared = false;
  deps.db.getProject = async () => ({ masterGameplan: null });
  deps.db.clearProjectDecomposeOutput = async () => {
    cleared = true;
    deps.db.getProjectDecomposedSource = async () => null;
    deps.db.getProjectDecomposition = async () => null;
  };
  scheduleProjectDecompose({ projectId: 'p1', userId: 'u1', deps, logger: silent, delayMs: 10 });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(cleared, true);
  assert.equal(calls.length, 1);
});


// =====================================================================
// Migration 100 — the carve must NAME ITS OWNER
// =====================================================================
// The decompose runs outside any session, so token_usage rows for it carry no
// session_id. The subscription spend cap (migration 099) attributed spend by
// joining token_usage to sessions, which meant the carve was INVISIBLE to it.
//
// Measured in production 2026-09-04: one carve attempt cost $0.445 (Opus 5,
// 14,267 output tokens, 296s) and carves retry — so a single project setup
// could burn 11% of a subscriber's $10 monthly cap without the cap noticing.
// Over two hours of real use, $0.445 went unattributed against $0.150 counted.
//
// callModelWithTool forwards options.userId to the usage row, so passing it
// here is the whole fix. Taylor ruled 2026-09-04 that this spend must count.
//
// Counter-example: fails the moment the carve stops passing userId — which is a
// silent regression, because the carve still works perfectly and only the
// BILLING goes quiet.
test('the carve passes userId so its cost counts against the spend cap', async () => {
  const calls = [];
  const { deps } = makeDeps({ calls });
  await runProjectDecompose({ projectId: 'p1', userId: 'u-owner', deps, logger: silent });

  assert.ok(calls.length > 0, 'the model should have been called');
  for (const c of calls) {
    assert.equal(
      c.options && c.options.userId, 'u-owner',
      'every carve call must name its owner, or its spend escapes the cap',
    );
  }
});
