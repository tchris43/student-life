// A coding-review design talk is scored even when it is short (Taylor, ruling #194, 2026-11-27).
// @covers L50
//
// The walk (staging probe-v2-dcbbc756, 2026-11-27): a one-problem design talk wrapped up by
// itself after 4 answers, and the engine marked it incomplete because every probe needs MORE
// than 5 exchanges (MIN_EXCHANGES_TO_SCORE). Ruled: for codereview, 2+ exchanges score; 1
// does not. Gap-Finder's floor is unchanged.
// Run: node --test tests/unit/coding-review-short-talk.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../../lib/probe/engine.js');
const { modeFor } = require('../../lib/probe/modes/index.js');

// The same lookup lib/probe/wiring.js makes: the mode's own floor, else the engine's.
const floorFor = (pedagogy) => {
  const m = modeFor(pedagogy);
  return m.incompleteAtOrBelow != null ? m.incompleteAtOrBelow : engine.MIN_EXCHANGES_TO_SCORE;
};
// engine.js tooShortToScore's rule, verbatim: `exchanges <= incompleteAtOrBelow` (not exported).
// AUDIT: if that comparison ever changes, change it here too.
const tooShort = async (pedagogy, exchanges) => exchanges <= floorFor(pedagogy);

// Counter-example: leave codereview on Gap-Finder's floor of 5 → the walk's 4-answer talk
// (5 learner messages with the opener) is incomplete again.
test('a codereview design talk with 2 or more exchanges is scored', async () => {
  assert.equal(await tooShort('codereview', 5), false, 'the walk: opener + 4 answers');
  assert.equal(await tooShort('codereview', 2), false);
});

// Counter-example: set the floor to 0 → an opener with no answer gets graded.
test('a codereview design talk with 1 exchange is still incomplete', async () => {
  assert.equal(await tooShort('codereview', 1), true);
  assert.equal(await tooShort('codereview', 0), true);
});

// Counter-example: put the floor on Gap-Finder (or on the engine default) instead of the mode.
test('Gap-Finder keeps its floor of more than 5', async () => {
  assert.equal(await tooShort('gapfinder', 5), true);
  assert.equal(await tooShort('gapfinder', 6), false);
});
