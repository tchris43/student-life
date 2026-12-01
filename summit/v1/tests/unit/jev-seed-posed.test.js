// "Was this seed actually asked?" — code first, Jev only as the backup (#394 change 3).
// Scott tested this on his own Econ 378 probe: the swapped-values case must come out "not asked".
// Run: node --test tests/unit/jev-seed-posed.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { seedCodeMatch } = require('../../lib/probe/jev-seed-posed.js');

const seed = { problem: 'What does this print?', code: 'x = [1, 2]\nprint(sum(x) + 0.7)' };

// Counter-example: compare without normalizing whitespace → a re-indented real ask reads "not asked".
test('seed code shown in any prober message, whitespace aside → asked', () => {
  const prober = ['Hi there', 'Try this:\n```\nx = [1,   2]\n   print(sum(x)   + 0.7)\n```'];
  assert.strictEqual(seedCodeMatch(seed, prober), true);
});

// Counter-example: match on the problem sentence or the principle tag instead of the code.
test('same words but swapped values → no code match (falls to Jev, safe direction)', () => {
  const prober = ['What does this print?\nx = [1, 2]\nprint(sum(x) + 0.3)'];
  assert.strictEqual(seedCodeMatch(seed, prober), false);
});

// Counter-example: return false (not asked) for a seed with no code → every code-free seed
// would be marked never asked without Jev ever being consulted.
test('seed with no code → null: the code check cannot decide, Jev must', () => {
  assert.strictEqual(seedCodeMatch({ problem: 'Explain supply and demand.' }, ['anything']), null);
  assert.strictEqual(seedCodeMatch({ problem: 'p', code: '   ' }, ['anything']), null);
});

// Counter-example: also search learner turns → a learner pasting the code makes it "asked".
test('only prober messages are searched', () => {
  assert.strictEqual(seedCodeMatch(seed, []), false);
});
