// @covers A6
//
// FOUND BY THE PILOT SUITE (2026-10-05): the money-path limiter (server.js,
// apiLimiter on /api/chat, /api/session/summary, /api/session/score,
// /api/session/continue-summary) allowed 30 requests a minute PER IP. A classroom
// on shared campus wifi reaches us from ONE public IP, so thirty students taking
// the probe together share thirty requests a minute between them — the class
// stalls on "Too many requests" a minute in, and it looks like Summit is broken.
//
// THE CONTRACT (Taylor, ruling #91, 2026-10-05): key the limiter per SIGNED-IN
// USER, falling back to the IP only for signed-out requests. Keep 30/min.
//   - two different users from the same IP each get their own 30;
//   - one user still cannot exceed 30;
//   - signed-out requests from one IP still share one 30.
//
// The endpoint used is /api/session/continue-summary with an empty body: it is
// behind the same limiter and answers 400/503 without calling the model, so every
// request is cheap and the only 429s come from the limiter.
//
// RED-BEFORE-GREEN (2026-10-05): against 19ccb60 the second user's first request
// is already 429 — they inherited the first user's spent IP budget.

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const { app } = require('../../server.js');

let server;
let baseUrl;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); }); });
});
test.after(() => new Promise((r) => server.close(r)));

async function hit(userId) {
  const headers = { 'Content-Type': 'application/json' };
  if (userId) headers['X-Test-User-Id'] = userId;
  const res = await fetch(`${baseUrl}/api/session/continue-summary`, { method: 'POST', headers, body: '{}' });
  await res.text();
  return res.status;
}
async function burst(userId, n) {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(await hit(userId));
  return out;
}

test('two students on one IP each get their own 30, and neither can exceed it', async () => {
  const a = await burst('student-a', 31);
  assert.ok(a.slice(0, 30).every((s) => s !== 429), 'student A gets 30');
  assert.equal(a[30], 429, 'student A cannot take a 31st');

  const b = await burst('student-b', 30);
  assert.ok(b.every((s) => s !== 429), 'student B, same IP, still has all 30 of their own');
  assert.equal(await hit('student-b'), 429, 'and B is capped at 30 too');
});

test('signed-out requests from one IP still share a single 30', async () => {
  const anon = await burst(null, 31);
  assert.ok(anon.slice(0, 30).every((s) => s !== 429));
  assert.equal(anon[30], 429, 'the IP fallback still limits signed-out traffic');
});
