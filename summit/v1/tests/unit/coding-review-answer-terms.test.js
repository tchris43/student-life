// @covers L52
// The design-talk gate: a question may not use a word only the answer key holds unless the
// student wrote it. The three leaked replies are the real ones from the staging walk
// (session probe-v2-b3b8a245, 2026-12-01), checked against the ONE-LINE assignment the student
// was shown then. Counter-example (run): make detect() ignore studentText -> the "student said it" test goes red.
const test = require('node:test');
const assert = require('node:assert');
const carve = require('../fixtures/code-recording/roster/material-carve.json');
const { protectedTerms, detect } = require('../../lib/coding-review/answer-terms.js');

const OLD_ONE_LINER = "you're building a small console app to manage a sports team roster. Each player has a name and a jersey number.";
const old = protectedTerms(carve, OLD_ONE_LINER);

test('given the one-line assignment, when the interviewer says "a dict mapping jersey numbers to names", then it is flagged', () => {
  assert.equal(detect('So a dict mapping jersey numbers to names. Walk me through the order of operations.', { protectedTerms: old, studentText: 'a dictionary' }), 'dict');
});

test('given a student who wrote "dict", when the interviewer repeats it, then it is not flagged', () => {
  assert.equal(detect('And why a dict rather than a list?', { protectedTerms: old, studentText: 'I would use a dict' }), null);
});

test('given the full spec shown to the student, when the interviewer uses a word from it, then it is not flagged', () => {
  const spec = 'The roster is a dict from jersey number (int) to player name (str).';
  assert.equal(detect('Why a dict here?', { protectedTerms: protectedTerms(carve, spec), studentText: '' }), null);
});

test('given ordinary interview questions built from the carve questions, then none is flagged', () => {
  const spec = 'Write four functions and a main() menu.';
  const t = protectedTerms(carve, spec);
  for (const q of ['Before any code: what are the pieces, and how do they fit together?',
    'What will hold the roster, and why that rather than a list?',
    'Which inputs need special care, and what must the code do for each?',
    'What happens with a number outside 0 to 99?', 'What do the four functions work on?']) {
    assert.equal(detect(q, { protectedTerms: t, studentText: '' }), null, q);
  }
});

test('given a reply with no protected terms, or no terms to protect, then nothing is flagged', () => {
  assert.equal(detect('What would you do first?', { protectedTerms: old, studentText: '' }), null);
  assert.equal(detect('a dict', { protectedTerms: [], studentText: '' }), null);
});
