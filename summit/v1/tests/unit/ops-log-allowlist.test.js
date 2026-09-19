// Contract test for the ONE chokepoint that decides what console output reaches Sentry.
//
// The invariant: learner-authored text and model output NEVER leave the process, and
// only the vetted operational families do. This is a privacy boundary filed with a
// security reviewer (notes/legal/), not a preference — so it gets a test that fails
// loudly if someone widens the allowlist or drops the redaction guard.
//
// Run: node --test tests/unit/ops-log-allowlist.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const opsLog = require('../../lib/ops-log.js');

// ---- what must be forwarded ------------------------------------------------

test('an allowlisted operational failure is forwarded', () => {
  const v = opsLog.decide(['[db] getSessionMeta failed session=abc123:', 'connection reset']);
  assert.equal(v.forward, true);
  assert.match(v.message, /getSessionMeta failed/);
});

test('every allowlisted tag actually decides to forward', () => {
  // Counter-example: this fails if a tag is added to ALLOWED_TAGS with a character
  // extractTag's pattern does not accept, which would make the entry silently inert.
  for (const tag of opsLog.ALLOWED_TAGS) {
    const v = opsLog.decide([`[${tag}] something failed id=1: boom`]);
    assert.equal(v.forward, true, `tag "${tag}" is in the allowlist but does not forward`);
  }
});

// ---- what must NOT be forwarded --------------------------------------------

test('a tag that is not allowlisted is never forwarded', () => {
  // [probe-chat] and [fluency-drill] run inside a learner turn. Deliberately absent.
  for (const line of ['[probe-chat] turn complete', '[fluency-drill] card shown', '[end_intake] done']) {
    assert.equal(opsLog.decide([line]).forward, false, `"${line}" must not forward`);
  }
});

test('an untagged console line is never forwarded', () => {
  assert.equal(opsLog.decide(['Summit v1 server running on http://localhost:3000']).forward, false);
});

test('a deny marker blocks the line even under an allowlisted tag', () => {
  // This is the real leak shape: lib/curriculum-designer.js and lib/fluency-drill.js
  // both log `raw=<model tool input>`. If either were ever retagged [db], the tag
  // check alone would pass it.
  const v = opsLog.decide(['[db] tool input parse failed: Unexpected token raw={"answer":"the learner wrote this"}']);
  assert.equal(v.forward, false);
  assert.equal(v.reason, 'deny-marker');
  assert.equal(v.message, null);
});

test('an email address blocks the line even under an allowlisted tag', () => {
  const v = opsLog.decide(['[redeem-code] failed for student@byu.edu: already used']);
  assert.equal(v.forward, false);
  assert.equal(v.reason, 'deny-marker');
});

// ---- the redaction guard ---------------------------------------------------

test('an oversized argument is truncated, never forwarded whole', () => {
  const huge = 'x'.repeat(5000);
  const v = opsLog.decide([`[score] unexpected payload`, huge]);
  assert.equal(v.forward, true);
  assert.ok(v.message.length <= opsLog.MAX_MESSAGE_CHARS + 32, 'message exceeded the hard cap');
  assert.ok(!v.message.includes(huge), 'the full oversized argument survived into the message');
  assert.match(v.message, /truncated/);
});

test('an object argument is stringified and bounded', () => {
  const v = opsLog.decide(['[score] unusually long transcript', { session_id: 'abc', approxInputTokens: 51000 }]);
  assert.equal(v.forward, true);
  assert.match(v.message, /approxInputTokens/);
  assert.ok(v.message.length <= opsLog.MAX_MESSAGE_CHARS + 32);
});

// ---- the installed interceptor --------------------------------------------

test('install() always passes through to the real console, forwarded or not', () => {
  const printed = [];
  const sent = [];
  const realError = console.error;
  console.error = (...a) => printed.push(a.join(' '));

  const fakeSentry = { logger: { error: (m) => sent.push(m), warn: () => {}, info: () => {} } };
  const fresh = requireFresh('../../lib/ops-log.js');
  fresh.install(fakeSentry);

  console.error('[db] write failed session=1: boom');
  console.error('[probe-chat] learner said something private');

  const patched = console.error;
  console.error = realError;

  assert.equal(printed.length, 2, 'both lines must still print to the console');
  assert.equal(sent.length, 1, 'only the allowlisted line may reach Sentry');
  assert.match(sent[0], /write failed/);
  assert.notEqual(patched, realError);
});

test('a throwing Sentry client cannot break the console line', () => {
  const printed = [];
  const realWarn = console.warn;
  console.warn = (...a) => printed.push(a.join(' '));

  const explodingSentry = { logger: { warn() { throw new Error('sentry down'); }, error() {}, info() {} } };
  const fresh = requireFresh('../../lib/ops-log.js');
  fresh.install(explodingSentry);

  assert.doesNotThrow(() => console.warn('[sweep] stranded scoring session=1 — re-firing'));

  console.warn = realWarn;
  assert.equal(printed.length, 1);
});

/** Load a second, un-installed copy of the module (install() is once-per-instance). */
function requireFresh(rel) {
  const p = require.resolve(rel);
  delete require.cache[p];
  const m = require(rel);
  delete require.cache[p];
  return m;
}
