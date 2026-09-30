// @covers L21
//
// BUG (Scott, todo #366, 2026-09-30): the student header on the CS 111 Exam 1 V3
// probe says "Most probes cover 7–10 concepts" on a probe that only HAS six. The
// learner reads it as "at least one more to go" when the probe is nearly over.
//
// THE CAUSE, in plain words: the rail's expectation line is a fixed house average
// (TYPICAL_SCAN in lib/probe-spine.js, measured 2026-08-20) and the page never learns
// how many concepts THIS probe carries. shapeSessionSpine knows the hierarchy size
// (`all.length`) but only ever returns a partial-scan `concepts` list, so the browser
// cannot tell a six-concept probe from a thirty-concept one.
//
// The contract pinned here: the spine reports `total` — the size of THIS probe's
// hierarchy, an upper bound on what the walk can visit — so probe.html can state the
// real count instead of the house range when the probe is smaller than that range.
//
// RED-BEFORE-GREEN: `total` is absent from every return today, so each assertion
// fails as `undefined !== 6/0`.
//
// NOT COVERED HERE: the wording probe.html renders. This pins the number it needs.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shapeSessionSpine } = require('../../lib/probe-spine.js');

const SIX = {
  decomposition: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'].map((id) => ({
    unit_id: id, label: 'Concept ' + id, depends_on: [],
  })),
};

test('a full scan reports the probe\'s own concept count', () => {
  const spine = shapeSessionSpine({
    payload: SIX, probeState: { principle_id: 'u1', probes: 1, seen: ['u1'] },
  });
  assert.equal(spine.total, 6);
});

test('a partial scan still reports the whole hierarchy, not the visited slice', () => {
  const spine = shapeSessionSpine({
    payload: SIX, scanTarget: 3,
    probeState: { principle_id: 'u2', probes: 1, seen: ['u1', 'u2'] },
  });
  assert.equal(spine.concepts.length, 2, 'fixture no longer builds a partial scan');
  assert.equal(spine.total, 6);
});

test('an empty probe reports zero, not a missing field', () => {
  const spine = shapeSessionSpine({ payload: { decomposition: [] } });
  assert.equal(spine.total, 0);
});
