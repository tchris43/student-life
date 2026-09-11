// THE WALL AROUND THE OPS PASSWORD.
//
// Taylor asked for a memorable password on the ops page (2026-09-09). Setting
// ADMIN_PASSWORD to it would have moved prompt PUBLISHING — the product's IP — plus
// the session list and token usage behind the same short string. So ops got its own
// scoped credential (OPS_PASSWORD), mirroring the existing DRAFT_PASSWORD carve-out.
//
// This file is the only thing making that scoping real rather than conventional. The
// edit it exists to catch is someone wiring checkOpsAccess into a second route so
// "the easy password" works there too — which is exactly how a scoped credential
// quietly becomes a general one.
//
// WHY ITS OWN FILE, and this is not fastidiousness. The adminLimiter counts FAILED
// responses at 10 per 15 minutes per IP, and ops-snapshot.test.js spends that budget
// on its own 401s. In the same process these routes answer 429, which is a rejection
// and therefore passes a "did not open" assertion no matter what the gate does — the
// counter-example was run and the test stayed green with the bug in place. A separate
// file is a separate process with a fresh budget, which is what lets the assertion be
// a strict 401 and actually fail.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const ADMIN_PW = 'admin-secret-scope-test';
const OPS_PW = 'ops-only-secret-scope-test';
process.env.ADMIN_PASSWORD = ADMIN_PW;
process.env.OPS_PASSWORD = OPS_PW;

const { app } = require('../../server.js');

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  delete process.env.OPS_PASSWORD;
  if (server) await new Promise((r) => server.close(r));
});

// Four routes, each guarding something the ops credential must never reach:
// publishing a prompt, the session list, token usage, and the deployed commit.
//
// CE: changing any of these to checkOpsAccess. Run it — the route flips to 200 and
// this test goes red naming the route.
test('the ops password opens NOTHING but the ops route', async () => {
  const forbidden = [
    '/api/prompt?agent=agent1',
    '/api/admin/sessions',
    '/api/admin/token-usage',
    '/api/admin/version',
  ];
  for (const route of forbidden) {
    const res = await fetch(`${baseUrl}${route}`, {
      headers: { 'X-Admin-Password': OPS_PW },
    });
    assert.equal(res.status, 401,
      `${route} must reject the ops password with 401 (got ${res.status})`);
  }
});

// The other half of the same claim: the ops route really does accept it, so a green
// run above means "scoped", not "the password is simply wrong everywhere".
test('...and it does open the ops route', async () => {
  const res = await fetch(`${baseUrl}/api/ops`, {
    headers: { 'X-Admin-Password': OPS_PW },
  });
  assert.notEqual(res.status, 401, 'the ops credential must work on its own route');
});

// THE RATE LIMIT CAME WITH THE ROUTE.
//
// Moving /api/admin/ops to /api/ops (2026-09-11) also moved it off the
// `app.use('/api/admin', adminLimiter)` mount. That mount is the ONLY thing bounding
// brute force against OPS_PASSWORD, which is deliberately allowed to be short — the
// AUDIT on checkOpsAccess leans on it explicitly to justify accepting a weak
// credential. A rename that silently dropped it would have turned a documented,
// bounded exposure into an unbounded one with nothing going red.
//
// Declared LAST on purpose: it spends the whole 10-per-15-minutes failure budget for
// this process's IP, so every strict-401 assertion above must run before it.
//
// CE: delete `app.use('/api/ops', adminLimiter)` and this test never sees a 429.
test('/api/ops is rate-limited — the mount moved with the route', async () => {
  let sawRateLimit = false;
  for (let i = 0; i < 14; i += 1) {
    const res = await fetch(`${baseUrl}/api/ops`, {
      headers: { 'X-Admin-Password': 'wrong-on-purpose' },
    });
    if (res.status === 429) { sawRateLimit = true; break; }
    assert.equal(res.status, 401, 'until the cap, a wrong password is a plain 401');
  }
  assert.ok(sawRateLimit,
    'repeated wrong passwords must hit the limiter — without it OPS_PASSWORD is brute-forceable');
});
