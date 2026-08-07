// Tests for the Fluency speed-round checker (Spec C, TD4). PURE — no DB/LLM.
// Pins the load-bearing balance: NORMALIZATION gives wiggle room (trivial form
// diffs pass, so the learner isn't annoyed) while DIRECTIONAL FULL COVERAGE keeps
// it tight (Scott #94 B: every load-bearing word present — a dropped content word
// or a reworded paraphrase fails). The counter-example on the paraphrase test is
// the whole reason we chose lexical over embedding (#94 A).
//
// Run: node --test tests/unit/fluency-speed-checker.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  checkSpeedItem, tokenOverlap, targetCoverage, normalizeTokens, DEFAULT_SPEED_CONFIG,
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

// Scott #94 B: every load-bearing word must be present — no dropped content words.
// Full coverage of the 6 target content words passes; dropping ANY of them fails.
// CE: this test fails if someone reverts to a partial-overlap threshold (e.g. 0.8),
// which would let "dropped one content word" pass again.
test('checkSpeedItem: every content word must be present; any dropped content word fails', () => {
  assert.equal(checkSpeedItem('the hut still stands after everyone left', TARGET).correct, true); // all 6 present
  assert.equal(checkSpeedItem('the hut still stands after everyone', TARGET).correct, false); // drops "left" (1 of 6)
  assert.equal(checkSpeedItem('the hut stands', TARGET).correct, false); // drops several
});

// Directional: extra words in the production don't fail it — the ruling constrains
// presence of the target's words, not the learner's verbosity.
test('checkSpeedItem: extra words in the production still pass when all target words present', () => {
  assert.equal(targetCoverage('the little hut still quietly stands there after everyone finally left', TARGET), 1);
  assert.equal(checkSpeedItem('the little hut still quietly stands there after everyone finally left', TARGET).correct, true);
});

// Terminal/recall items use the stricter threshold (near-exact key-match).
test('checkSpeedItem: terminal kind is strict — normalization-equal passes, near-miss fails', () => {
  const answer = 'contra equity';
  assert.equal(checkSpeedItem('contra-equity', answer, { kind: 'terminal' }).correct, true); // punctuation only
  assert.equal(checkSpeedItem('a contra account', answer, { kind: 'terminal' }).correct, false);
});

test('checkSpeedItem: reports the score + the threshold it used', () => {
  const r = checkSpeedItem('x y z', TARGET, { config: DEFAULT_SPEED_CONFIG });
  assert.equal(r.threshold, DEFAULT_SPEED_CONFIG.coverageThreshold);
  assert.equal(typeof r.score, 'number');
});

// ---------------------------------------------------------------------------
// #251 — the CANONICAL bar. The two sources hand the checker targets of
// different kinds, so they can't share one threshold: a sharp target is the
// learner's own short crystallization (drop a word, lose the link), a canonical
// target is authored source prose they never wrote.
// ---------------------------------------------------------------------------

// A real production canonical, verbatim shape: ~15 content tokens.
const CANON = 'Deportations 605–597, Jerusalem destroyed 586, Babylon dominant, Cyrus rising — exiled Judah is the audience.';

test('checkSpeedItem: a strong-but-incomplete canonical production passes the canonical bar and FAILS the sharp one', () => {
  // Has the substance, drops a few of the authored words — the normal shape of a
  // good timed answer against prose the learner didn't write.
  const production = 'deportations 605 597, jerusalem destroyed 586, babylon dominant and cyrus rising';

  assert.equal(checkSpeedItem(production, CANON, { source: 'canonical' }).correct, true);
  assert.equal(checkSpeedItem(production, CANON, { source: 'sharp' }).correct, false);
  // CE: fails if the canonical bar is left at 1.0 (the pre-fix state) — this
  // production, which clearly demonstrates the learner has the node, would score
  // incorrect, pin the node in the not-automatic bucket forever, and make the
  // whole round stop measuring anything. Also fails if the SHARP bar is loosened
  // as a side effect, which would quietly overturn Scott's #94 decision B.
});

test('checkSpeedItem: the canonical bar still rejects a gist-only answer', () => {
  assert.equal(checkSpeedItem('the exile was bad and persia showed up', CANON, { source: 'canonical' }).correct, false);
  // CE: fails if the canonical threshold is dropped so low it accepts vague
  // recognition — the round would log free automaticity and report learners as
  // fluent on nodes they can't actually produce. The looser bar is a different
  // bar, not an absent one.
});

test('checkSpeedItem: source defaults to sharp — every pre-#251 call site keeps Scott\'s strict ruling', () => {
  const r = checkSpeedItem('x y z', TARGET);
  assert.equal(r.threshold, DEFAULT_SPEED_CONFIG.coverageThreshold);
  // CE: fails if the default flips to canonical — every existing sharp-bank item
  // would silently start being graded on the looser bar with no call-site change.
});

test('checkSpeedItem: a config with no canonical key falls back to the STRICT bar, never a free pass', () => {
  const legacyConfig = { coverageThreshold: 1.0, terminalThreshold: 0.95 };
  const r = checkSpeedItem('x', CANON, { source: 'canonical', config: legacyConfig });
  assert.equal(r.threshold, 1.0);
  assert.equal(r.correct, false);
  // CE: fails if the fallback is `|| config.coverageThreshold` and someone sets a
  // deliberate 0 threshold — 0 is falsy, so it would fall through to strict; and
  // fails if a missing key resolves to undefined, since `score >= undefined` is
  // false-y in a way that looks like strictness but isn't reasoned.
});
