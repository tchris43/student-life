// Tests for the pure decision at the heart of session-draft.js:
// shouldRestoreDraft — "should a stashed pending answer be re-injected into the
// composer, given the transcript that just loaded on resume?"
//
// The stash/clear/restore ops touch localStorage (browser-only), so they're not
// unit-tested here; the LOAD-BEARING logic is the pure compare, which decides
// whether the learner sees their recovered answer vs. a phantom duplicate.
//
// Each assertion documents its counter-example (the wrong impl it would catch).
//
// Run: node --test tests/unit/session-draft.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shouldRestoreDraft } = require('../../public/session-draft.js');

test('no draft → never restore', () => {
  // Counter-example: an impl that restored on empty/undefined would prefill junk.
  assert.equal(shouldRestoreDraft('', []), false);
  assert.equal(shouldRestoreDraft(null, []), false);
  assert.equal(shouldRestoreDraft(undefined, [{ role: 'user', content: 'x' }]), false);
});

test('fresh transcript with no messages → restore (answer was lost)', () => {
  // The abandoned-first-turn case: user typed, left before any persist.
  assert.equal(shouldRestoreDraft('my answer', []), true);
});

test('draft NOT in transcript (last user is an older turn) → restore', () => {
  // The core repro: the answer never persisted, so the last persisted user turn
  // is the PREVIOUS one. Counter-example: an impl comparing against ANY user
  // message (not the last) could wrongly suppress restore.
  const history = [
    { role: 'user', content: 'goal is calculus' },
    { role: 'assistant', content: 'Great. And your source?' },
  ];
  assert.equal(shouldRestoreDraft('the textbook chapter 3', history), true);
});

test('draft IS the last user message → do NOT restore (already persisted)', () => {
  // Turn actually completed but 'done' failed to clear the stash (e.g. crash).
  // Counter-example: "return !!draftText" would duplicate the sent answer.
  const history = [
    { role: 'user', content: 'goal is calculus' },
    { role: 'assistant', content: 'And your source?' },
    { role: 'user', content: 'the textbook chapter 3' },
  ];
  assert.equal(shouldRestoreDraft('the textbook chapter 3', history), false);
});

test('draft equals an EARLIER user turn but not the last → restore', () => {
  // The learner repeated an answer earlier; the current lost answer differs from
  // the last persisted user turn, so it should still come back. Guards against
  // an "includes any user message" mis-impl.
  const history = [
    { role: 'user', content: 'repeat me' },
    { role: 'assistant', content: 'ok' },
    { role: 'user', content: 'something else' },
    { role: 'assistant', content: 'ok again' },
  ];
  assert.equal(shouldRestoreDraft('repeat me', history), true);
});

test('non-array history is tolerated (defaults to restore)', () => {
  // loadSession could in theory pass a non-array; must not throw.
  assert.equal(shouldRestoreDraft('answer', null), true);
  assert.equal(shouldRestoreDraft('answer', undefined), true);
});
