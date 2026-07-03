// Tests for the Fluency speed-round checker (Spec C, TD4). PURE — no DB/LLM.
// Pins the load-bearing balance: NORMALIZATION gives wiggle room (trivial form
// diffs pass, so the learner isn't annoyed) while the THRESHOLD keeps it tight
// (a reworded paraphrase fails). The counter-example on the paraphrase test is
// the whole reason we chose lexical over embedding.
//
// Run: node --test tests/unit/fluency-speed-checker.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  checkSpeedItem, tokenOverlap, normalizeTokens, DEFAULT_SPEED_CONFIG,
} = require('../../lib/fluency-speed-checker.js');

const TARGET = 'the hut still stands after everyone left';
// target content tokens after normalize: hut, still, stand, after, everyone, left (6)

test('normalizeTokens: lowercases, strips punctuation, drops stopwords, folds tense', () => {
  assert.deepEqual(normalizeTokens('The HUT is still Standing!'), ['hut', 'still', 'stand']);
  assert.deepEqual(normalizeTokens('   '), []);
  assert.deepEqual(normalizeTokens(null), []);
});

test('tokenOverlap: identical content → 1, disjoint → 0, one-empty → 0', () => {
  assert.equal(tokenOverlap('the hut stands', 'a hut standing'), 1); // both → {hut, stand}
  assert.equal(tokenOverlap('hut', 'shelter'), 0);
  assert.equal(tokenOverlap('hut', ''), 0);
});

// WIGGLE ROOM: case, punctuation, tense, dropped articles all pass — the diffs
// that would annoy the learner never reach the threshold.
test('checkSpeedItem: close variant of the crystallized sentence → correct', () => {
  const r = checkSpeedItem('The hut is still standing, after everyone left!', TARGET);
  assert.equal(r.correct, true);
  assert.ok(r.score >= 0.99, `score ${r.score}`);
});

// TIGHTNESS: a loose paraphrase (same gist, different content words) → wrong.
// CE: an EMBEDDING match would ACCEPT this (same meaning) — exactly why lexical.
test('checkSpeedItem: loose paraphrase (same gist, different words) → NOT correct', () => {
  const r = checkSpeedItem('Zion is isolated like a lonely shelter', TARGET);
  assert.equal(r.correct, false);
});

test('checkSpeedItem: dropping ~1 of 6 content words still passes; dropping more fails', () => {
  assert.equal(checkSpeedItem('the hut still stands after everyone', TARGET).correct, true); // 5/6 ≈ 0.83 ≥ 0.8
  assert.equal(checkSpeedItem('the hut stands', TARGET).correct, false); // 2/6 ≈ 0.33
});

// Terminal/recall items use the stricter threshold (near-exact key-match).
test('checkSpeedItem: terminal kind is strict — normalization-equal passes, near-miss fails', () => {
  const answer = 'contra equity';
  assert.equal(checkSpeedItem('contra-equity', answer, { kind: 'terminal' }).correct, true); // punctuation only
  assert.equal(checkSpeedItem('a contra account', answer, { kind: 'terminal' }).correct, false);
});

test('checkSpeedItem: reports the score + the threshold it used', () => {
  const r = checkSpeedItem('x y z', TARGET, { config: DEFAULT_SPEED_CONFIG });
  assert.equal(r.threshold, DEFAULT_SPEED_CONFIG.conceptualThreshold);
  assert.equal(typeof r.score, 'number');
});
