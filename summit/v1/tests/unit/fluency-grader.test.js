// Tests for lib/fluency-grader.js — the deterministic drill grader (#283 ruling 2).
//
// The load-bearing property is ASYMMETRIC tolerance: generous about the wrapper,
// strict about content. Every test below names the counter-example it defends —
// the code change that would make it fail.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  gradeAnswer, normalize, contentWords, isNonAttempt, typoBudget, wordMatches,
} = require('../../lib/fluency-grader.js');

// --- normalize: the wrapper comes off ---------------------------------------

test('normalize strips case, punctuation and whitespace', () => {
  // Counter-example: dropping .toLowerCase() or the punctuation class.
  assert.strictEqual(normalize('  The   Coastlands, sea-rim PEOPLES!  '), 'the coastlands searim peoples');
});

test('normalize folds smart quotes and diacritics', () => {
  // Counter-example: removing the NFKD pass — "Kedar's" from a phone keyboard
  // would then not match "Kedar's" typed with a plain apostrophe.
  assert.strictEqual(normalize('Kedar’s naïve'), 'kedars naive');
});

// --- the generous half: wrapper differences must PASS ------------------------

test('passes on case, punctuation and article differences', () => {
  // Counter-example: comparing raw strings instead of content words.
  const v = gradeAnswer('coastlands and the sea-rim peoples.', 'Coastlands, sea-rim peoples');
  assert.strictEqual(v.pass, true);
});

test('passes on word order', () => {
  // ORDER IS NOT REQUIRED — deliberate. Counter-example: switching gradeAnswer to
  // a positional zip over the two word arrays.
  assert.strictEqual(gradeAnswer('sea-rim peoples, coastlands', 'coastlands sea-rim peoples').pass, true);
});

test('passes a minor typo in a long word', () => {
  // One dropped letter in a 10-char word. Counter-example: dropping the
  // edit-distance branch from wordMatches, or setting every budget to 0.
  assert.strictEqual(gradeAnswer('reversal of reputaton', 'reversal of reputation').pass, true);
});

test('a typo budget never spans two words of the same length', () => {
  // The guard on the tolerance itself: "Kedar"/"cedar" is one edit apart and is a
  // different fact. Counter-example: raising typoBudget's short-word cutoff back
  // to <= 4, which is what let the isles/Kedar class through.
  assert.strictEqual(typoBudget('Kedar'.toLowerCase()), 0);
  assert.strictEqual(gradeAnswer('cedar', 'Kedar').pass, false);
});

test('passes trivial plural inflection', () => {
  // Counter-example: removing stemInflection.
  assert.strictEqual(gradeAnswer('coastland sea-rim people', 'coastlands sea-rim peoples').pass, true);
});

test('extra words still pass, and are flagged extraneousOnly', () => {
  // Ruling 2 is strict about ABSENCE, not surplus.
  const v = gradeAnswer('the coastlands, i think the sea-rim peoples', 'coastlands sea-rim peoples');
  assert.strictEqual(v.pass, true);
  assert.strictEqual(v.extraneousOnly, true);
});

// --- the strict half: content differences must MISS --------------------------

test('a missing content word is a miss, and is named', () => {
  // The whole point of ruling 2. Counter-example: any "enough words matched"
  // percentage threshold instead of requiring every expected word.
  const v = gradeAnswer('coastlands', 'coastlands sea-rim peoples');
  assert.strictEqual(v.pass, false);
  assert.deepStrictEqual(v.missing, ['searim', 'people']);
});

test('singular and plural of the same word stem TOGETHER', () => {
  // Counter-example: stripping "es" without checking for a sibilant — "peoples"
  // becomes "peopl" while "people" stays "people", so the two forms of one word
  // stem apart and the learner is failed for writing the singular.
  assert.deepStrictEqual(contentWords('peoples'), contentWords('people'));
  assert.deepStrictEqual(contentWords('isles'), contentWords('isle'));
  // ...and the sibilant case still folds, which is why the rule exists at all.
  assert.deepStrictEqual(contentWords('churches'), contentWords('church'));
});

test('a WRONG short content word is a miss, not a typo', () => {
  // This is V-010's shape: "isles" vs "idles" is one edit apart but a different
  // word. Counter-example: giving short words a nonzero typo budget.
  assert.strictEqual(typoBudget('isles'), 0);
  assert.strictEqual(wordMatches('isles', 'idles'), false);
  assert.strictEqual(gradeAnswer('idles', 'isles').pass, false);
});

test('a repeated word cannot cover two distinct expected words', () => {
  // Counter-example: using .some() per expected word instead of the greedy
  // consume — "coastlands coastlands" would then satisfy two different words.
  assert.strictEqual(gradeAnswer('coastlands coastlands', 'coastlands peoples').pass, false);
});

test('stop words alone never pass', () => {
  // Counter-example: forgetting to filter stop words out of the EXPECTED side,
  // which would let "the the the" match a canonical that is mostly articles.
  assert.strictEqual(gradeAnswer('the and of', 'coastlands sea-rim peoples').pass, false);
});

test('an empty canonical is ungradable, not a free pass', () => {
  // Counter-example: returning pass:true when expected is empty (vacuous truth).
  const v = gradeAnswer('anything at all', '   ');
  assert.strictEqual(v.pass, false);
  assert.strictEqual(v.ungradable, true);
});

test('an empty answer never passes a real canonical', () => {
  assert.strictEqual(gradeAnswer('', 'coastlands sea-rim peoples').pass, false);
});

// --- non-attempts -------------------------------------------------------------

test('recognizes non-attempts so they can go unpenalized', () => {
  // Counter-example: removing isNonAttempt — "idk" would then be graded as a
  // WRONG answer and write a fail rep, which Scott's no-penalty rider forbids.
  for (const s of ['', '   ', 'idk', 'I don\'t know', 'no idea', '???', 'skip']) {
    assert.strictEqual(isNonAttempt(s), true, `expected non-attempt: ${JSON.stringify(s)}`);
  }
});

test('a real attempt is not a non-attempt', () => {
  assert.strictEqual(isNonAttempt('coastlands, i think'), false);
});

// --- determinism --------------------------------------------------------------

test('grading is deterministic across repeated calls', () => {
  // The property that replaces "ask the model if it counts". Counter-example:
  // any randomness or clock read entering the grader.
  const a = gradeAnswer('coastlands sea rim', 'coastlands sea-rim peoples');
  const b = gradeAnswer('coastlands sea rim', 'coastlands sea-rim peoples');
  assert.deepStrictEqual(a, b);
});

test('contentWords drops stop words but keeps the substance', () => {
  assert.deepStrictEqual(contentWords('the reversal of the reputation'), ['reversal', 'reputation']);
});
