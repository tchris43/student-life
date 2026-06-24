// In-process integration test for POST /api/demo/start (public Demo Mode).
//
// Mirrors why-summit-routes.test.js: real app via app.listen(0), db.* mocked by
// reassignment. The key difference from why_summit: Demo Mode is PUBLIC, so NO
// auth header is sent — these tests prove an unauthenticated guest can mint a
// session. Stays under the demoLimiter cap (5/10min): only 3 POSTs total.
//
// Run: node --test tests/unit/demo-routes.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  insertDemoSessionStub: db.insertDemoSessionStub,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });
});
test.after(() => { restoreDb(); return new Promise((r) => server.close(r)); });

function post(path) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
}

test('demo/start: no auth → 200, mints a demo- session, stub called once (guest)', async (t) => {
  t.after(restoreDb);
  const stubs = [];
  db.isEnabled = () => true;
  db.insertDemoSessionStub = async (args) => { stubs.push(args); };

  const res = await post('/api/demo/start'); // deliberately NO auth header
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.match(body.sessionId, /^demo-/);
  assert.equal(stubs.length, 1);
  assert.equal(stubs[0].sessionId, body.sessionId);
  // Counter-example: fails if the route ever starts requiring/forwarding a
  // userId — the demo session must stay ownerless so /api/chat's gate is skipped.
  assert.equal('userId' in stubs[0], false);
});

test('demo/start: DB disabled → 503 demo_unavailable (no row to skip the gate)', async (t) => {
  t.after(restoreDb);
  let minted = false;
  db.isEnabled = () => false;
  db.insertDemoSessionStub = async () => { minted = true; };

  const res = await post('/api/demo/start');
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'demo_unavailable');
  // Counter-example: fails if it mints an id without a DB (which /api/chat would
  // then treat as a first turn and gate in prod).
  assert.equal(minted, false);
});

test('demo/start: stub throws → 500 demo_start_failed', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.insertDemoSessionStub = async () => { throw new Error('boom'); };

  const res = await post('/api/demo/start');
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'demo_start_failed');
});
