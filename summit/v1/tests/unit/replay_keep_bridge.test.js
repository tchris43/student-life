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

test('process-focused Gap-Finder replay KEEPS bridge_value (matches production)', () => {
  // No answer_mode set = process-focused = the normal Gap-Finder run.
  assert.strictEqual(keepBridgeForReplay({}), true);
  assert.strictEqual(keepBridgeForReplay({ gapfinder_answer_mode: 'exact' }), true);
  assert.strictEqual(keepBridgeForReplay(null), true);
});

test('answer-focused Gap-Finder replay DROPS bridge_value (matches production)', () => {
  assert.strictEqual(
    keepBridgeForReplay({ gapfinder_answer_mode: 'production' }),
    false,
  );
});

test('the original swapped-argument call is what always returned false', () => {
  // Reproduce the exact pre-fix call shape. This is the counter-example: it
  // documents that the old code could not return true for ANY config, which is
  // why the bug produced no error and no visible symptom.
  const swapped = (probeConfig) => probeV2._shouldKeepBridgeValue(probeConfig, 'gapfinder');
  assert.strictEqual(swapped({}), false);
  assert.strictEqual(swapped({ gapfinder_answer_mode: 'production' }), false);
  // ...and the fixed call disagrees with it on the normal case. If these ever
  // match, the fix has been reverted.
  assert.notStrictEqual(keepBridgeForReplay({}), swapped({}));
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
