// plan-chunks.test.js — map-reduce decompose chunk planning (piece 2 of 5).
//
// The load-bearing property: a normal-sized source must plan to ONE chunk, so
// the 62-of-63 prod sources under 100k chars keep taking today's exact path.
// Everything else is about not handing the Decomposer a chunk it can't emit.

const test = require('node:test');
const assert = require('node:assert');
const {
  planChunks,
  CHUNK_TARGET,
  CHUNK_MIN,
  CHUNK_MAX,
} = require('../../lib/source-truncate.js');

const sized = (n, fill = 'word ') => fill.repeat(Math.ceil(n / fill.length)).slice(0, n);

function assertPlanCovers(plan, text) {
  assert.equal(plan[0].start, 0, 'plan must start at 0');
  assert.equal(plan[plan.length - 1].end, text.length, 'plan must reach the end of the source');
  for (let i = 1; i < plan.length; i += 1) {
    assert.equal(plan[i].start, plan[i - 1].end, `gap/overlap between chunk ${i - 1} and ${i}`);
  }
  for (const c of plan) {
    assert.ok(c.end > c.start, 'every chunk must be non-empty');
  }
}

// ---------------------------------------------------------------------------
// The no-regression property
// ---------------------------------------------------------------------------

// SUPERSEDED 2026-08-12. This used to assert that the proven 94,013-char source plans
// to ONE chunk, guarding against a CHUNK_MAX drop below a size proven end-to-end. That
// guard was anchored on ONE source's density: the proven run emitted 55,079 chars of
// decomposition from 94k chars in, far below the 595–740 tokens per 1k chars measured
// across all prod carves (scripts/measure_chunk_output_headroom.js). At the top of that
// band a 94k chunk emits ~70k tokens — past the decompose call's 64k budget, failing as
// 'truncated'. So 94k is proven for THAT source, not safe in general, and the binding
// invariant is the output budget rather than any proven input size. The assertion is
// re-pointed accordingly; it is not disabled.
test('every chunk fits the decompose output budget at worst-case density', () => {
  // The runner's max_tokens (lib/decompose-runner.js) and the worst density measured
  // across real carves. Deliberately duplicated rather than imported: this test is the
  // tripwire for the two constants drifting apart.
  const DECOMPOSE_MAX_TOKENS = 64000;
  const WORST_TOKENS_PER_1K_CHARS = 740;

  const projected = (CHUNK_MAX / 1000) * WORST_TOKENS_PER_1K_CHARS;
  assert.ok(
    projected <= DECOMPOSE_MAX_TOKENS,
    `a full-size chunk (${CHUNK_MAX} chars) projects to ~${Math.round(projected)} output `
    + `tokens, over the ${DECOMPOSE_MAX_TOKENS} budget — a dense source at this size `
    + 'would truncate. Lower CHUNK_MAX or raise the runner\'s max_tokens.',
  );
  assert.ok(CHUNK_TARGET < CHUNK_MAX, 'the aim must sit below the hard cap');
});

test('the previously-proven 94k source now splits rather than truncating', () => {
  const plan = planChunks(sized(94013));
  assert.ok(plan.length > 1, 'a 94k source must no longer be handed over as one chunk');
  // Counter-example: fails if CHUNK_MAX creeps back above 94k, which would re-expose
  // the two prod sources at 94,013 and 99,031 chars to a truncated carve.
});

test('a typical prod source (30k avg) plans to ONE chunk', () => {
  const plan = planChunks(sized(30000));
  assert.equal(plan.length, 1);
  // Counter-example: fails if chunking triggers on ordinary sources.
});

test('exactly CHUNK_MAX plans to one chunk; one char more splits', () => {
  assert.equal(planChunks(sized(CHUNK_MAX)).length, 1);
  assert.ok(planChunks(sized(CHUNK_MAX + 1)).length > 1);
  // Counter-example: an off-by-one at the split threshold.
});

test('empty and tiny sources return a single valid chunk', () => {
  const empty = planChunks('');
  assert.equal(empty.length, 1);
  assert.equal(empty[0].start, 0);
  assert.equal(empty[0].end, 0);
  assert.equal(planChunks('hi').length, 1);
  assert.doesNotThrow(() => planChunks(null));
  assert.doesNotThrow(() => planChunks(undefined));
  // Counter-example: len(0) / null crash on a source-less project.
});

// ---------------------------------------------------------------------------
// The Isaiah shape — many headings, oversized total
// ---------------------------------------------------------------------------

test('31 chapters of ~6.5k each → a handful of chunks, each within the cap, labelled', () => {
  let text = '';
  for (let ch = 36; ch <= 66; ch += 1) {
    text += `# Chapter ${ch}\n` + sized(6500) + '\n\n';
  }
  const plan = planChunks(text);

  assert.ok(plan.length >= 2, 'a 200k source must split');
  assert.ok(plan.length <= 5, `expected a handful of chunks, got ${plan.length}`);
  assertPlanCovers(plan, text);
  for (const c of plan) {
    assert.ok(c.end - c.start <= CHUNK_MAX, `chunk of ${c.end - c.start} exceeds CHUNK_MAX`);
  }
  assert.match(plan[0].label, /# Chapter 36/, 'first chunk should be labelled by its opening heading');
  assert.ok(plan[1].label, 'later chunks starting on a heading must carry a label');
  // Counter-example: fails if merging is absent (31 one-chapter chunks = 31
  // forced model calls) or if merging ignores the cap (a chunk that truncates).
});

// ---------------------------------------------------------------------------
// The two pathological heading shapes
// ---------------------------------------------------------------------------

test('heading-per-verse (hundreds of tiny sections) merges up to the target', () => {
  let text = '';
  for (let i = 1; i <= 400; i += 1) text += `## v${i}\n` + sized(600) + '\n\n';
  const plan = planChunks(text);
  assertPlanCovers(plan, text);
  assert.ok(plan.length <= 5, `400 tiny sections should merge, got ${plan.length} chunks`);
  for (const c of plan) assert.ok(c.end - c.start <= CHUNK_MAX);
  // Counter-example: fails if each heading becomes its own chunk — the
  // "structurally present, worthless as boundaries" case Taylor flagged.
});

test('two headings across 200k (one giant section) splits internally', () => {
  const text = '# Part One\n' + sized(150000) + '\n\n# Part Two\n' + sized(60000);
  const plan = planChunks(text);
  assertPlanCovers(plan, text);
  for (const c of plan) {
    assert.ok(c.end - c.start <= CHUNK_MAX, `oversized section was not split (${c.end - c.start})`);
  }
  // Counter-example: fails if a single heading section is trusted to be
  // chunk-sized — it would blow the output cap on its own.
});

test('no headings at all → size windows, still covering the whole source', () => {
  const text = ('sentence here. ').repeat(20000); // ~300k, no headings
  const plan = planChunks(text);
  assertPlanCovers(plan, text);
  assert.ok(plan.length >= 3);
  for (const c of plan) {
    assert.ok(c.end - c.start <= CHUNK_MAX);
    assert.equal(c.label, null, 'a headingless chunk has no label to report');
  }
  // Counter-example: fails if the headingless path is missing and a wall of
  // prose becomes one un-decomposable chunk.
});

test('a single unbroken paragraph larger than the cap still advances (no infinite loop)', () => {
  const text = 'x'.repeat(400000); // no newlines anywhere
  const plan = planChunks(text);
  assertPlanCovers(plan, text);
  for (const c of plan) assert.ok(c.end - c.start <= CHUNK_MAX);
  // Counter-example: fails (hangs) if splitBySize can return a cut <= cursor
  // when no paragraph break exists in the window. An infinite loop here would
  // hang the design turn — the exact failure mode this whole build fixes.
});

// ---------------------------------------------------------------------------
// Runt tail
// ---------------------------------------------------------------------------

test('a runt final chunk is folded into the previous one when there is room', () => {
  // Two big sections plus a tiny trailing one. Sized RELATIVE to CHUNK_MAX so the
  // fixture keeps testing what it means to: the big sections must each stand alone
  // while still leaving room for the runt to merge. Hardcoded sizes silently stopped
  // doing that when CHUNK_MAX dropped 120000 → 85000 (the sections landed exactly on
  // the cap, so no room remained and the runt had nowhere to go).
  const big = CHUNK_MAX - 10000;
  const text =
    '# A\n' + sized(big) + '\n\n' +
    '# B\n' + sized(big) + '\n\n' +
    '# C\n' + sized(2000);
  const plan = planChunks(text);
  assertPlanCovers(plan, text);
  const last = plan[plan.length - 1];
  assert.ok(
    last.end - last.start >= CHUNK_MIN || plan.length === 1,
    `runt tail of ${last.end - last.start} chars should have been merged`,
  );
  // Counter-example: fails if runts are left standing — a 2k final chunk would
  // burn a whole forced high-output model call for almost no content.
});

test('preamble before the first heading is not dropped', () => {
  const text = sized(60000) + '\n\n# First Heading\n' + sized(90000);
  const plan = planChunks(text);
  assertPlanCovers(plan, text);
  assert.equal(plan[0].start, 0, 'the pre-heading preamble must be covered');
  // Counter-example: fails if section bounds start at headings[0].index and
  // silently discard everything above it.
});

test('respects explicit opts overrides', () => {
  const text = sized(50000);
  const plan = planChunks(text, { target: 10000, min: 4000, max: 12000 });
  assert.ok(plan.length >= 4, 'a smaller cap must produce more chunks');
  assertPlanCovers(plan, text);
  for (const c of plan) assert.ok(c.end - c.start <= 12000);
  // Counter-example: fails if the constants are hardcoded past the opts — which
  // would make the band untestable at small sizes.
});
