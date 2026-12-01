// The student click-through report's wording and stepping (pure, no DOM).
// Run: node --test tests/unit/jev-report-view.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { statusText, stepIndex, summaryCounts } = require('../../public/jev-report-view.js');

// Counter-example: reuse one sentence for every state, or tell a student "wrong" / hand over the fill.
test('every status has its own word and sentence; none says wrong or states an answer', () => {
  const seen = new Set();
  for (const s of ['clear', 'building', 'not_yet', 'different_question']) {
    const t = statusText(s);
    assert.ok(t.word && t.sentence);
    assert.ok(!seen.has(t.sentence)); seen.add(t.sentence);
    assert.ok(!/\b(wrong|incorrect|failed|answer is)\b/i.test(t.sentence));
  }
  assert.strictEqual(statusText('anything-else').word, 'Not covered');
});

// Counter-example: wrap around at the ends, or step past the list.
test('stepIndex clamps at both ends', () => {
  assert.strictEqual(stepIndex(0, -1, 4), 0);
  assert.strictEqual(stepIndex(3, 1, 4), 3);
  assert.strictEqual(stepIndex(1, 1, 4), 2);
});

// Counter-example: count a partial concept as clear, or show a total out of N as a score.
test('summaryCounts tallies by status and returns words, not a percentage', () => {
  const c = summaryCounts([{ status: 'clear' }, { status: 'clear' }, { status: 'building' }, { status: 'different_question' }]);
  assert.deepStrictEqual(c, { clear: 2, building: 1, not_yet: 0, different_question: 1 });
});
