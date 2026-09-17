// Tests for lib/door-flags.js — the two doors that are NOT ready for the fall pilot.
//
// THE BUG THIS PREVENTS IS THE WHOLE POINT OF THE MODULE. Before 2026-09-17 both doors
// were suppressed by commenting the code out, which cannot be wrong: commented text does
// not run. A flag CAN be wrong, and wrong in the expensive direction — a default that
// reads on, a typo'd env name that reads on, a "false" string that reads on. Every test
// below is about the OFF side. The on side gets exactly enough coverage to prove the
// off side is measuring something real.
//
// Env is passed in explicitly rather than mutated on process.env, so these tests cannot
// leak a flag into another file in the same run.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  doorFlags,
  extraProbeModes,
  PRE_TEST_DOOR_FLAG,
  DEEP_CONCEPT_DOOR_FLAG,
} = require('../../lib/door-flags.js');

// CE: default either field to true, or read the env with `!== 'false'` — a spelling that
// looks defensive and is exactly backwards.
test('an empty environment closes both doors', () => {
  assert.deepEqual(doorFlags({}), { preTest: false, deepConcept: false });
});

// CE: the failure this is really for is a Render dashboard row that someone cleared. A
// declared-but-blank env var must not read as on.
test('off, blank and nonsense all close both doors', () => {
  for (const v of ['0', 'false', 'no', 'off', '', '   ', 'maybe', 'enabled', 'disabled']) {
    const env = { [PRE_TEST_DOOR_FLAG]: v, [DEEP_CONCEPT_DOOR_FLAG]: v };
    assert.deepEqual(doorFlags(env), { preTest: false, deepConcept: false },
      `expected both closed for ${JSON.stringify(v)}`);
  }
});

// CE: reading process.env directly instead of the passed env — which would make every
// test above pass or fail depending on the machine running it.
test('a non-string env value never opens a door', () => {
  for (const v of [1, true, {}, [], null, undefined]) {
    assert.deepEqual(doorFlags({ [PRE_TEST_DOOR_FLAG]: v, [DEEP_CONCEPT_DOOR_FLAG]: v }),
      { preTest: false, deepConcept: false });
  }
});

// ===== THE COUNTER-EXAMPLE: force each on, watch only its own door open. =====

// CE: wire both fields to the same env name. This is the copy-paste that makes one flag
// silently control two product decisions, and it goes red here.
test('each flag opens only its own door', () => {
  assert.deepEqual(doorFlags({ [PRE_TEST_DOOR_FLAG]: 'true' }),
    { preTest: true, deepConcept: false });
  assert.deepEqual(doorFlags({ [DEEP_CONCEPT_DOOR_FLAG]: 'true' }),
    { preTest: false, deepConcept: true });
  assert.deepEqual(doorFlags({ [PRE_TEST_DOOR_FLAG]: '1', [DEEP_CONCEPT_DOOR_FLAG]: 'on' }),
    { preTest: true, deepConcept: true });
});

// CE: hand-rolling the truthiness check instead of going through isFlagOn. That is the
// 2026-08-19 bug — MISCONCEPTION_CARDS_ENABLED=1 reading as off — reintroduced on a new
// flag, and it is silent.
test('every spelling the house reader accepts works here too', () => {
  for (const v of ['1', 'true', 'TRUE', 'yes', 'YES', 'on', 'ON', ' true ']) {
    assert.equal(doorFlags({ [PRE_TEST_DOOR_FLAG]: v }).preTest, true,
      `expected ON for ${JSON.stringify(v)}`);
  }
});

// ===== extraProbeModes — what the server may ADD to availableModes. =====

// CE: return ['pretest'] unconditionally, or return ['gapfinder', 'pretest']. The first
// ships Pre-Test to every professor; the second lets a mistake in this module take the
// one real mode away, which is the failure that must stay impossible.
test('extraProbeModes is empty with the flag off and never names gapfinder', () => {
  assert.deepEqual(extraProbeModes({}), []);
  assert.deepEqual(extraProbeModes({ [PRE_TEST_DOOR_FLAG]: 'false' }), []);
  assert.deepEqual(extraProbeModes({ [PRE_TEST_DOOR_FLAG]: 'true' }), ['pretest']);
  for (const env of [{}, { [PRE_TEST_DOOR_FLAG]: 'true' }, { [DEEP_CONCEPT_DOOR_FLAG]: 'true' }]) {
    assert.ok(!extraProbeModes(env).includes('gapfinder'));
    assert.ok(!extraProbeModes(env).includes('lecture'));
  }
});

// CE: the deep-concept door is a conversational door in probe-design, NOT a probe mode a
// professor can create. Wiring it into extraProbeModes would make the server accept a
// mode nothing downstream implements.
test('the deep-concept flag never adds a probe mode', () => {
  assert.deepEqual(extraProbeModes({ [DEEP_CONCEPT_DOOR_FLAG]: 'true' }), []);
});

// CE: renaming a flag without grepping. The client keys off these exact strings via the
// server, and a rename that misses one surface is a flag that half-works.
test('the flag names are the documented ones', () => {
  assert.equal(PRE_TEST_DOOR_FLAG, 'PRE_TEST_DOOR_ENABLED');
  assert.equal(DEEP_CONCEPT_DOOR_FLAG, 'DEEP_CONCEPT_DOOR_ENABLED');
});
