// Regression tests for GET /api/admin/version — "what commit is production running?"
//
// WHY THIS ENDPOINT EXISTS. On 2026-09-03 the $7.99 subscription + spend-cap work
// merged to main at 23:13 UTC. Production kept serving the OLD build until roughly
// 21:58 UTC the next day, when an unrelated commit triggered a deploy. For ~22 hours
// the spend ledger recorded nothing (cost_usd NULL on every row in the window) and
// nobody could tell, because nothing in this repo could answer "what is deployed?".
// One curl against this route is now the answer.
//
// SECURITY POSTURE. Admin-gated, not public. A commit SHA tells an outsider exactly
// which published fixes a host is missing; Summit is mid-security-assessment with BYU
// CES SOC, so the conservative default is the right one. The 401-not-404 test below is
// what pins that — an ungated version route would still pass every other assertion here.
//
// Strategy mirrors prompt-draft-auth.test.js: spawn the real Express app in-process.
//
// The credential travels in the `x-admin-password` HEADER, never a query string —
// checkAdminPassword reads only the header, and a password in a URL would land in
// Render's request logs and in browser history. Asserting the header form here is
// what keeps a later "convenience" query-param fallback from passing these tests.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const ADMIN_PW = 'admin-secret-version-test';
process.env.ADMIN_PASSWORD = ADMIN_PW;

const { app } = require('../../server.js');

let server;
let baseUrl;

// Saved so this file cannot leak a fake SHA into another test file's process.
const ORIGINAL_COMMIT = process.env.RENDER_GIT_COMMIT;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (ORIGINAL_COMMIT === undefined) delete process.env.RENDER_GIT_COMMIT;
  else process.env.RENDER_GIT_COMMIT = ORIGINAL_COMMIT;
  if (server) await new Promise((r) => server.close(r));
});

// CONTRACT 1 — the route is GATED, and the gate is the reason it is not public.
// Counter-example: delete the checkAdminPassword line and this goes 200, red.
test('rejects a request with no admin password', async () => {
  const res = await fetch(`${baseUrl}/api/admin/version`);
  assert.equal(res.status, 401, 'version must be admin-gated, not public');
});

// CONTRACT 2 — 401 rather than 404. Distinguishes "gated" from "absent": a route
// that does not exist would also fail CONTRACT 1, for the wrong reason.
// Counter-example: delete the route entirely and this goes 404, red.
test('a wrong password is rejected as unauthorized, not as missing', async () => {
  const res = await fetch(`${baseUrl}/api/admin/version`, {
    headers: { 'x-admin-password': 'wrong-one' },
  });
  assert.equal(res.status, 401);
  assert.notEqual(res.status, 404, 'route must exist and be gated, not simply absent');
});

// CONTRACT 3 — with the password it reports the deployed commit.
// Counter-example: return a hardcoded string instead of reading the env var; the
// assertion on the injected SHA goes red.
test('reports RENDER_GIT_COMMIT when Render has set it', async () => {
  process.env.RENDER_GIT_COMMIT = 'abc1234def5678';
  const res = await fetch(`${baseUrl}/api/admin/version`, {
    headers: { 'x-admin-password': ADMIN_PW },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.commit, 'abc1234def5678');
  assert.equal(typeof body.bootedAt, 'string', 'bootedAt distinguishes a redeploy from a restart');
});

// CONTRACT 4 — FIRST-USE / absent case. Local dev and any non-Render host have no
// RENDER_GIT_COMMIT. It must degrade to a stated 'unknown', never crash and never
// invent a SHA — an invented one is worse than none, because it would read as proof.
// Counter-example: `commit: process.env.RENDER_GIT_COMMIT` with no fallback returns
// undefined, JSON-drops the key, and this goes red on the equal().
test('degrades to "unknown" when the env var is absent', async () => {
  delete process.env.RENDER_GIT_COMMIT;
  const res = await fetch(`${baseUrl}/api/admin/version`, {
    headers: { 'x-admin-password': ADMIN_PW },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.commit, 'unknown');
});

// CONTRACT 5 — NEGATIVE. The payload is an allowlist, not "whatever is handy".
// This endpoint sits next to process.env; a later edit that spreads more of it in
// would leak credentials to anyone holding the admin password.
// Counter-example: add `env: process.env` to the response and this goes red.
test('returns only the allowlisted keys, never arbitrary env', async () => {
  process.env.RENDER_GIT_COMMIT = 'abc1234def5678';
  const res = await fetch(`${baseUrl}/api/admin/version`, {
    headers: { 'x-admin-password': ADMIN_PW },
  });
  const body = await res.json();
  assert.deepEqual(
    Object.keys(body).sort(),
    ['bootedAt', 'branch', 'commit', 'service'],
    'payload shape is fixed — widening it needs a deliberate edit to this assertion',
  );
  const serialized = JSON.stringify(body);
  assert.ok(!serialized.includes(ADMIN_PW), 'must never echo a credential');
});
