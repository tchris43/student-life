// Sentry runs by default, and SENTRY_ENABLED=0 must actually stop it.
//
// Taylor ruled 2026-09-19 that monitoring is on. That makes the kill switch the
// load-bearing half: if `SENTRY_ENABLED=0` ever silently fails to disable, the only way
// to stop data reaching a third party is a code deploy — and the reason to reach for it
// would be an incident or a request from the CES SOC reviewer, neither of which leaves
// time for one. See notes/legal/14_Sentry_monitoring_subprocessor_note.md.
//
// instrument.js initialises on require, so each case runs in its own child process.
//
// Run: node --test tests/unit/sentry-kill-switch.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const V1 = path.join(__dirname, '..', '..');

/** Require instrument.js in a child process and report whether a Sentry client exists. */
function clientStateWith(env) {
  const script =
    "require('./instrument.js');" +
    "process.stdout.write(require('@sentry/node').getClient() ? 'ON' : 'OFF');";
  return execFileSync(process.execPath, ['-e', script], {
    cwd: V1,
    encoding: 'utf8',
    env: { ...process.env, SENTRY_ENABLED: '', ...env },
  }).trim().split('\n').pop();
}

test('Sentry runs when SENTRY_ENABLED is unset', () => {
  // Counter-example: this turns red if someone swaps the check for
  // lib/feature-flags.js's isFlagOn(), which treats an unset variable as OFF — and the
  // variable is unset in every environment today, so monitoring would quietly vanish.
  assert.equal(clientStateWith({}), 'ON');
});

test('the kill switch disables Sentry for every reasonable spelling of off', () => {
  for (const value of ['0', 'false', 'no', 'off', 'OFF', ' 0 ']) {
    assert.equal(clientStateWith({ SENTRY_ENABLED: value }), 'OFF', `SENTRY_ENABLED=${value} must disable`);
  }
});

test('Sentry runs for affirmative values too', () => {
  for (const value of ['1', 'true', 'yes', 'on']) {
    assert.equal(clientStateWith({ SENTRY_ENABLED: value }), 'ON', `SENTRY_ENABLED=${value} must run`);
  }
});
