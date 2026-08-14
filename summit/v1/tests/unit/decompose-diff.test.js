// Unit tests for the Master-Decomposer prompt-comparison rig (lib/decompose-diff.js).
//
// WHY THIS EXISTS: the rig's whole value is that Scott can look at its output and
// believe it. The judgment lives in ONE place — matchUnits, which decides whether two
// independently-carved unit sets describe the same material — and every finding the
// report states ("your edit merged these three", "this one got dropped") is that
// function's answer rendered in words. A wrong match does not error; it prints a
// confident, plausible, false claim about a prompt edit, which is worse than printing
// nothing. So the matcher is what gets pinned.
//
// Every test below is on the PURE half. The model calls are not mocked and not tested
// here — running the carve is `runDecomposeDiff`, whose correctness rests on
// production's own runOneTurn (already covered by tests/unit/decompose-runner.test.js)
// plus the live API. That is the honest floor: these tests prove the rig REPORTS
// correctly on carves it is handed, not that it obtains the right carves.

const { test } = require('node:test');
const assert = require('node:assert');

const {
  diffCarves, matchUnits, summarize, maxDepth, normalizeLabel,
} = require('../../lib/decompose-diff.js');

// Terse builders — a unit with the fields the matcher actually reads.
const unit = (id, label, leaves = [], depends_on = []) => ({
  unit_id: id,
  label,
  depends_on,
  canonical_branch: { label, canonical_text: `text for ${label}` },
  leaves: leaves.map((k) => ({ leaf_key: k, label: k.replace(/_/g, ' '), kind: 'conceptual' })),
});
const carve = (units, links = [], prose = 'prose') => ({ units, links, prose });

// ---------------------------------------------------------------------------
// normalizeLabel — the thing that stops cosmetic differences reading as real ones
// ---------------------------------------------------------------------------
test('normalizeLabel collapses case, punctuation and whitespace', () => {
  assert.strictEqual(normalizeLabel('Overlapping Subproblems.'), 'overlapping subproblems');
  assert.strictEqual(normalizeLabel('  overlapping   subproblems  '), 'overlapping subproblems');
  assert.strictEqual(normalizeLabel('Overlapping-Subproblems'), 'overlapping subproblems');
  // COUNTER-EXAMPLE: this test fails if someone "simplifies" normalizeLabel to a bare
  // toLowerCase(), which would report every trailing-period difference as a relabel.
});

test('normalizeLabel is total — non-strings become empty, never throw', () => {
  assert.strictEqual(normalizeLabel(undefined), '');
  assert.strictEqual(normalizeLabel(null), '');
  assert.strictEqual(normalizeLabel(42), '');
  // A carve that failed validation reaches this code with malformed units by design
  // (runOneTurn now returns the payload on the invalid path) — the summarizer must
  // survive exactly the input the reader most wants summarized.
});

// ---------------------------------------------------------------------------
// maxDepth — the "did the edit flatten the build order" number
// ---------------------------------------------------------------------------
test('maxDepth measures the longest depends_on chain', () => {
  const units = [
    unit('U1', 'a'),
    unit('U2', 'b', [], ['U1']),
    unit('U3', 'c', [], ['U2']),
    unit('U4', 'd', [], ['U1']),
  ];
  assert.strictEqual(maxDepth(units), 3);   // U1 → U2 → U3
});

test('maxDepth terminates on a CYCLIC depends_on instead of blowing the stack', () => {
  // The #258 validator rejects cycles, but an INVALID payload is exactly what the rig
  // hands this function — so a cycle here is reachable in normal operation.
  // COUNTER-EXAMPLE: this test fails (stack overflow) if the visited-set guard is
  // replaced with naive recursion.
  const units = [
    unit('U1', 'a', [], ['U2']),
    unit('U2', 'b', [], ['U1']),
  ];
  const d = maxDepth(units);
  assert.ok(Number.isFinite(d), 'must return a finite depth, not recurse forever');
});

test('maxDepth ignores a dangling dependency rather than counting it', () => {
  const units = [unit('U1', 'a', [], ['NOPE'])];
  assert.strictEqual(maxDepth(units), 1);
});

// ---------------------------------------------------------------------------
// summarize
// ---------------------------------------------------------------------------
test('summarize counts units, leaves, roots and prose', () => {
  const c = carve([
    unit('U1', 'a', ['l1', 'l2']),
    unit('U2', 'b', ['l3'], ['U1']),
  ], [{ from_unit_id: 'U1', to_unit_id: 'U2' }], 'xxxx');
  const s = summarize(c);
  assert.strictEqual(s.units, 2);
  assert.strictEqual(s.leaves, 3);
  assert.strictEqual(s.roots, 1);          // only U1 has no dependencies
  assert.strictEqual(s.links, 1);
  assert.strictEqual(s.proseChars, 4);
  assert.strictEqual(s.leavesPerUnit, 1.5);
});

test('summarize survives a null carve and an empty one', () => {
  assert.strictEqual(summarize(null).units, 0);
  assert.strictEqual(summarize(carve([])).leavesPerUnit, 0);   // no divide-by-zero NaN
});

// ---------------------------------------------------------------------------
// matchUnits — pass 1, unit_id
// ---------------------------------------------------------------------------
test('identical carves match entirely by unit_id, nothing left over', () => {
  const units = [unit('U1', 'a', ['l1']), unit('U2', 'b', ['l2'])];
  const m = matchUnits(units, units.map((u) => ({ ...u })));
  assert.strictEqual(m.matched.length, 2);
  assert.ok(m.matched.every((x) => x.matchedBy === 'unit_id'));
  assert.deepStrictEqual(m.onlyA, []);
  assert.deepStrictEqual(m.onlyB, []);
});

// ---------------------------------------------------------------------------
// matchUnits — pass 2, label
// ---------------------------------------------------------------------------
test('units with different ids but the same label match by label', () => {
  // This is the ordinary case: two independent carves mint their own unit_ids, so
  // without this pass every unit would report as both dropped AND new — a diff that
  // tells the reader nothing at all.
  const a = [unit('U1', 'Overlapping Subproblems', ['l1'])];
  const b = [unit('N7', 'overlapping subproblems.', ['l1'])];
  const m = matchUnits(a, b);
  assert.strictEqual(m.matched.length, 1);
  assert.strictEqual(m.matched[0].matchedBy, 'label');
});

// ---------------------------------------------------------------------------
// matchUnits — pass 3, leaf overlap. The findings worth having.
// ---------------------------------------------------------------------------
test('MERGE: three A-units sharing leaves with one B-unit group together', () => {
  // The literal motivating example — "your edit merged U3+U6+U8 into one".
  const a = [
    unit('U3', 'memo table', ['leaf_memo']),
    unit('U6', 'recursion tree', ['leaf_tree']),
    unit('U8', 'state space', ['leaf_state']),
  ];
  const b = [unit('N1', 'DFS with memoization', ['leaf_memo', 'leaf_tree', 'leaf_state'])];
  const m = matchUnits(a, b);
  assert.strictEqual(m.matched.length, 1);
  assert.strictEqual(m.matched[0].matchedBy, 'leaf-overlap');
  assert.strictEqual(m.matched[0].a.length, 3);
  assert.strictEqual(m.matched[0].b.length, 1);
  assert.deepStrictEqual(m.onlyA, []);
  assert.deepStrictEqual(m.onlyB, []);
});

test('MERGE renders as a merge in the report data, naming all three sources', () => {
  const a = carve([
    unit('U3', 'memo table', ['leaf_memo']),
    unit('U6', 'recursion tree', ['leaf_tree']),
  ]);
  const b = carve([unit('N1', 'DFS with memoization', ['leaf_memo', 'leaf_tree'])]);
  const d = diffCarves(a, b, { nameA: 'live', nameB: 'draft' });
  assert.strictEqual(d.merges.length, 1);
  assert.strictEqual(d.merges[0].from.length, 2);
  assert.match(d.merges[0].into, /DFS with memoization/);
  assert.strictEqual(d.splits.length, 0);
});

test('SPLIT is the mirror image and is NOT reported as a merge', () => {
  const a = carve([unit('U1', 'DFS with memoization', ['leaf_memo', 'leaf_tree'])]);
  const b = carve([
    unit('N1', 'memo table', ['leaf_memo']),
    unit('N2', 'recursion tree', ['leaf_tree']),
  ]);
  const d = diffCarves(a, b);
  assert.strictEqual(d.splits.length, 1);
  assert.strictEqual(d.splits[0].into.length, 2);
  assert.strictEqual(d.merges.length, 0);
  // COUNTER-EXAMPLE: fails if the direction check in diffCarves is written
  // symmetrically — which would tell Scott his edit merged units when it split them,
  // the exact opposite of what he did.
});

// ---------------------------------------------------------------------------
// matchUnits — the leftovers, which are the load-bearing negative case
// ---------------------------------------------------------------------------
test('a unit with NO counterpart is reported dropped, not silently matched', () => {
  // The expensive silent failure: an edit that makes the Decomposer stop carving some
  // of the material. If the matcher forced a pairing, the report would say "unchanged"
  // about material that vanished from the course.
  const a = carve([unit('U1', 'a', ['l1']), unit('U2', 'orphaned topic', ['l_gone'])]);
  const b = carve([unit('N1', 'a', ['l1'])]);
  const d = diffCarves(a, b);
  assert.strictEqual(d.onlyA.length, 1);
  assert.match(d.onlyA[0], /orphaned topic/);
  assert.strictEqual(d.onlyB.length, 0);
});

test('a unit only the candidate carved is reported NEW', () => {
  const a = carve([unit('U1', 'a', ['l1'])]);
  const b = carve([unit('N1', 'a', ['l1']), unit('N2', 'invented', ['l_new'])]);
  const d = diffCarves(a, b);
  assert.strictEqual(d.onlyB.length, 1);
  assert.match(d.onlyB[0], /invented/);
});

test('units sharing NO leaves and NO label do not get grouped', () => {
  // Guards the leaf-overlap pass against over-matching — its failure direction is
  // claiming two unrelated units are "the same material, relabelled".
  const a = carve([unit('U1', 'alpha', ['x1'])]);
  const b = carve([unit('N1', 'beta', ['y1'])]);
  const d = diffCarves(a, b);
  assert.strictEqual(d.onlyA.length, 1);
  assert.strictEqual(d.onlyB.length, 1);
  assert.strictEqual(d.merges.length, 0);
  assert.strictEqual(d.renames.length, 0);
});

test('a relabelled unit matched by leaves is a RENAME, not a drop+new pair', () => {
  const a = carve([unit('U1', 'memoisation', ['l1', 'l2'])]);
  const b = carve([unit('N1', 'caching subresults', ['l1', 'l2'])]);
  const d = diffCarves(a, b);
  assert.strictEqual(d.renames.length, 1);
  assert.strictEqual(d.onlyA.length, 0);
  assert.strictEqual(d.onlyB.length, 0);
});

test('same id AND same label counts as unchanged, not as a rename', () => {
  const c = carve([unit('U1', 'a', ['l1'])]);
  const d = diffCarves(c, carve([unit('U1', 'a', ['l1'])]));
  assert.strictEqual(d.stable.length, 1);
  assert.strictEqual(d.renames.length, 0);
});

// ---------------------------------------------------------------------------
// diffCarves on degenerate input
// ---------------------------------------------------------------------------
test('diffCarves handles an empty candidate carve without throwing', () => {
  // A candidate prompt that produces nothing is a real outcome and the report must
  // survive it — that run is the most interesting one in the sweep.
  const d = diffCarves(carve([unit('U1', 'a', ['l1'])]), carve([]));
  assert.strictEqual(d.onlyA.length, 1);
  assert.strictEqual(d.summaryB.units, 0);
});

test('diffCarves tolerates null entries inside a units array', () => {
  const d = diffCarves(carve([null, unit('U1', 'a', ['l1'])]), carve([unit('U1', 'a', ['l1'])]));
  assert.strictEqual(d.stable.length, 1);
});

// ---------------------------------------------------------------------------
// carveCacheKey — what makes reusing a baseline safe
// ---------------------------------------------------------------------------
// The cache is the reason a comparison costs ~$0.40 instead of ~$1.20, so the key
// is load-bearing in a quiet way: reuse a carve it shouldn't and the report compares
// the candidate against a prompt nobody is running any more, silently and forever.
const { carveCacheKey } = require('../../lib/decompose-diff.js');

test('carveCacheKey changes when the PROMPT changes — this is the whole safety story', () => {
  const base = { projectId: 'p1', chunkIndex: 0, sliceChars: 20000, prompt: 'alpha' };
  assert.notStrictEqual(carveCacheKey(base), carveCacheKey({ ...base, prompt: 'alpha ' }));
  // COUNTER-EXAMPLE: fails if the key is ever "simplified" to project+chunk. Publishing
  // a new Decomposer prompt would then keep serving the OLD carve as the baseline, and
  // every comparison afterwards would be against a prompt that no longer exists.
});

test('carveCacheKey separates slices and chunks', () => {
  const base = { projectId: 'p1', chunkIndex: 0, sliceChars: 20000, prompt: 'x' };
  assert.notStrictEqual(carveCacheKey(base), carveCacheKey({ ...base, sliceChars: 75000 }));
  assert.notStrictEqual(carveCacheKey(base), carveCacheKey({ ...base, chunkIndex: 1 }));
  assert.notStrictEqual(carveCacheKey(base), carveCacheKey({ ...base, projectId: 'p2' }));
  // A 20k carve reused as though it were a 75k one would show the candidate inventing
  // units the "baseline" never saw — an artifact of the cache, read as a prompt effect.
});

test('carveCacheKey is stable for identical inputs', () => {
  const k = { projectId: 'p1', chunkIndex: 0, sliceChars: 20000, prompt: 'x' };
  assert.strictEqual(carveCacheKey(k), carveCacheKey({ ...k }));
});

test('carveCacheKey separates two SAMPLES of the same prompt', () => {
  // The noise-floor rerun is the same prompt as the baseline. Without the nonce it
  // would share a cache slot and be handed the baseline's own carve back — reporting
  // a variance of zero and quietly converting the report's one honest number into a
  // guarantee that the model is deterministic, which it is not.
  const base = { projectId: 'p1', chunkIndex: 0, sliceChars: 20000, prompt: 'same' };
  assert.notStrictEqual(carveCacheKey(base), carveCacheKey({ ...base, nonce: 2 }));
  assert.strictEqual(carveCacheKey(base), carveCacheKey({ ...base, nonce: 1 }));  // default is 1
});
