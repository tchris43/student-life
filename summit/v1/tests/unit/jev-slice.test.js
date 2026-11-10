// Jev slice — each principle's learner turns (#378, ruling #178).
// Run: node --test tests/unit/jev-slice.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { sliceLearnerTurns } = require('../../lib/probe/jev-slice.js');
const { TURN_FAILED_MARKER } = require('../../lib/generation-failures.js');

const payload = {
  decomposition: [
    { unit_id: 'u1', leaves: [{ leaf_key: 'l1' }] },
    { unit_id: 'u2', leaves: [] },
  ],
};
const A = (id, principleId, content = 'q') => ({ id, role: 'assistant', content, principleId });
const U = (id, content) => ({ id, role: 'user', content });
const ids = (r, u) => r.byUnit[u].turnIds;

// Counter-example: attribute a learner turn to the prober row AFTER it (same exchange).
test('a learner reply belongs to the principle of the prober question BEFORE it', () => {
  const r = sliceLearnerTurns([A(1, 'u1'), U(2, 'ans to u1'), A(3, 'u2'), U(4, 'ans to u2'), A(5, 'u2')], payload);
  assert.deepStrictEqual([ids(r, 'u1'), ids(r, 'u2')], [[2], [4]]);
  assert.strictEqual(r.wholeTranscript, false);
});

// Counter-example: drop untagged turns, or assign them to the last known principle.
test('no tags at all (pre-migration session) → every learner turn in every slice', () => {
  const r = sliceLearnerTurns([A(1, null), U(2, 'a'), A(3, undefined), U(4, 'b')], payload);
  assert.deepStrictEqual([ids(r, 'u1'), ids(r, 'u2')], [[2, 4], [2, 4]]);
  assert.strictEqual(r.wholeTranscript, true);
});

test('one lost tag mid-session widens only that turn', () => {
  const r = sliceLearnerTurns([A(1, 'u1'), U(2, 'a'), A(3, null), U(4, 'b'), A(5, 'u2'), U(6, 'c')], payload);
  assert.deepStrictEqual([ids(r, 'u1'), ids(r, 'u2')], [[2, 4], [4, 6]]);
  assert.strictEqual(r.untagged, 1);
});

// Counter-example: treat a leaf id as unknown (→ every slice) instead of its node.
test('a leaf tag maps to its parent node; an unknown id counts as untagged', () => {
  const r = sliceLearnerTurns([A(1, 'l1'), U(2, 'a'), A(3, 'bogus'), U(4, 'b')], payload);
  assert.deepStrictEqual([ids(r, 'u1'), ids(r, 'u2')], [[2, 4], [4]]);
});

test('a failed turn and the learner turn it swallowed are not sliced', () => {
  const r = sliceLearnerTurns([A(1, 'u1'), U(2, 'lost'), { id: 3, role: 'assistant', content: TURN_FAILED_MARKER }, U(4, 'kept'), A(5, 'u1')], payload);
  assert.deepStrictEqual(ids(r, 'u1'), [4]);
});

test('a payload with no decomposition gives no slices, never a throw', () => {
  assert.deepStrictEqual(sliceLearnerTurns([U(1, 'a')], { principle_hierarchy: [] }).byUnit, {});
});
