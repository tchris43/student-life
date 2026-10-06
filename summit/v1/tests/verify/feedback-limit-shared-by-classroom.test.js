// @covers A6
//
// HOUSEKEEPING after ruling #91 (2026-10-05): the money-path limiter was moved to a
// per-USER key, but feedbackLimiter (POST /api/feedback, 5 per 10 min) was still per
// IP. A classroom on campus wifi shares one public IP, so the sixth student in the
// room to hit a bug and press "send feedback" was refused — the reports we most want
// during a pilot are exactly the ones lost.
//
// THE CONTRACT: feedbackLimiter keys the same way apiLimiter does — `user:<id>` for
// a signed-in request, `ip:<ipKeyGenerator(ip)>` only when signed out. Still 5/10min.
//
// WHY THIS IS NOT AN HTTP TEST: feedbackLimiter is skipped whenever the test-auth
// flag is on (server.js), and the test-auth flag is the only way a test can be a
// signed-in user. So this pins the SHARED key function by behaviour, and pins that
// both limiters are built with it.
//
// RED-BEFORE-GREEN (2026-10-05): against 140959b there is no shared key function
// (each limiter had its own inline rule) and feedbackLimiter had no keyGenerator.

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const server = require('../../server.js');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
function limiterBlock(name) {
  const start = SRC.indexOf(`const ${name} = rateLimit({`);
  assert.notEqual(start, -1, `${name} not found in server.js`);
  return SRC.slice(start, SRC.indexOf('\n});', start));
}

test('the shared key: signed in -> the user; signed out -> the IP', () => {
  const key = server.userOrIpRateLimitKey;
  assert.equal(typeof key, 'function', 'server.js must export the shared limiter key');
  assert.equal(key({ user_id: 'stu-1', ip: '10.0.0.7' }), 'user:stu-1');
  assert.equal(key({ user_id: 'stu-2', ip: '10.0.0.7' }), 'user:stu-2', 'same IP, different student, different bucket');
  assert.match(key({ user_id: null, ip: '10.0.0.7' }), /^ip:10\.0\.0\.7$/);
});

test('both feedbackLimiter and apiLimiter are keyed by it', () => {
  assert.match(limiterBlock('feedbackLimiter'), /keyGenerator:\s*userOrIpRateLimitKey/);
  assert.match(limiterBlock('apiLimiter'), /keyGenerator:\s*userOrIpRateLimitKey/);
  assert.match(limiterBlock('feedbackLimiter'), /max:\s*5\b/, 'the number is unchanged');
});
