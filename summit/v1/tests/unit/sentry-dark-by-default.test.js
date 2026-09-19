// Sentry must stay OFF unless SENTRY_ENABLED is explicitly set.
//
// This is not a preference. §3 of the security artifacts sent to CES SOC on 2026-09-04
// states Summit has no analytics vendor, and §7 commits us to disclosing a new
// subprocessor BEFORE it reaches a BYU course. Until that email goes out, a change that
// silently initialises Sentry in production breaks a written commitment to a security
// reviewer — and it would do so invisibly, because nothing user-facing changes.
//
// See notes/legal/14_Sentry_monitoring_subprocessor_note.md.
//
// instrument.js initialises on require, so each case runs in its own child process.
//
// Run: node --test tests/unit/sentry-dark-by-default.test.js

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
    "process.stdout.write(require('@sentry/node').getClient() ? 'INITIALISED' : 'DARK');";
  return execFileSync(process.execPath, ['-e', script], {
    cwd: V1,
    encoding: 'utf8',
    env: { ...process.env, SENTRY_ENABLED: '', ...env },
  }).trim().split('\n').pop();
}

test('Sentry is DARK when SENTRY_ENABLED is unset', () => {
  assert.equal(clientStateWith({}), 'DARK');
});

test('Sentry is DARK when SENTRY_ENABLED is explicitly off', () => {
  // Counter-example: a truthiness check like `if (process.env.SENTRY_ENABLED)` instead
  // of isFlagOn() turns these red — the string "0" and the string "false" are both
  // truthy in JavaScript, which would enable Sentry for someone trying to disable it.
  for (const value of ['0', 'false', 'no', 'off']) {
    assert.equal(clientStateWith({ SENTRY_ENABLED: value }), 'DARK', `SENTRY_ENABLED=${value} must stay dark`);
  }
});

test('Sentry initialises only when SENTRY_ENABLED is genuinely on', () => {
  for (const value of ['1', 'true', 'yes', 'on', 'TRUE', ' 1 ']) {
    assert.equal(clientStateWith({ SENTRY_ENABLED: value }), 'INITIALISED', `SENTRY_ENABLED=${value} must enable`);
  }
});
