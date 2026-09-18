// @covers A1 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit test for the auth-middleware test-backdoor production guard.
//
// SECURITY BOUNDARY: the SUMMIT_TEST_AUTH + X-Test-User-Id hook in the auth
// middleware (server.js ~L126) lets tests inject any user_id without a real
// JWT. This test pins that the backdoor is INERT when NODE_ENV === 'production'
// — defense-in-depth so a single misconfigured env var can't enable account
// impersonation in prod.
//
// Counter-example (what makes this fail): removing the
// `process.env.NODE_ENV !== 'production'` guard from the test-auth condition.
// Then a production deploy that also had SUMMIT_TEST_AUTH=1 + an X-Test-User-Id
// header would attach an arbitrary user_id -> /api/me/credits returns 200/500
// instead of 401. Origin: Taylor 2026-06-10 (Ring 1 comprehension audit, node 1).

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL_GET_PROFILE = db.getProfile;
const ORIGINAL_NODE_ENV = process.env.NODE_ENV;

function restoreNodeEnv() {
  if (ORIGINAL_NODE_ENV === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = ORIGINAL_NODE_ENV;
}

let server;
let baseUrl;

test.before(async () => {
  // Mock getProfile so a FIRED backdoor reaches a 200 — that's what
  // distinguishes "backdoor attached a user_id" (200) from "stayed null" (401).
  db.getProfile = async (userId) => ({ userId, creditBalance: 7, isBypass: false });
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  db.getProfile = ORIGINAL_GET_PROFILE;
  restoreNodeEnv();
  if (server) server.close();
});

// NEGATIVE CONTROL — the security assertion.
// In production the X-Test-User-Id backdoor must NOT attach a user_id, so an
// authed route falls through to 401 sign_in_required.
test('test-auth backdoor is INERT when NODE_ENV=production', async () => {
  process.env.NODE_ENV = 'production';
  try {
    const res = await fetch(`${baseUrl}/api/me/credits`, {
      headers: { 'X-Test-User-Id': 'attacker-injected-uuid' },
    });
    assert.equal(res.status, 401, 'backdoor fired in production — NODE_ENV guard missing');
    const body = await res.json();
    assert.equal(body.error, 'sign_in_required');
  } finally {
    restoreNodeEnv();
  }
});

// POSITIVE CONTROL — the harness must still work outside production.
// Proves the new guard did not break the SUMMIT_TEST_AUTH hook in dev/test.
test('test-auth backdoor still fires when NODE_ENV!=production', async () => {
  process.env.NODE_ENV = 'test';
  try {
    const res = await fetch(`${baseUrl}/api/me/credits`, {
      headers: { 'X-Test-User-Id': 'dev-test-user' },
    });
    assert.equal(res.status, 200, 'backdoor did not fire in test mode — harness broken');
    const body = await res.json();
    assert.equal(body.creditBalance, 7);
  } finally {
    restoreNodeEnv();
  }
});
