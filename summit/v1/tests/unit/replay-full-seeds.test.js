// Planted replay sessions must show the learner the FULL seed (problem + code), like a real
// session does. The hand-written fixtures abbreviate it ("... below ..."), and the first live
// run (2026-12-01) marked 9 of 11 cases' own seed "not asked" because of it.
// Run: node --test tests/unit/replay-full-seeds.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { withFullSeeds } = require('../../lib/probe/jev-replay-seeds.js');

const payload = { decomposition: [
  { unit_id: 'u8', seed: { problem: 'Give the dictionary below.', code: 'd = {k: 1 for k in "ab"}' } },
  { unit_id: 'u9', seed: { problem: 'No code here.' } },
] };
const A = (content, principleId) => ({ role: 'assistant', content, principleId });
const U = (content) => ({ role: 'user', content, principleId: null });

// Counter-example: replace every Prober turn, not just the seed → follow-up questions vanish.
test('only the first Prober turn tagged with a unit is swapped for that unit\'s full seed', () => {
  const t = [A('short ...', 'u8'), U('x'), A('And is kiwi in it?', 'u8')];
  const r = withFullSeeds(t, payload);
  assert.strictEqual(r[0].content, 'Give the dictionary below.\nd = {k: 1 for k in "ab"}');
  assert.strictEqual(r[2].content, 'And is kiwi in it?');
  assert.strictEqual(r[1].content, 'x');
});

// Counter-example: append "undefined" for a seed with no code, or crash on an untagged turn.
test('a seed with no code is the problem alone; untagged or unknown-unit turns are left alone', () => {
  const t = [A('seed nine ...', 'u9'), A('hello', null), A('other', 'u77')];
  const r = withFullSeeds(t, payload);
  assert.deepStrictEqual(r.map((m) => m.content), ['No code here.', 'hello', 'other']);
});

test('does not change the input array', () => {
  const t = [A('short', 'u8')];
  withFullSeeds(t, payload);
  assert.strictEqual(t[0].content, 'short');
});
