// @covers L49
// Nothing that names a learner leaves Summit for TypeSafe's Jev (#392 item 3).
// The door (lib/jev.js) de-identifies every field it sends; this file pins what is
// stripped and — just as load-bearing — what is NOT, because the scorer judges the
// learner's answers and "13", "12:30" or "a-11" must survive untouched.
//
// Counter-example (run it): make stateFor() in lib/jev.js return the fields as-is
// → the "door" test goes red with the name and email in the request body.
// Run: node --test tests/unit/jev-deidentify.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { deidentify } = require('../../lib/jev-deidentify.js');
const { jevAsk, __setJevTransport } = require('../../lib/jev.js');

test('emails, account ids and 9-digit student ids are replaced', () => {
  const out = deidentify('mail me at jordan.pike7@example.edu or J_P@byu.edu. account 7c0e2a1f-3b4d-4e5f-8a9b-0c1d2e3f4a5b, id 123456789 / 12-345-6789');
  assert.strictEqual(out, 'mail me at [EMAIL] or [EMAIL]. account [ID], id [ID] / [ID]');
});

test('the learner\'s known names are replaced, full name and each part', () => {
  const out = deidentify('Hi, Jordan Pike here. pike is my last name. JORDAN said so.', { knownNames: ['Jordan Pike'] });
  assert.strictEqual(out, 'Hi, [NAME] here. [NAME] is my last name. [NAME] said so.');
});

test('"my name is X" is caught even when the name is unknown', () => {
  assert.strictEqual(deidentify("my name is Avery Quinn and I think it's O(n)"), "my name is [NAME] and I think it's O(n)");
  assert.strictEqual(deidentify("I'm Avery, the answer is 13"), "I'm [NAME], the answer is 13");
});

// Counter-example: strip every number, or every capitalised word.
test('answers survive: numbers, times, regexes, code and ordinary capitalised words', () => {
  const answers = [
    '1. 13\n2. CS111\n3. x',
    'it matches 12:30 and 7:05 but not 1230',
    '[ab]{2}-?[1-3]+ accepts a-11? no, it needs two letters: ab-11',
    'total(elm) = 37, not 43',
    'def f(n):\n    return 2*n + 5   # O(n)',
    'I think maybe the Prober meant nodes',
    'room 12345678 and 1234567890 are not ids',
  ];
  for (const a of answers) assert.strictEqual(deidentify(a, { knownNames: ['Will Mark'] }), a.replace(/\bWill\b|\bMark\b/g, '[NAME]'));
});

// Common words that are also first names are only stripped when written as a name.
test('a name that is also an ordinary word is only stripped capitalised', () => {
  assert.strictEqual(deidentify('it will mark the node. Will?', { knownNames: ['Will Mark'] }), 'it will mark the node. [NAME]?');
});

test('the door strips names, emails and ids from history, problem and code before sending', async () => {
  let body = null;
  __setJevTransport({
    fetch: async (url, init) => {
      body = JSON.parse(init.body);
      return { ok: true, status: 200, text: async () => JSON.stringify({ answers: { q: { type: 'noul', noul: 0.9 } } }) };
    },
  });
  const prevKey = process.env.TYPESAFE_API_KEY;
  process.env.TYPESAFE_API_KEY = 'test-key';
  try {
    await jevAsk({ q: { type: 'noul', instructions: 'x' } }, {
      stage: 'probe_scorer',
      history: [{ role: 'user', content: 'Jordan Pike (jpike7@example.edu, 123456789): the answer is 13' }],
      problem: 'for jpike7@example.edu',
      code: '# Jordan Pike\nprint(13)',
      userId: 'u-should-never-leave',
    }, { knownNames: ['Jordan Pike'] });
  } finally {
    __setJevTransport(null);
    if (prevKey === undefined) delete process.env.TYPESAFE_API_KEY; else process.env.TYPESAFE_API_KEY = prevKey;
  }
  const sent = JSON.stringify(body);
  assert.doesNotMatch(sent, /Jordan|Pike|jpike7|123456789|u-should-never-leave/);
  assert.match(sent, /the answer is 13/);
  assert.match(sent, /print\(13\)/);
  assert.deepStrictEqual(Object.keys(body.state).sort(), ['code', 'history', 'problem', 'stage']);
});
