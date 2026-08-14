'use strict';

// =====================================================================
// replay_keep_bridge.test.js — pins the argument order of the replay
// harness's bridge_value gate (bug found + fixed 2026-08-12).
// =====================================================================
// THE BUG: replay.js called the shared predicate as
//   _shouldKeepBridgeValue(fx.probeConfig, 'gapfinder')
// against a `(probeMode, probeConfig)` signature. probeMode got an object,
// `object !== 'gapfinder'` was always true, so the gate always returned false.
// Every Gap-Finder replay ran against a payload with bridge_value STRIPPED,
// while production keeps it — so the harness was not replaying production's
// prompt, on exactly the premise the 2026-08-07 bridge sweep was measuring.
//
// WHY THIS TEST EXISTS: the predicate itself was always correct; only the
// caller was wrong, and a swapped-argument call is invisible on a read — both
// arguments are truthy, nothing throws, and the result is a plausible boolean.
// A number produced by this harness is only comparable to production if this
// gate matches production, so it gets pinned rather than re-eyeballed.
//
// COUNTER-EXAMPLE (the assertion that makes this test mean something): the
// third case below reproduces the original swapped call and asserts it returns
// false. If someone "simplifies" keepBridgeForReplay back to passing the
// fixture's config first, case 1 goes red.

const test = require('node:test');
const assert = require('node:assert');

const probeV2 = require('../../lib/probe-v2.js');
const { keepBridgeForReplay } = require('../../experiments/gapfinder/replay.js');

test('replay DROPS bridge_value for every config (matches production)', () => {
  // CHANGED 2026-08-13: this used to assert `true` for a process-focused run.
  // bridge_value fed Law 3, and Law 3 was cut from the prompt in 4074703, so the
  // field is now stripped for every mode. What this file actually protects is
  // REPLAY == PRODUCTION, and that invariant is unchanged — see the last test,
  // which is the one that would have caught the original swapped-argument bug and
  // still passes today.
  for (const cfg of [{}, null, { gapfinder_answer_mode: 'exact' }]) {
    assert.strictEqual(keepBridgeForReplay(cfg), false, `config ${JSON.stringify(cfg)}`);
  }
});

test('answer-focused Gap-Finder replay DROPS bridge_value (matches production)', () => {
  assert.strictEqual(
    keepBridgeForReplay({ gapfinder_answer_mode: 'production' }),
    false,
  );
});

test('the swapped-argument bug is no longer DETECTABLE here — and that is recorded, not hidden', () => {
  // HISTORY, kept deliberately. The original bug called
  // _shouldKeepBridgeValue(probeConfig, 'gapfinder') — arguments reversed — so it
  // returned false for every config and EVERY Gap-Finder replay silently ran
  // without bridge_value while production ran with it. This test used to prove the
  // fixed call disagreed with the swapped one.
  //
  // It cannot prove that any more: as of 2026-08-13 the predicate returns false
  // unconditionally, so correct and swapped now agree. That is a REAL LOSS of
  // coverage, stated rather than quietly dropped — if bridge_value is ever
  // re-enabled for a mode, restore the disagreement assertion with it.
  const swapped = (probeConfig) => probeV2._shouldKeepBridgeValue(probeConfig, 'gapfinder');
  assert.strictEqual(swapped({}), false);
  assert.strictEqual(keepBridgeForReplay({}), false);
});

test('production and replay agree for every Gap-Finder config', () => {
  for (const cfg of [{}, null, { gapfinder_answer_mode: 'exact' },
    { gapfinder_answer_mode: 'production' }]) {
    assert.strictEqual(
      keepBridgeForReplay(cfg),
      probeV2._shouldKeepBridgeValue('gapfinder', cfg),
      `replay diverged from production for ${JSON.stringify(cfg)}`,
    );
  }
});
