// ── Concept tagger + concept-keyed catalog lookup ───────────────────────────
//
// The load-bearing claims under test, in order of what they cost if wrong:
//
//   1. An invented concept id is DISCARDED, never persisted. A fabricated tag is
//      indistinguishable from a real one at lookup time and would confidently route
//      a learner to an unrelated problem.
//   2. The tagger NEVER throws. It runs between a successful carve and its persist;
//      anything that escapes costs a learner the carve they are waiting on.
//   3. The material-keyed fallback still works. Reynolds' DFS material is the only
//      probe with authored coverage, and it has no tags — shipping the concept path
//      without the fallback would have been a straight regression.
//
// COUNTER-EXAMPLES (characterization discipline, CLAUDE.md): these fail if someone
// drops the isConceptId filter from cleanConceptIds, removes the try/catch around
// the model call, deletes the CATALOG branch from lookupProblems before tagging has
// run over live materials, or lets applyTags write an empty `concepts: []`.

const test = require('node:test');
const assert = require('node:assert');

const {
  tagPrinciples, applyTags, tagAndApply, MAX_CONCEPTS_PER_PRINCIPLE,
} = require('../../lib/concept-tagger');
const { isConceptId, CONCEPT_IDS, CONCEPTS } = require('../../lib/concept-bank');
const {
  lookupProblems, hasCoverage, BY_CONCEPT, DFS_WITH_MEMOIZATION,
} = require('../../lib/misconception-catalog');

function payloadWith(...ids) {
  return {
    principle_hierarchy: ids.map((id) => ({ id, label: `Principle ${id}` })),
  };
}

// A stub standing in for callModelWithTool: returns whatever tool input it is told
// to, in the Anthropic response shape the real wrapper produces.
function fakeModel(tags, { throws = false } = {}) {
  return async () => {
    if (throws) throw new Error('simulated model failure');
    return {
      content: [{ type: 'tool_use', name: 'tag_principles', input: { tags } }],
    };
  };
}

// ── The concept bank itself ─────────────────────────────────────────────────

test('concept ids are unique and stable-shaped', () => {
  assert.strictEqual(new Set(CONCEPT_IDS).size, CONCEPT_IDS.length, 'duplicate concept id');
  for (const c of CONCEPTS) {
    assert.match(c.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${c.id}: ids are kebab-case and persisted — do not rename`);
    assert.ok(c.name && c.blurb, `${c.id}: needs a name and a blurb (the blurb is what the tagger matches on)`);
  }
});

test('every concept the catalog is keyed by exists in the bank', () => {
  for (const conceptId of Object.keys(BY_CONCEPT)) {
    assert.ok(
      isConceptId(conceptId),
      `${conceptId}: the catalog is keyed by a concept the bank does not define, so nothing can ever tag it`,
    );
  }
});

// ── The closed list is actually closed ──────────────────────────────────────

test('an invented concept id is discarded, not persisted', async () => {
  const tags = await tagPrinciples(
    payloadWith('P1'),
    fakeModel([{ principle_id: 'P1', concept_ids: ['dynamic-programming-magic', 'base-cases'] }]),
  );
  assert.deepStrictEqual(
    tags, { P1: ['base-cases'] },
    'the fabricated id must be dropped; only the real one survives',
  );
});

test('a principle tagged ONLY with invented ids ends up untagged', async () => {
  const tags = await tagPrinciples(
    payloadWith('P1'),
    fakeModel([{ principle_id: 'P1', concept_ids: ['not-a-concept', 'also-fake'] }]),
  );
  assert.deepStrictEqual(tags, {}, 'no real id means no tag — belief-only, not a wrong route');
});

test('no-match is a real outcome, not an error', async () => {
  const tags = await tagPrinciples(payloadWith('P1'), fakeModel([{ principle_id: 'P1', concept_ids: [] }]));
  assert.deepStrictEqual(tags, {});
});

test('an echoed principle id we never sent is rejected', async () => {
  const tags = await tagPrinciples(
    payloadWith('P1'),
    fakeModel([{ principle_id: 'P9', concept_ids: ['base-cases'] }]),
  );
  assert.deepStrictEqual(tags, {}, 'a tag keyed to a principle not in the hierarchy is unreadable later');
});

test('duplicate ids collapse and the per-principle cap holds', async () => {
  const many = ['base-cases', 'base-cases', 'memo-key-state', 'tabulation-order', 'dijkstra'];
  const tags = await tagPrinciples(
    payloadWith('P1'),
    fakeModel([{ principle_id: 'P1', concept_ids: many }]),
  );
  assert.strictEqual(new Set(tags.P1).size, tags.P1.length, 'duplicates must collapse');
  assert.ok(
    tags.P1.length <= MAX_CONCEPTS_PER_PRINCIPLE,
    `a wide tag set widens the candidate pool past where matches stay checkable (cap ${MAX_CONCEPTS_PER_PRINCIPLE})`,
  );
});

// ── Fail-soft: this runs between a good carve and its persist ───────────────

test('a model failure degrades to no tags and never throws', async () => {
  const tags = await tagPrinciples(payloadWith('P1'), fakeModel([], { throws: true }));
  assert.deepStrictEqual(tags, {});
});

test('a response with no tool_use degrades to no tags', async () => {
  const tags = await tagPrinciples(payloadWith('P1'), async () => ({ content: [{ type: 'text', text: 'hi' }] }));
  assert.deepStrictEqual(tags, {});
});

test('an empty or malformed hierarchy skips the model call entirely', async () => {
  let called = false;
  const spy = async () => { called = true; return { content: [] }; };
  assert.deepStrictEqual(await tagPrinciples({}, spy), {});
  assert.deepStrictEqual(await tagPrinciples({ principle_hierarchy: 'nope' }, spy), {});
  assert.deepStrictEqual(await tagPrinciples(null, spy), {});
  assert.strictEqual(called, false, 'no principles means nothing to tag — do not pay for a call');
});

test('tagAndApply never throws, even when everything is wrong', async () => {
  assert.strictEqual(await tagAndApply(null, null), 0);
  assert.strictEqual(await tagAndApply({}, fakeModel([], { throws: true })), 0);
});

// ── Applying tags to the payload ────────────────────────────────────────────

test('applyTags writes concepts in place and leaves untagged principles bare', () => {
  const payload = payloadWith('P1', 'P2');
  const count = applyTags(payload, { P1: ['base-cases'] });

  assert.strictEqual(count, 1);
  assert.deepStrictEqual(payload.principle_hierarchy[0].concepts, ['base-cases']);
  assert.ok(
    !('concepts' in payload.principle_hierarchy[1]),
    'an unmatched principle gets NO key — absent and empty must not mean the same thing',
  );
});

// ── Dual lookup — the concept path and the material fallback ────────────────

test('concept tags find authored problems with no materialId at all', () => {
  const problems = lookupProblems(null, null, ['tabulation-order']);
  assert.ok(problems.length > 0, 'this is the whole point: coverage without knowing the upload');
  assert.ok(problems.every((p) => p.id && p.discriminates));
});

test('the material fallback still works for an untagged carve', () => {
  // Reynolds' DFS material, which has no tags. Deleting the CATALOG branch from
  // lookupProblems before tagging has run over live materials breaks exactly this.
  const problems = lookupProblems(DFS_WITH_MEMOIZATION, 'P10');
  assert.ok(problems.length > 0, 'the only probe with authored coverage must not regress');
});

test('a problem authored under two concepts is not offered twice', () => {
  const problems = lookupProblems(null, null, Object.keys(BY_CONCEPT));
  const ids = problems.map((p) => p.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'a duplicate reads to the matcher as corroboration');
});

test('unknown concepts fall through to the material key rather than returning nothing', () => {
  const problems = lookupProblems(DFS_WITH_MEMOIZATION, 'P10', ['string-matching']);
  assert.ok(problems.length > 0, 'a tag with no authored problems must not suppress the fallback');
});

test('hasCoverage is true on a tagged carve whose material is not in the catalog', () => {
  assert.strictEqual(hasCoverage('some-brand-new-material', ['memo-key-state']), true);
  // A concept id that is not in the catalog at all. This used to be a real but
  // unauthored concept ('string-matching'); as of 2026-08-20 all 42 are authored,
  // so the negative case needs an id that will never resolve. Deliberately not a
  // bank id either — the assertion is about the catalog lookup, not the bank.
  assert.strictEqual(hasCoverage('some-brand-new-material', ['not-a-real-concept']), false);
  assert.strictEqual(hasCoverage(DFS_WITH_MEMOIZATION), true, 'the old two-arg form must keep working');
});
