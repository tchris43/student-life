// @covers C7
//
// RULING #106 (Taylor, 2026-10-05). The first-turn check (#104) keeps NEW
// probe-bound intake sessions from starting without terms + consent. Three kinds of
// session can still reach the end-of-intake hand-off (convertSessionToProbeV2)
// without them:
//   1. a session already MID-INTAKE when #104 deployed (its first turn predates it);
//   2. a session RESUMED via /?sessionId= (never a first turn again);
//   3. a session whose project's probe was PUBLISHED AFTER its first turn (the
//      first-turn check saw no probe, so it rightly did not gate).
// For all three the ruling is: at the hand-off, if terms or consent are missing at
// that moment, SKIP the conversion and let the session continue as plain tutoring —
// no refusal, no strand, no probe row, no credit charged for a probe.
//
// HOW THIS IS TESTED. The hand-off sits after A1's model stream, and the deploy
// gate's mock model (TEST_MOCK_ANTHROPIC) returns before that stream, so no HTTP test
// can reach it. The decision is therefore one function the server calls at the
// hand-off — firstSessionProbe.gateIntakeProbeFork — tested here directly with the
// three scenarios above (at the moment of the hand-off they are the same state:
// the fork resolved to a probe, and the agreements read says something is missing),
// plus a pin that server.js routes the hand-off through it before any credit work.
//
// RED-BEFORE-GREEN (2026-10-05): against b4faeb9 gateIntakeProbeFork does not
// exist and server.js converts whenever the fork resolves.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const firstSessionProbe = require('../../lib/first-session-probe.js');

const MATERIAL = { materialId: 'm1', reportMode: 'named_gaps' };
function deps(agreements, { throws = false } = {}) {
  const calls = [];
  return {
    calls,
    getProbeStartAgreements: async (userId) => { calls.push(userId); if (throws) throw new Error('boom'); return agreements; },
  };
}

for (const scenario of [
  'mid-intake when the first-turn check deployed',
  'resumed via /?sessionId=',
  'probe published after the first turn',
]) {
  test(`${scenario}: missing terms -> no conversion, keep tutoring`, async () => {
    const d = deps({ terms: false, consent: true });
    assert.equal(typeof firstSessionProbe.gateIntakeProbeFork, 'function', 'the hand-off needs one decision function');
    assert.equal(await firstSessionProbe.gateIntakeProbeFork(MATERIAL, d, 'u1'), null);
    assert.deepEqual(d.calls, ['u1']);
  });
  test(`${scenario}: missing consent -> no conversion, keep tutoring`, async () => {
    const d = deps({ terms: true, consent: false });
    assert.equal(typeof firstSessionProbe.gateIntakeProbeFork, 'function');
    assert.equal(await firstSessionProbe.gateIntakeProbeFork(MATERIAL, d, 'u1'), null);
  });
}

test('both on record: the conversion goes ahead with the same material', async () => {
  const d = deps({ terms: true, consent: true });
  assert.equal(typeof firstSessionProbe.gateIntakeProbeFork, 'function');
  assert.deepEqual(await firstSessionProbe.gateIntakeProbeFork(MATERIAL, d, 'u1'), MATERIAL);
});

test('the agreements read failing: no conversion (never convert on an unknown)', async () => {
  const d = deps(null, { throws: true });
  assert.equal(typeof firstSessionProbe.gateIntakeProbeFork, 'function');
  assert.equal(await firstSessionProbe.gateIntakeProbeFork(MATERIAL, d, 'u1'), null);
});

test('no probe resolved: nothing is read, nothing converts', async () => {
  const d = deps({ terms: true, consent: true });
  assert.equal(typeof firstSessionProbe.gateIntakeProbeFork, 'function');
  assert.equal(await firstSessionProbe.gateIntakeProbeFork(null, d, 'u1'), null);
  assert.deepEqual(d.calls, []);
});

// SOURCE PIN: the hand-off in server.js must take its decision from that function,
// BEFORE the credit decrement (a skipped conversion must cost no probe credit).
test('server.js gates the hand-off through gateIntakeProbeFork before any credit work', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  const gateAt = src.indexOf('firstSessionProbe.gateIntakeProbeFork(');
  assert.notEqual(gateAt, -1, 'the end_intake hand-off must call gateIntakeProbeFork');
  const convertAt = src.indexOf('await db.convertSessionToProbeV2({');
  const decAt = src.indexOf('const decResult = await db.atomicDecrementCredit(sessionUserId);', gateAt);
  assert.ok(gateAt < decAt && decAt < convertAt, 'gate -> credit -> convert, in that order');
});
