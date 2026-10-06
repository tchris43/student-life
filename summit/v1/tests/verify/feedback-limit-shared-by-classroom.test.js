// @covers A6
//
// HOUSEKEEPING after ruling #91 (2026-10-05): feedbackLimiter (POST /api/feedback,
// 5 per 10 min) was per IP, so a classroom on one campus IP shared five reports.
// It now keys like apiLimiter: `user:<id>` signed in, `ip:<ipKeyGenerator(ip)>`
// signed out (userOrIpRateLimitKey). Ruling #102 made the widget actually SEND the
// sign-in, so signed-in reports reach the per-user key (browser half:
// tests/browser/feedback-widget-sends-no-sign-in.spec.js).
//
// HOW THIS TESTS WITH REAL REQUESTS (ruling #102 asked for that instead of the old
// source-text check). The production feedbackLimiter is skipped whenever the
// test-auth flag is on, and that flag is the only way a test can be a signed-in user
// in server.js. So this builds the REAL limiter — express-rate-limit with the exact
// exported `feedbackLimiterOptions` (window, max, keyGenerator, message), only
// `skip` replaced with "never" — in a small express app whose one middleware sets
// req.user_id from a header, the way the real auth middleware does, and sends real
// HTTP requests from one IP (127.0.0.1).
//
// COUNTER-EXAMPLE (run 2026-10-05): change feedbackLimiterOptions.keyGenerator in
// server.js to `(req) => \`ip:${ipKeyGenerator(req.ip)}\`` -> the two-students test
// goes red (student B's first report is 429), as does the identity check.

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const rateLimit = require('express-rate-limit');

const server = require('../../server.js');

test('the shared key: signed in -> the user; signed out -> the IP', () => {
  const key = server.userOrIpRateLimitKey;
  assert.equal(key({ user_id: 'stu-1', ip: '10.0.0.7' }), 'user:stu-1');
  assert.equal(key({ user_id: 'stu-2', ip: '10.0.0.7' }), 'user:stu-2');
  assert.match(key({ user_id: null, ip: '10.0.0.7' }), /^ip:10\.0\.0\.7$/);
});

test('feedbackLimiter is built with the shared key', () => {
  assert.equal(server.feedbackLimiterOptions.keyGenerator, server.userOrIpRateLimitKey);
  assert.equal(server.feedbackLimiterOptions.max, 5, 'the number is unchanged');
});

function feedbackApp() {
  const app = express();
  app.use((req, _res, next) => { req.user_id = req.headers['x-user'] || null; next(); });
  app.use('/api/feedback', rateLimit({ ...server.feedbackLimiterOptions, skip: () => false }));
  app.post('/api/feedback', (_req, res) => res.json({ ok: true }));
  return app;
}
async function withServer(app, fn) {
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  try { return await fn(`http://127.0.0.1:${srv.address().port}`); }
  finally { await new Promise((r) => srv.close(r)); }
}
async function send(base, user) {
  const res = await fetch(`${base}/api/feedback`, { method: 'POST', headers: user ? { 'x-user': user } : {} });
  await res.text();
  return res.status;
}

test('two signed-in students on one IP each get their own five; neither gets a sixth', async () => {
  await withServer(feedbackApp(), async (base) => {
    for (let i = 0; i < 5; i += 1) assert.equal(await send(base, 'student-a'), 200, `A report ${i + 1}`);
    assert.equal(await send(base, 'student-a'), 429, 'A is capped at 5');
    for (let i = 0; i < 5; i += 1) assert.equal(await send(base, 'student-b'), 200, `B report ${i + 1} — same IP, own budget`);
    assert.equal(await send(base, 'student-b'), 429, 'B is capped at 5 too');
  });
});

test('signed-out reports from one IP share a single five', async () => {
  await withServer(feedbackApp(), async (base) => {
    for (let i = 0; i < 5; i += 1) assert.equal(await send(base, null), 200);
    assert.equal(await send(base, null), 429);
  });
});
