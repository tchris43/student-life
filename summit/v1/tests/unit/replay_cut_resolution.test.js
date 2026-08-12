'use strict';

// =====================================================================
// replay_cut_resolution.test.js — where a replay stops.
// =====================================================================
// A case names the learner turn to cut after, either by message id (Taylor's
// hand-built cases) or by the learner's own words (Scott's, authored from an
// agent_feedback row that has no Summit message id).
//
// WHY THIS IS PINNED: an ambiguous text match is the one failure that produces
// a real-looking wrong answer. If "not sure" silently matched the first of four
// learner turns, the case would run, score, and write a number to
// replay_results about a moment nobody chose. Every other failure here is loud
// on its own; this one has to be MADE loud.
//
// COUNTER-EXAMPLE: change either throw below to "return hits[0]" and the
// ambiguous / no-match cases go red.

const test = require('node:test');
const assert = require('node:assert');

const { resolveCutIndex } = require('../../lib/replay-worker.js');

const fx = {
  fixture: 'probe-v2-test',
  messages: [
    { id: 1, role: 'user', content: 'I think it memoizes the subproblems' },
    { id: 2, role: 'assistant', content: 'What does that buy you?' },
    { id: 3, role: 'user', content: "I'm not sure" },
    { id: 4, role: 'assistant', content: 'Fair. Moving on.' },
    { id: 5, role: 'user', content: 'not sure about the base case either' },
  ],
};

test('explicit message id wins and returns its index', () => {
  assert.strictEqual(resolveCutIndex({ case_key: 'x', cut_after_message_id: 3 }, fx), 2);
});

test('an id that is not in the session throws, naming the session', () => {
  assert.throws(
    () => resolveCutIndex({ case_key: 'x', cut_after_message_id: 999, fixture: fx.fixture }, fx),
    /999 is not in session probe-v2-test/,
  );
});

test('unique learner text resolves to that turn', () => {
  assert.strictEqual(
    resolveCutIndex({ case_key: 'x', cut_after_learner_text: 'memoizes the subproblems' }, fx),
    0,
  );
});

test('AMBIGUOUS text throws rather than picking the first match', () => {
  // "not sure" appears in learner turns 3 and 5. Guessing would silently anchor
  // the case to the wrong moment — the exact failure this test exists to block.
  assert.throws(
    () => resolveCutIndex({ case_key: 'x', cut_after_learner_text: 'not sure', fixture: fx.fixture }, fx),
    /matches 2 learner turns/,
  );
});

test('text that matches nothing throws with a fix-it instruction', () => {
  assert.throws(
    () => resolveCutIndex({ case_key: 'x', cut_after_learner_text: 'never said this', fixture: fx.fixture }, fx),
    /Copy the learner's words exactly/,
  );
});

test('an assistant turn is never a cut point, even on an exact text match', () => {
  // The prefix must end with the learner or the agent is answering itself.
  assert.throws(
    () => resolveCutIndex({ case_key: 'x', cut_after_learner_text: 'Fair. Moving on.', fixture: fx.fixture }, fx),
    /no learner turn/,
  );
});

test('a case with neither cut field throws', () => {
  assert.throws(
    () => resolveCutIndex({ case_key: 'x' }, fx),
    /needs cut_after_message_id or cut_after_learner_text/,
  );
});
