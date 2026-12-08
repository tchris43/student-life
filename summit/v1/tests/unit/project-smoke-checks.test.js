// @covers L56
// The smoke script's per-turn checks (scripts/project-smoke-staging.js) must catch the failures it exists for:
// a blank reply / error event (Dec 7 "snag"), the retry line (Dec 8), and leaked labels. Pure, no network.
const test = require('node:test');
const assert = require('node:assert');
const { checkTurn } = require('../../scripts/project-smoke-staging.js');

const turn = (text, events = [], status = 200) => ({ status, text, events: [{ type: 'token', content: text }, ...events, { type: 'done' }] });

test('a normal reply passes', () => assert.deepStrictEqual(checkTurn(turn('⟦1/1⟧ What about dividends?')).fails, []));
test('an error event is a blank-turn failure', () => {
  const r = checkTurn(turn('', [{ type: 'error', retryable: true, message: 'came back blank' }]));
  assert.ok(r.fails.some((f) => f.startsWith('blank')));
});
test('an empty reply with no error is a failure', () => assert.ok(checkTurn(turn('')).fails.some((f) => f.startsWith('blank'))));
test('the retry line fails only when the check is expected off', () => {
  const t = turn('draft\n\nWait, let me try that again.\n\nrewrite');
  assert.ok(checkTurn(t, { expectGateOff: true }).fails.some((f) => f.startsWith('retry-line')));
  assert.deepStrictEqual(checkTurn(t, { expectGateOff: false }).fails, []);
});
test('leaked end_loop or internal labels fail', () => {
  assert.ok(checkTurn(turn('ok end_loop')).fails.some((f) => f.startsWith('leak')));
  assert.ok(checkTurn(turn('That is s1, now s2')).fails.some((f) => f.startsWith('leak')));
});
test('a close is reported when the event arrives', () => assert.strictEqual(checkTurn(turn('problem', [{ type: 'awaiting_close_response' }])).closeArmed, true));
