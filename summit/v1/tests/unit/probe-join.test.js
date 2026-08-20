// Contract tests for the probe join-code parser — public/probe-join.js.
//
// This is the CONTRACT TEST for a shared surface (CLAUDE.md step 5b): the parser
// has two consumers — the join-a-probe modal behind the Begin funnel, and the
// code field on the student home screen. A contract test on the surface, not one
// test per consumer, is what stops the two from silently diverging under a future
// edit by someone who never greps for the second call site.
//
// Honest floor: this pins the parser. It cannot catch a consumer that stops
// CALLING it and hand-rolls its own regex again — that is what the shared module
// exists to make obvious in review, not something a test can enforce.

const test = require('node:test');
const assert = require('node:assert');
const { resolveProbeTarget, probeTargetUrl } = require('../../public/probe-join.js');

const ID = 'a440311c-af78-40de-85e8-d5aac61cc3d8';

// ── what students actually paste ─────────────────────────────────────────
// Counter-example for the whole group: a parser that only accepts a bare id
// tells a student who pasted the link their professor sent that it is invalid.
test('a full probe URL resolves to its materialId', () => {
  const t = resolveProbeTarget('https://summit.example.com/probe.html?materialId=' + ID);
  assert.deepEqual(t, { param: 'materialId', id: ID });
});

test('a URL with extra query params still resolves', () => {
  const t = resolveProbeTarget('https://x/probe.html?utm=email&materialId=' + ID + '&ref=lms');
  assert.deepEqual(t, { param: 'materialId', id: ID });
});

test('a bare query fragment resolves — new URL() would throw on this', () => {
  assert.deepEqual(resolveProbeTarget('?materialId=' + ID), { param: 'materialId', id: ID });
  assert.deepEqual(resolveProbeTarget('probe.html?materialId=' + ID), { param: 'materialId', id: ID });
});

test('a bare id resolves, and defaults to materialId', () => {
  assert.deepEqual(resolveProbeTarget(ID), { param: 'materialId', id: ID });
});

test('surrounding whitespace is trimmed', () => {
  assert.deepEqual(resolveProbeTarget('   ' + ID + '  \n'), { param: 'materialId', id: ID });
});

// sessionId and materialId route to DIFFERENT query params. Counter-example:
// collapsing both to materialId sends a student re-opening their own finished run
// to a fresh probe instead of their report.
test('a sessionId link keeps its own param — it is not a materialId', () => {
  const t = resolveProbeTarget('https://x/probe.html?sessionId=probe-v2-fc41a329');
  assert.deepEqual(t, { param: 'sessionId', id: 'probe-v2-fc41a329' });
  assert.equal(probeTargetUrl(t), '/probe.html?sessionId=probe-v2-fc41a329');
});

// ── what must be rejected ────────────────────────────────────────────────
// Counter-example for the group: passing unusable input through produces a URL
// that 404s with no explanation, which reads to the student as "Summit is broken"
// rather than "that isn't the code."
test('empty, whitespace, and null resolve to null', () => {
  for (const bad of ['', '   ', '\n\t', null, undefined]) {
    assert.equal(resolveProbeTarget(bad), null, JSON.stringify(bad) + ' must be null');
  }
});

test('prose and anything with whitespace or a path separator is rejected', () => {
  for (const bad of [
    'ask your professor for the link',
    'my probe',
    '../../etc/passwd',
    'https://evil.example.com/',
    'ab',                       // too short to be an id
  ]) {
    assert.equal(resolveProbeTarget(bad), null, JSON.stringify(bad) + ' must be null');
  }
});

// A link whose param is present but whose VALUE is junk must fail, not fall
// through to the bare-id branch and resolve to the whole pasted string.
test('a link with a malformed id is rejected, not downgraded to a bare id', () => {
  assert.equal(resolveProbeTarget('https://x/probe.html?materialId=%%%'), null);
  assert.equal(resolveProbeTarget('https://x/probe.html?materialId=a'), null);
});

// ── encoding happens exactly once ────────────────────────────────────────
// Counter-example: encoding inside resolveProbeTarget AND at the call site
// double-encodes, so the id arrives at the server with %2D where a - should be.
test('a percent-encoded link id is decoded once, then re-encoded once', () => {
  const t = resolveProbeTarget('https://x/probe.html?materialId=a%2Db%2Dc%2Dd%2De%2Df');
  assert.equal(t.id, 'a-b-c-d-e-f', 'decoded exactly once');
  assert.equal(probeTargetUrl(t), '/probe.html?materialId=a-b-c-d-e-f');
});

test('probeTargetUrl returns null for an unusable target rather than a broken URL', () => {
  for (const bad of [null, undefined, {}, { param: 'materialId' }]) {
    assert.equal(probeTargetUrl(bad), null);
  }
});
