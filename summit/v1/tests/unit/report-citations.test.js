// The report writer cites [turn N]; code inserts the learner's exact words and rejects any
// id that is not a learner turn in THIS session (#394 change 4).
// Run: node --test tests/unit/report-citations.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { resolveCitations } = require('../../lib/probe/report-citations.js');

const transcript = [
  { id: 1, role: 'assistant', content: 'What happens to the price?' },
  { id: 2, role: 'user', content: 'I think demand shifts   right, so price goes up' },
  { id: 3, role: 'assistant', content: 'Say more.' },
  { id: 4, role: 'user', content: 'ice cream and drowning share a common driver: summer' },
];

// Counter-example: let the writer's own paraphrase stand in the place of the quote.
test('[turn N] becomes the learner\'s exact words, as a quote segment, not as text', () => {
  const r = resolveCitations('You said [turn 2], which is clear.', transcript);
  assert.deepStrictEqual(r.rejected, []);
  assert.deepStrictEqual(r.segments, [
    { text: 'You said ' },
    { quote: 'I think demand shifts   right, so price goes up', turnId: 2 },
    { text: ', which is clear.' },
  ]);
});

// Counter-example: accept a Prober turn id → the report "quotes" the Prober as the student.
test('a cited id that is a Prober turn, or does not exist, is rejected', () => {
  assert.deepStrictEqual(resolveCitations('see [turn 1]', transcript).rejected, [1]);
  assert.deepStrictEqual(resolveCitations('see [turn 99] and [turn 4]', transcript).rejected, [99]);
});

// Counter-example: insert quotes as raw HTML text → a learner typing <script> reaches the page.
test('inserted words stay data: segments, never a joined string the caller might render as HTML', () => {
  const t = [{ id: 7, role: 'user', content: '<img src=x onerror=alert(1)>' }];
  const r = resolveCitations('[turn 7]', t);
  assert.deepStrictEqual(r.segments, [{ quote: '<img src=x onerror=alert(1)>', turnId: 7 }]);
  assert.strictEqual(r.text, undefined);
});

// Counter-example: crash or loop on a report with no citations.
test('no citations → one text segment, nothing rejected', () => {
  const r = resolveCitations('Nothing cited here.', transcript);
  assert.deepStrictEqual(r, { segments: [{ text: 'Nothing cited here.' }], rejected: [] });
});

// Counter-example: parse "[turn 2, 4]" or "[turn two]" loosely and quote the wrong thing.
test('only the exact form [turn N] is a citation; anything else stays plain text', () => {
  const r = resolveCitations('[turn two] and [Turn 2]', transcript);
  assert.deepStrictEqual(r.segments, [{ text: '[turn two] and [Turn 2]' }]);
});
