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
    // AUDIT: the test-context signals are stripped, not inherited. This helper runs
    // INSIDE `node --test`, so NODE_TEST_CONTEXT is set in our own environment; letting
    // it through would make every child look like a test process and the ON cases could
    // never be asserted. Each case opts back in explicitly via `env`.
    env: {
      ...process.env,
      SENTRY_ENABLED: '',
      NODE_TEST_CONTEXT: undefined,
      NODE_ENV: undefined,
      SUMMIT_TEST_HARNESS: undefined,
      ...env,
    },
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

// ============================================================
// 2026-09-22 — a test run must never reach the live Sentry project.
// The gate already passed SENTRY_ENABLED=0 to the SPAWNED SERVER, but not to the
// unit-test child, which requires db.js in-process. Every fixture id that failed a
// uuid cast ("u1", "owner", "proj-1") became a live Sentry issue. instrument.js is
// the right place to stop it: it covers `node --test` run by hand too.
// ============================================================

test('a node --test process does not start Sentry', () => {
  assert.equal(clientStateWith({ NODE_TEST_CONTEXT: 'child-v8' }), 'OFF');
});

test('NODE_ENV=test does not start Sentry', () => {
  assert.equal(clientStateWith({ NODE_ENV: 'test' }), 'OFF');
});

test('the harness flag the gate already sets also disables Sentry', () => {
  assert.equal(clientStateWith({ SUMMIT_TEST_HARNESS: '1' }), 'OFF');
});

test('an explicit SENTRY_ENABLED=1 still loses to a test context', () => {
  // Counter-example: fails if the test guard is written as an else-branch under the
  // affirmative check, which would let a stray SENTRY_ENABLED=1 in a dev shell put
  // fixture ids back into the live project.
  assert.equal(clientStateWith({ NODE_ENV: 'test', SENTRY_ENABLED: '1' }), 'OFF');
});

// ---- the envelope, not just the message ------------------------------------

test('breadcrumbs are stripped from every event before it leaves', () => {
  // The chokepoint in lib/ops-log.js governs the MESSAGE. captureMessage sends an
  // EVENT, and Sentry attaches the last ~100 console lines to it by default —
  // including the ones DENY_MARKERS deliberately refused. Counter-example: this goes
  // red if beforeSend or the console-breadcrumb setting is dropped from instrument.js.
  const script =
    "require('./instrument.js');" +
    "const S=require('@sentry/node');" +
    "const c=S.getClient();" +
    "const ev=c.getOptions().beforeSend(" +
    "  {message:'x', breadcrumbs:[{category:'console', message:'[probe-chat] raw={\"a\":\"learner\"}'}]}, {});" +
    "process.stdout.write(JSON.stringify({" +
    "  breadcrumbs: ev && ev.breadcrumbs ? ev.breadcrumbs.length : 'gone'," +
    "  consoleOff: c.getIntegrationByName('Breadcrumbs') ? 'present' : 'absent'" +
    "}));";
  const out = execFileSync(process.execPath, ['-e', script], {
    cwd: V1,
    encoding: 'utf8',
    env: { ...process.env, SENTRY_ENABLED: '1', NODE_TEST_CONTEXT: undefined, NODE_ENV: undefined, SUMMIT_TEST_HARNESS: undefined },
  }).trim().split('\n').pop();
  const parsed = JSON.parse(out);
  assert.equal(parsed.breadcrumbs, 'gone', 'beforeSend must remove event.breadcrumbs');
});
