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
  // [fluency-drill] and [end_intake] run inside a learner turn. Deliberately absent.
  // [probe-chat] WAS absent for the same reason and was ruled in on 2026-09-22. Every
  // line under it was read; ONE (lib/probe-chat.js, tool input parse) logged e.message
  // from a failed JSON.parse, which on Node 20+ embeds a ~20-char window of the source —
  // model output about the learner. That line now logs e.name instead. The rest are
  // ids + err.message.
  for (const line of ['[fluency-drill] card shown', '[end_intake] done']) {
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
  console.error('[fluency-drill] learner said something private');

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

// ============================================================
// 2026-09-22 — pilot-path widening + issues instead of logs
// Taylor ruled: server-side only, widen to the probe/pilot families, and make an
// allowlisted failure raise a Sentry ISSUE so an alert rule can actually fire.
// ============================================================

test('the pilot path forwards: probe, close-out, carve, auth, feedback', () => {
  // Counter-example: this fails if someone reverts the widening, which is exactly
  // how the fall pilot's own failures went unreported before 2026-09-22.
  const lines = [
    '[probe-v2/start] failed: boom',
    '[probe-v2/material-publish] failed: boom',
    '[probe-chat] handler failed phase=teach: boom',
    '[awaiting_close] scoreSession threw session=abc: boom',
    '[close-detector] session=abc failed: boom',
    '[decompose-gate] kick failed: boom',
    '[decompose-retry] run failed: boom',
    '[auth] getUser failed: boom',
    '[chat] bad_request session=abc len=4 roles=user,assistant',
    '[feedback] report NOT persisted: boom',
  ];
  for (const line of lines) {
    assert.equal(opsLog.decide([line]).forward, true, `"${line}" must forward`);
  }
});

test('an unseen probe-v2 sub-tag does NOT forward — the prefix was ruled out', () => {
  // Taylor ruled 2026-09-22: a prefix family auto-admits a FUTURE line nobody has read,
  // and the first one found (`rejected unusable extraction: <filename>`) was already a
  // leak. Coverage of a new probe-v2 route is now a deliberate one-line edit here.
  assert.equal(opsLog.decide(['[probe-v2/some-future-route] failed: boom']).forward, false);
});

test('an uploaded filename never forwards, even under an allowlisted probe tag', () => {
  // server.js:11706 logs `rejected unusable extraction: <req.file.originalname>`. The
  // console line STAYS — the ruling 25 lines above it wanted the filename for local
  // debugging while refusing to retain it in the DB. Forwarding it to a subprocessor is
  // stronger retention than that ruling refused, so it is blocked at the chokepoint.
  const v = opsLog.decide(['[probe-v2/configure] rejected unusable extraction: Taylor Christensen HW3.pdf']);
  assert.equal(v.forward, false);
  assert.equal(v.reason, 'deny-marker');
});

test('a learner document filename is blocked wherever it appears', () => {
  for (const line of [
    '[probe-v2/configure] extractText failed: cannot read Midterm Review.docx',
    '[db] source write failed: Jane Doe Essay.pdf rejected',
  ]) {
    assert.equal(opsLog.decide([line]).forward, false, `"${line}" must not forward`);
  }
});

test('our OWN .md prompt filenames still forward — the block is upload types only', () => {
  // Counter-example: fails if the filename rule is widened to every extension, which
  // would silently kill `[awaiting_close] agent4.md read failed` — a real alert.
  assert.equal(opsLog.decide(['[awaiting_close] agent4.md read failed: ENOENT']).forward, true);
});

test('every allowlisted PREFIX is reachable by extractTag', () => {
  // The inertness guard above covers ALLOWED_TAGS; this covers the prefix list, which
  // is empty today and must stay checkable if one is ever added back.
  for (const prefix of opsLog.ALLOWED_TAG_PREFIXES) {
    assert.equal(opsLog.extractTag(`[${prefix}route] x`), `${prefix}route`,
      `prefix "${prefix}" cannot be produced by extractTag and is silently inert`);
  }
});

test('the probe-v2 sub-tags that exist today are each allowlisted by name', () => {
  for (const t of ['start', 'configure', 'review', 'materials', 'material-publish', 'title']) {
    assert.equal(opsLog.decide([`[probe-v2/${t}] failed: boom`]).forward, true, `probe-v2/${t}`);
  }
});

test('the learner-turn families NOT ruled in stay denied', () => {
  for (const line of ['[fluency-drill] card shown', '[end_intake] done', '[prompt] rendered']) {
    assert.equal(opsLog.decide([line]).forward, false, `"${line}" must not forward`);
  }
});

test('the deny guard still outranks a newly-allowed tag', () => {
  // Counter-example: fails if the widening is implemented as a short-circuit that
  // skips DENY_MARKERS for the new families.
  const v = opsLog.decide(['[probe-chat] parse failed: raw={"answer":"learner text"}']);
  assert.equal(v.forward, false);
  assert.equal(v.reason, 'deny-marker');
});

test('an error line becomes a Sentry ISSUE, not just a log', () => {
  // This is the whole point: logger.* lines do not fire issue alert rules.
  const captured = [];
  const realError = console.error;
  console.error = () => {};

  const fakeSentry = {
    captureMessage: (m, ctx) => captured.push({ m, ctx }),
    logger: { error() {}, warn() {}, info() {} },
  };
  const fresh = requireFresh('../../lib/ops-log.js');
  fresh.install(fakeSentry);

  console.error('[probe-v2/start] failed: boom');
  console.error = realError;

  assert.equal(captured.length, 1, 'an allowlisted error must raise an issue');
  assert.equal(captured[0].ctx.level, 'error');
  assert.match(captured[0].m, /probe-v2\/start/);
});

test('issues are fingerprinted by tag + shape, so ids do not shatter grouping', () => {
  // Counter-example: fails if fingerprint is left to Sentry's default, which groups on
  // the raw string — one issue per session id, and a thousand issues nobody reads.
  const captured = [];
  const realError = console.error;
  console.error = () => {};

  const fakeSentry = {
    captureMessage: (m, ctx) => captured.push(ctx.fingerprint.join('|')),
    logger: { error() {}, warn() {}, info() {} },
  };
  const fresh = requireFresh('../../lib/ops-log.js');
  fresh.install(fakeSentry);

  console.error('[probe-chat] handler failed session=aaaa1111: boom');
  console.error('[probe-chat] handler failed session=bbbb2222: boom');
  console.error = realError;

  assert.equal(captured.length, 2);
  assert.equal(captured[0], captured[1], 'two ids of the same failure must share a fingerprint');
});

test('a throwing captureMessage cannot break the console line', () => {
  const printed = [];
  const realError = console.error;
  console.error = (...a) => printed.push(a.join(' '));

  const explodingSentry = {
    captureMessage() { throw new Error('sentry down'); },
    logger: { error() {}, warn() {}, info() {} },
  };
  const fresh = requireFresh('../../lib/ops-log.js');
  fresh.install(explodingSentry);

  assert.doesNotThrow(() => console.error('[db] write failed session=1: boom'));
  console.error = realError;
  assert.equal(printed.length, 1);
});
