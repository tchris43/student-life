// @covers X3 (seeded from risk_register.md — claim not yet confirmed by a human)
// Tests for lib/feature-flags.js — the one flag reader (Taylor 2026-08-19).
//
// The bug this prevents is SILENT: a flag spelled the "wrong" way reads off, and
// the symptom is "the feature is broken", pointing at the code instead of the env.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { isFlagOn, isFlagOff } = require('../../lib/feature-flags.js');

test('every reasonable spelling of yes reads as ON', () => {
  // Counter-example: going back to a single `=== '1'` (or `=== 'true'`) check,
  // which is exactly the split that made MISCONCEPTION_CARDS_ENABLED=1 a silent no-op.
  for (const v of ['1', 'true', 'TRUE', 'True', 'yes', 'YES', 'on', 'ON', ' true ', '\ttrue\n']) {
    assert.strictEqual(isFlagOn('F', { F: v }), true, `expected ON for ${JSON.stringify(v)}`);
  }
});

test('off, absent, and blank all read as OFF', () => {
  // The blank case matters most: an env var declared with no value is the shape a
  // dashboard produces when someone clears it, and it must never read as on.
  for (const v of ['0', 'false', 'FALSE', 'no', 'off', '', '   ', 'maybe', 'enabled']) {
    assert.strictEqual(isFlagOn('F', { F: v }), false, `expected OFF for ${JSON.stringify(v)}`);
  }
  assert.strictEqual(isFlagOn('F', {}), false, 'absent -> off');
});

test('a non-string value never reads as on', () => {
  // Guards against a caller passing a parsed config object rather than env.
  for (const v of [1, true, {}, [], null, undefined]) {
    assert.strictEqual(isFlagOn('F', { F: v }), false);
  }
});

test('isFlagOff is the exact inverse', () => {
  assert.strictEqual(isFlagOff('F', { F: 'true' }), false);
  assert.strictEqual(isFlagOff('F', {}), true);
});

test('PAYWALL_DISABLED is deliberately NOT routed through this module', () => {
  // A parsing convenience must never be able to switch billing off. If this test
  // fails, someone widened the paywall check — that is Taylor's call to make
  // knowingly, not a side effect of a flag cleanup.
  const fs = require('node:fs');
  const path = require('node:path');
  const server = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  assert.ok(
    !server.includes("isFlagOn('PAYWALL_DISABLED')"),
    'PAYWALL_DISABLED must stay a strict === \'1\' check',
  );
  assert.ok(server.includes("PAYWALL_DISABLED === '1'"), 'the strict check is still there');
});
