// apex-rig — the arithmetic inside experiments/gapfinder/apex.js.
//
// The rig itself calls the API and cannot run in the gate. Its SCORING is pure,
// and a measurement tool that scores wrong is the worst kind of wrong: it does not
// fail, it just reports a number that sends the next decision the wrong way. So
// the pure half is pinned here.
//
// Specs drafted by Claude; Taylor reviews or prunes (CLAUDE.md, TDD division of
// labour).

'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const apexLib = require('../../lib/probe-apex.js');
const rig = require('../../experiments/gapfinder/apex.js');

// base <- rec <- unwind, plus a shallow side top. unwind is the deep apex (reach
// 2), side is a shallow apex (reach 1), rec is NOT an apex but sits one rung down
// with a real reach of 1.
const PAYLOAD = {
  principle_hierarchy: [
    { id: 'base', label: 'The base case', depends_on: [] },
    { id: 'rec', label: 'The recursive case', depends_on: ['base'] },
    { id: 'unwind', label: 'The unwind', depends_on: ['rec'] },
    { id: 'side', label: 'A side concept', depends_on: ['base'] },
  ],
};
const ANALYSIS = apexLib.analyzeMap(PAYLOAD);

test('the deep apex scores as rank 1 with the map-share it speaks for', () => {
  const s = rig.scoreOpening(ANALYSIS, 'unwind', PAYLOAD);
  assert.strictEqual(s.isApex, true);
  assert.strictEqual(s.rank, 1);
  assert.strictEqual(s.reach, 2);
  assert.strictEqual(s.share, 0.5);          // 2 of 4 concepts
});

test('a shallow apex is still an apex, but ranks below the deep one', () => {
  const s = rig.scoreOpening(ANALYSIS, 'side', PAYLOAD);
  assert.strictEqual(s.isApex, true);
  assert.strictEqual(s.rank, 2);
  assert.strictEqual(s.reach, 1);
});

// THE BUG THIS CAUGHT. The first version looked the picked id up in the apex list
// to find its reach — but a non-apex is by definition not in that list, so every
// miss scored reach 0 and "opened one rung below the top" was indistinguishable
// from "opened at a leaf". Those are different results and the rig exists to tell
// them apart.
// Counter-example: revert reachOfNonApex to the apex-list lookup -> reach is 0 and
// this fails.
test('a NON-apex pick reports its real reach, not zero', () => {
  const s = rig.scoreOpening(ANALYSIS, 'rec', PAYLOAD);
  assert.strictEqual(s.isApex, false);
  assert.strictEqual(s.rank, null);
  assert.strictEqual(s.reach, 1);            // `base` sits under it
  assert.strictEqual(s.share, 0.25);
});

test('a leaf scores zero reach — the honest floor of a bad opening', () => {
  const s = rig.scoreOpening(ANALYSIS, 'base', PAYLOAD);
  assert.strictEqual(s.isApex, false);
  assert.strictEqual(s.reach, 0);
});

// The labeller can return an id that is not in the map at all. That is a labeller
// failure, not a scan that opened somewhere exotic, and it must not be scored as a
// real concept with a reach.
test('an id the labeller invented scores as a miss, never as a concept', () => {
  const s = rig.scoreOpening(ANALYSIS, 'not_a_real_id', PAYLOAD);
  assert.strictEqual(s.isApex, false);
  assert.strictEqual(s.reach, 0);
});

test('NONE — the labeller found nothing being probed — does not throw', () => {
  const s = rig.scoreOpening(ANALYSIS, null, PAYLOAD);
  assert.strictEqual(s.pickedId, null);
  assert.strictEqual(s.isApex, false);
  assert.strictEqual(s.reach, 0);
});

test('an empty map scores without throwing', () => {
  const empty = apexLib.analyzeMap({ principle_hierarchy: [] });
  const s = rig.scoreOpening(empty, 'anything', { principle_hierarchy: [] });
  assert.strictEqual(s.isApex, false);
  assert.strictEqual(s.share, 0);
});

// THE GUARD THAT MATTERS MOST. `variants/live.md` is a snapshot of the shipped
// prompt, and it was 151 characters stale when the rig was written. A baseline
// that is not what shipped makes every comparison against it meaningless.
// Counter-example: edit one character of variants/live.md -> this fails.
test('the baseline snapshot is byte-identical to the shipped Gap-Finder prompt', () => {
  assert.doesNotThrow(() => rig.assertBaselineFresh());
});
