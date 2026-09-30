// Unit tests for lib/ops-alerts.js — the ops alerter (branch `ops-alerts`, 2026-09-15).
//
// THE LOAD-BEARING BOUNDARY IS NOISE, in both directions:
//   - Alert on a backlog and the only person receiving these filters them to
//     trash, at which point the real alert during a live class is invisible too.
//   - Alert on nothing and a learner sits stranded through a whole class period.
// So the assertions below are mostly about WHAT IS NOT SENT, and each carries the
// counter-example (the exact edit that turns it red) in a comment.
//
// Everything here runs against injected fakes. No Supabase, no Resend, no server.
//
// Run: node --test tests/unit/ops-alerts.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  runOpsAlertCheck,
  startOpsAlerts,
  decide,
  collectAlertable,
  buildBody,
  EMPTY_STATE,
} = require('../../lib/ops-alerts.js');

const SILENT_LOG = { log() {}, error() {} };

// -----------------------------------------------------------------------------
// Snapshot fixtures — the exact shapes db.getOpsSnapshot() returns.
// -----------------------------------------------------------------------------

// Every section present, every section empty. This is what a healthy class looks
// like, and it must produce silence.
//
// Typed `any` on purpose: tests below overwrite whole sections with `{ error: true }`
// to exercise the unreadable-panel path, which is a shape checkJs would otherwise
// reject even though db.getOpsSnapshot really does return it.
/** @returns {any} */
function quietSnapshot() {
  return {
    generatedAt: '2026-09-15T18:00:00.000Z',
    stranded: { thresholdMinutes: 10, count: 0, rows: [] },
    carves: { count: 0, failed: 0, hung: 0, rows: [] },
    failures: { windowHours: 24, count: 0, byPhase: {}, rows: [] },
    degraded: { scanned: 200, count: 0, rows: [] },
    spend: { count: 0, rows: [] },
  };
}

function strandedRow(sessionId, minutesStuck = 14, noLeaseStamp = false) {
  return {
    sessionId,
    startedAt: noLeaseStamp ? null : '2026-09-15T17:46:00.000Z',
    noLeaseStamp,
    materialId: 'mat_1',
    minutesStuck,
  };
}

function carveRow(overrides = {}) {
  return {
    kind: 'probe material',
    id: 'mat_7',
    title: 'Chelsea calculus midterm notes.pdf',
    status: 'failed',
    hung: false,
    reason: null,
    attempts: 1,
    at: '2026-09-15T17:30:00.000Z',
    minutesOld: 30,
    ...overrides,
  };
}

function failureRow(overrides = {}) {
  return {
    at: '2026-09-15T17:55:00.000Z',
    sessionId: 'sess_9',
    endpoint: '/api/chat',
    agent: 'A3',
    phase: 'stream',
    error: 'APIError',
    statusCode: 529,
    attempt: 1,
    ...overrides,
  };
}

// -----------------------------------------------------------------------------
// collectAlertable — which of the five signals reach the email at all
// -----------------------------------------------------------------------------

test('a quiet snapshot yields nothing alertable', () => {
  const { items, unreadable } = collectAlertable(quietSnapshot());
  assert.deepEqual(items, []);
  assert.deepEqual(unreadable, []);
});

// THE SPLIT, pinned. Degraded scores and spend are loud here and must still
// produce zero items: neither is urgent within the hour, and both are on the page.
// COUNTER-EXAMPLE: add a `degraded`/`spend` branch to collectAlertable (adding
// them to ALERTING_SIGNALS alone is inert — the per-signal branch is the real
// gate, which is exactly why this asserts on items and not on the list). Ran it.
test('degraded scores and spend never alert, however loud they are', () => {
  const snap = quietSnapshot();
  snap.degraded = {
    scanned: 200,
    count: 3,
    rows: [
      { sessionId: 's1', at: 'x', rubricVersion: 'v2', clamped: ['depth'], dropped: [] },
      { sessionId: 's2', at: 'x', rubricVersion: 'v2', clamped: [], dropped: ['transfer'] },
      { sessionId: 's3', at: 'x', rubricVersion: 'v2', clamped: ['depth'], dropped: [] },
    ],
  };
  snap.spend = {
    count: 1,
    rows: [{ userId: 'u1', periodStart: 'x', spendUsd: 99.5, capUsd: 20 }],
  };
  const { items } = collectAlertable(snap);
  assert.deepEqual(items, []);
});

test('a stranded scoring alerts, and says so in its own threshold', () => {
  const snap = quietSnapshot();
  snap.stranded = { thresholdMinutes: 10, count: 1, rows: [strandedRow('sess_1', 14)] };
  const { items } = collectAlertable(snap);
  assert.equal(items.length, 1);
  assert.equal(items[0].signal, 'stranded');
  assert.match(items[0].line, /sess_1/);
  assert.match(items[0].line, /14m/);
  // The snapshot's number, not a number this module invented.
  assert.match(items[0].line, /threshold 10m/);
});

test('a missing lease stamp is called out — it is the worse case', () => {
  const snap = quietSnapshot();
  snap.stranded = { thresholdMinutes: 10, count: 1, rows: [strandedRow('sess_2', 40, true)] };
  const { items } = collectAlertable(snap);
  assert.match(items[0].line, /NO lease stamp/);
});

// An in-flight carve is not trouble. This is the single most likely source of
// false alerts, because a `decomposing`/`running` row looks identical to a hung
// one apart from the flag.
// COUNTER-EXAMPLE: drop the `alertable` guard (alert on every carve row) -> red.
test('a carve still in flight does not alert; the same carve hung does', () => {
  const inFlight = quietSnapshot();
  inFlight.carves = {
    count: 1,
    failed: 0,
    hung: 0,
    rows: [carveRow({ status: 'decomposing', hung: false })],
  };
  assert.deepEqual(collectAlertable(inFlight).items, []);

  const hung = quietSnapshot();
  hung.carves = {
    count: 1,
    failed: 0,
    hung: 1,
    rows: [carveRow({ status: 'decomposing', hung: true })],
  };
  const { items } = collectAlertable(hung);
  assert.equal(items.length, 1);
  assert.match(items[0].line, /carve hung/);
});

// PRIVACY. `title` is a user-supplied filename and can carry a person's own
// words; this email leaves the building for Resend.
// COUNTER-EXAMPLE: interpolate ${row.title} into the carve line -> red.
test('a carve alert never carries the uploaded filename', () => {
  const snap = quietSnapshot();
  snap.carves = { count: 1, failed: 1, hung: 0, rows: [carveRow()] };
  const { items } = collectAlertable(snap);
  assert.equal(items.length, 1);
  assert.doesNotMatch(items[0].line, /Chelsea/);
  assert.doesNotMatch(items[0].line, /midterm/);
  assert.doesNotMatch(buildBody(items), /Chelsea/);
});

// FOUND BY THE INTENT-CHECK PASS. `projects.decompose_reason` is an unconstrained
// text column and it is the one alertable field a future writer could fill with a
// provider error string rather than a slug. Slugs pass through; anything else is
// dropped, because a half-sentence is a worse thing to hand Resend than a link.
// COUNTER-EXAMPLE: interpolate row.reason directly instead of safeReason(row.reason)
// -> the second half of this goes red. Ran it.
test('a carve reason reaches the email only in slug shape', () => {
  const ok = quietSnapshot();
  ok.carves = {
    count: 1, failed: 1, hung: 0,
    rows: [carveRow({ reason: 'decomposition_invalid' })],
  };
  assert.match(collectAlertable(ok).items[0].line, /reason decomposition_invalid/);

  const prose = quietSnapshot();
  prose.carves = {
    count: 1, failed: 1, hung: 0,
    rows: [carveRow({ reason: "threw: Chelsea's upload could not be parsed" })],
  };
  const line = collectAlertable(prose).items[0].line;
  assert.doesNotMatch(line, /reason/);
  assert.doesNotMatch(line, /Chelsea/);
  // The rest of the diagnosis still survives.
  assert.match(line, /mat_7/);
});

// A broken panel is the page's job. Alerting on it would fire on every Supabase
// hiccup, which is noise with no learner behind it.
test('a section whose read failed is reported as unreadable, not alerted on', () => {
  const snap = quietSnapshot();
  snap.carves = { error: true };
  const { items, unreadable } = collectAlertable(snap);
  assert.deepEqual(items, []);
  assert.deepEqual(unreadable, ['carves']);
});

// -----------------------------------------------------------------------------
// decide — the watermark policy
// -----------------------------------------------------------------------------

function troubledSnapshot() {
  const snap = quietSnapshot();
  snap.stranded = { thresholdMinutes: 10, count: 1, rows: [strandedRow('sess_1', 14)] };
  snap.carves = { count: 1, failed: 1, hung: 0, rows: [carveRow({ id: 'mat_7' })] };
  snap.failures = { windowHours: 24, count: 1, byPhase: { stream: 1 }, rows: [failureRow()] };
  return snap;
}

// TRAP 1 FROM THE BRIEF. On the very first run every pre-existing failure looks
// new. A missing watermark row means "never initialised", and the right move is to
// record the world and say nothing.
// COUNTER-EXAMPLE: delete the `if (!stored)` seed branch -> this goes red with
// action 'send' and three items, i.e. the backlog email. Ran it; see the commit.
test('first run ever seeds the backlog and sends nothing', () => {
  const d = decide({ snapshot: troubledSnapshot(), state: null });
  assert.equal(d.action, 'seed');
  assert.equal(d.seededCount, 3);
  assert.equal(d.nextState.seen.length, 3);
  assert.equal(d.nextState.lastSentAt, null);
  assert.equal(d.items, undefined);
});

// An initialised-but-empty watermark is NOT the first run, and must alert.
// COUNTER-EXAMPLE: make normalizeState return null for { seen: [] } -> red.
test('an initialised empty watermark is different from no watermark at all', () => {
  const d = decide({ snapshot: troubledSnapshot(), state: EMPTY_STATE });
  assert.equal(d.action, 'send');
  assert.equal(d.items.length, 3);
});

test('the same trouble on the next run is quiet', () => {
  const first = decide({ snapshot: troubledSnapshot(), state: EMPTY_STATE });
  const second = decide({
    snapshot: troubledSnapshot(),
    state: first.nextState,
    now: Date.parse(first.nextState.lastSentAt) + 60 * 60 * 1000,
  });
  assert.equal(second.action, 'quiet');
  assert.equal(second.nextState, null); // nothing changed, so nothing to write
});

// Identity must ignore the clock, or a stranded session re-alerts every single
// run as its minute count climbs — one learner, sixty emails.
// COUNTER-EXAMPLE: put minutesStuck into strandedKey() -> red.
test('a stranded session ticking from 14m to 40m does not re-alert', () => {
  const at14 = quietSnapshot();
  at14.stranded = { thresholdMinutes: 10, count: 1, rows: [strandedRow('sess_1', 14)] };
  const first = decide({ snapshot: at14, state: EMPTY_STATE });
  assert.equal(first.action, 'send');

  const at40 = quietSnapshot();
  at40.stranded = { thresholdMinutes: 10, count: 1, rows: [strandedRow('sess_1', 40)] };
  const second = decide({
    snapshot: at40,
    state: first.nextState,
    now: Date.parse(first.nextState.lastSentAt) + 26 * 60 * 1000,
  });
  assert.equal(second.action, 'quiet');
});

// ...but a state CHANGE on the same id is new news.
// COUNTER-EXAMPLE: drop status/hung from carveKey() -> red.
test('a carve going from hung to failed alerts again', () => {
  const hung = quietSnapshot();
  hung.carves = {
    count: 1, failed: 0, hung: 1,
    rows: [carveRow({ id: 'mat_7', status: 'decomposing', hung: true })],
  };
  const first = decide({ snapshot: hung, state: EMPTY_STATE });
  assert.equal(first.action, 'send');

  const failed = quietSnapshot();
  failed.carves = {
    count: 1, failed: 1, hung: 0,
    rows: [carveRow({ id: 'mat_7', status: 'failed', hung: false })],
  };
  const second = decide({
    snapshot: failed,
    state: first.nextState,
    now: Date.parse(first.nextState.lastSentAt) + 10 * 60 * 1000,
  });
  assert.equal(second.action, 'send');
  assert.equal(second.items.length, 1);
});

// A failed carve that retries and fails again is still the one broken carve
// already reported. `attempts` is deliberately not part of identity.
test('a failed carve retrying does not re-alert on the attempt count alone', () => {
  const first = decide({
    snapshot: (() => {
      const s = quietSnapshot();
      s.carves = { count: 1, failed: 1, hung: 0, rows: [carveRow({ attempts: 1 })] };
      return s;
    })(),
    state: EMPTY_STATE,
  });
  const second = decide({
    snapshot: (() => {
      const s = quietSnapshot();
      s.carves = { count: 1, failed: 1, hung: 0, rows: [carveRow({ attempts: 4 })] };
      return s;
    })(),
    state: first.nextState,
    now: Date.parse(first.nextState.lastSentAt) + 10 * 60 * 1000,
  });
  assert.equal(second.action, 'quiet');
});

// Pruning is what keeps the set bounded AND what lets a recurrence be heard.
// COUNTER-EXAMPLE: set nextState.seen to the UNION of stored and current keys
// instead of the intersection -> the re-strand below goes quiet, red.
test('a resolved problem is forgotten, so the same problem recurring alerts again', () => {
  const troubled = quietSnapshot();
  troubled.stranded = { thresholdMinutes: 10, count: 1, rows: [strandedRow('sess_1', 14)] };
  const first = decide({ snapshot: troubled, state: EMPTY_STATE });
  assert.equal(first.action, 'send');
  const t0 = Date.parse(first.nextState.lastSentAt);

  // Resolved: the row is gone from the snapshot, so the key is pruned.
  const recovered = decide({
    snapshot: quietSnapshot(),
    state: first.nextState,
    now: t0 + 10 * 60 * 1000,
  });
  assert.equal(recovered.action, 'quiet');
  assert.deepEqual(recovered.nextState.seen, []);

  // Same session strands again later. That is new trouble, and must be heard.
  const again = decide({
    snapshot: troubled,
    state: recovered.nextState,
    now: t0 + 40 * 60 * 1000,
  });
  assert.equal(again.action, 'send');
});

test('a second email inside the send interval is held back, and writes nothing', () => {
  const first = decide({ snapshot: troubledSnapshot(), state: EMPTY_STATE });
  const t0 = Date.parse(first.nextState.lastSentAt);

  const more = quietSnapshot();
  more.stranded = {
    thresholdMinutes: 10,
    count: 2,
    rows: [strandedRow('sess_1', 16), strandedRow('sess_2', 12)],
  };
  more.carves = troubledSnapshot().carves;
  more.failures = troubledSnapshot().failures;

  const throttled = decide({
    snapshot: more,
    state: first.nextState,
    now: t0 + 60 * 1000,
    minIntervalMs: 5 * 60 * 1000,
  });
  assert.equal(throttled.action, 'throttled');
  assert.equal(throttled.pendingCount, 1);
  // Nothing persisted, so the held-back key is still new next time.
  assert.equal(throttled.nextState, undefined);

  const later = decide({
    snapshot: more,
    state: first.nextState,
    now: t0 + 6 * 60 * 1000,
    minIntervalMs: 5 * 60 * 1000,
  });
  assert.equal(later.action, 'send');
  assert.equal(later.items.length, 1);
  assert.match(later.items[0].line, /sess_2/);
});

// FOUND BY THE INTENT-CHECK PASS on this diff. An unreadable section contributes
// no rows, which is indistinguishable from its trouble having RESOLVED — so
// pruning it would drop its keys and re-alert that whole panel the moment the read
// recovers. One Supabase blip would re-send that panel's entire backlog.
// COUNTER-EXAMPLE: prune by `currentKeys` alone, with no carryOver -> the recovery
// run below becomes 'send'. Ran it; that is how the bug was found.
test('a panel that could not be read does not forget what it already reported', () => {
  const troubled = quietSnapshot();
  troubled.carves = { count: 1, failed: 1, hung: 0, rows: [carveRow({ id: 'mat_7' })] };

  const first = decide({ snapshot: troubled, state: EMPTY_STATE, now: 0 });
  assert.equal(first.action, 'send');
  assert.equal(first.nextState.seen.length, 1);

  // Supabase blips on that one panel.
  const blip = quietSnapshot();
  blip.carves = { error: true };
  const during = decide({ snapshot: blip, state: first.nextState, now: 36e5 });
  assert.equal(during.action, 'quiet');
  assert.deepEqual(during.nextState, null, 'an unreadable panel must not rewrite the set');

  // It recovers, with the same carve still broken. That is not new news.
  const after = decide({ snapshot: troubled, state: first.nextState, now: 72e5 });
  assert.equal(after.action, 'quiet');
});

// A resolved problem in a READABLE panel still gets forgotten — the carry-over
// above must not turn pruning off in general.
test('carrying an unreadable panel forward does not stop normal pruning', () => {
  const troubled = quietSnapshot();
  troubled.stranded = { thresholdMinutes: 10, count: 1, rows: [strandedRow('sess_1', 14)] };
  troubled.carves = { count: 1, failed: 1, hung: 0, rows: [carveRow({ id: 'mat_7' })] };
  const first = decide({ snapshot: troubled, state: EMPTY_STATE, now: 0 });
  assert.equal(first.nextState.seen.length, 2);

  // Carves unreadable, and the stranded session has resolved.
  const mixed = quietSnapshot();
  mixed.carves = { error: true };
  const next = decide({ snapshot: mixed, state: first.nextState, now: 36e5 });
  assert.equal(next.action, 'quiet');
  // The carve key survives; the resolved stranded key is gone.
  assert.deepEqual(next.nextState.seen, ['carve:probe-material:mat_7:failed']);
});

// FOUND BY THE INTENT-CHECK PASS. The body used to be truncated at a line count
// while the watermark marked EVERY current problem reported — so anything past the
// cap was silently swallowed and never named by anything again. The cap is on
// items now, and the overflow stays un-seen.
// COUNTER-EXAMPLE: put all of `fresh` in `items` and slice the rendered lines
// instead -> the second email below never happens. Ran it; that is the bug.
test('an item cap holds the overflow back rather than marking it reported', () => {
  const many = quietSnapshot();
  many.failures = {
    windowHours: 24,
    count: 40,
    byPhase: { stream: 40 },
    rows: Array.from({ length: 40 }, (_, n) =>
      failureRow({ sessionId: `sess_${n}`, at: `2026-09-15T17:${String(n).padStart(2, '0')}:00.000Z` })),
  };

  const first = decide({ snapshot: many, state: EMPTY_STATE, now: 0 });
  assert.equal(first.action, 'send');
  assert.equal(first.items.length, 25);
  assert.equal(first.heldBackCount, 15);
  assert.match(first.body, /15 more new item\(s\), in the next alert/);
  // The 15 that nobody was told about are NOT marked reported.
  assert.equal(first.nextState.seen.length, 25);

  // The next run past the throttle names exactly those 15, and no one else.
  const second = decide({ snapshot: many, state: first.nextState, now: 6 * 60 * 1000 });
  assert.equal(second.action, 'send');
  assert.equal(second.items.length, 15);
  assert.equal(second.heldBackCount, 0);
  assert.equal(second.nextState.seen.length, 40);

  const third = decide({ snapshot: many, state: second.nextState, now: 12 * 60 * 1000 });
  assert.equal(third.action, 'quiet');
});

test('no snapshot at all is a no-op, not an alert', () => {
  assert.equal(decide({ snapshot: null, state: EMPTY_STATE }).action, 'unavailable');
});

// The boundary itself: exactly minIntervalMs sends, one millisecond earlier does not.
// COUNTER-EXAMPLE: change `<` to `<=` in the throttle comparison -> the first
// assertion goes red. Ran it.
test('the send interval is inclusive at its own boundary', () => {
  const state = { seen: [], lastSentAt: '2026-09-15T18:00:00.000Z' };
  const t0 = Date.parse(state.lastSentAt);
  const snap = troubledSnapshot();
  assert.equal(decide({ snapshot: snap, state, now: t0 + 300000, minIntervalMs: 300000 }).action, 'send');
  assert.equal(decide({ snapshot: snap, state, now: t0 + 299999, minIntervalMs: 300000 }).action, 'throttled');
});

// -----------------------------------------------------------------------------
// runOpsAlertCheck — with an injected fake sender. Asserts WHAT would be sent.
// -----------------------------------------------------------------------------

/** @param {any} cfg */
function harness(cfg) {
  const { snapshot, state, sendImpl, readImpl, writeImpl } = cfg;
  const sent = [];
  const written = [];
  const deps = {
    getOpsSnapshot: async () => (typeof snapshot === 'function' ? snapshot() : snapshot),
    readAlertWatermark: readImpl || (async () => state),
    writeAlertWatermark: writeImpl || (async (s) => { written.push(s); }),
    sendAlertEmail: sendImpl || (async (msg) => { sent.push(msg); }),
    log: SILENT_LOG,
  };
  return { deps, sent, written };
}

test('a quiet snapshot sends nothing', async () => {
  const { deps, sent } = harness({ snapshot: quietSnapshot(), state: EMPTY_STATE });
  const result = await runOpsAlertCheck(deps, { now: Date.now() });
  assert.equal(result.sent, false);
  assert.equal(result.action, 'quiet');
  assert.equal(sent.length, 0);
});

test('real trouble sends one email naming every new problem', async () => {
  const { deps, sent, written } = harness({ snapshot: troubledSnapshot(), state: EMPTY_STATE });
  const result = await runOpsAlertCheck(deps, { now: Date.parse('2026-09-15T18:00:00.000Z') });

  assert.equal(result.sent, true);
  assert.equal(result.itemCount, 3);
  assert.equal(sent.length, 1);

  const { subject, text } = sent[0];
  assert.equal(
    subject,
    'Summit alert: 1 learner stuck waiting for a score, 1 upload not processing, 1 AI call failed',
  );
  assert.match(text, /1 LEARNER STUCK WAITING FOR A SCORE/);
  assert.match(text, /sess_1/);
  assert.match(text, /1 UPLOAD NOT PROCESSING/);
  assert.match(text, /mat_7/);
  assert.match(text, /1 AI CALL FAILED/);
  assert.match(text, /Anthropic is overloaded/); // the 529 in plain words
  assert.match(text, /APIError/);
  assert.match(text, /HTTP 529/);
  assert.match(text, /ops\.html/);
  // Metadata only — no learner content anywhere in the body.
  assert.doesNotMatch(text, /Chelsea/);

  assert.equal(written.length, 1);
  assert.equal(written[0].seen.length, 3);
  assert.equal(written[0].lastSentAt, '2026-09-15T18:00:00.000Z');
});

test('the first check on a fresh database sends nothing and records the world', async () => {
  const { deps, sent, written } = harness({ snapshot: troubledSnapshot(), state: null });
  const result = await runOpsAlertCheck(deps);
  assert.equal(result.sent, false);
  assert.equal(result.action, 'seed');
  assert.equal(sent.length, 0);
  assert.equal(written.length, 1);
  assert.equal(written[0].seen.length, 3);
});

// An unreadable watermark must NOT read as "nothing reported yet" — that is the
// backlog storm arriving through a different door.
// COUNTER-EXAMPLE: let the read error fall through to decide() with state
// undefined -> action becomes 'seed' and the watermark is overwritten, red.
test('an unreadable watermark skips the check entirely', async () => {
  const { deps, sent, written } = harness({
    snapshot: troubledSnapshot(),
    readImpl: async () => { throw new Error('supabase down'); },
  });
  const result = await runOpsAlertCheck(deps);
  assert.equal(result.action, 'watermark-unreadable');
  assert.equal(result.sent, false);
  assert.equal(sent.length, 0);
  assert.equal(written.length, 0);
});

// Fail silent, and do not swallow the alert: a failed send must leave the
// watermark alone so the next run tries again.
// COUNTER-EXAMPLE: persist before sending -> written.length becomes 1, red.
test('a broken sender never throws out, and does not advance the watermark', async () => {
  const { deps, written } = harness({
    snapshot: troubledSnapshot(),
    state: EMPTY_STATE,
    sendImpl: async () => { throw new Error('resend 401'); },
  });
  const result = await runOpsAlertCheck(deps);
  assert.equal(result.action, 'error');
  assert.equal(result.sent, false);
  assert.equal(written.length, 0);
});

test('a broken snapshot read never throws out', async () => {
  const { deps, sent } = harness({
    snapshot: () => { throw new Error('ops read exploded'); },
    state: EMPTY_STATE,
  });
  const result = await runOpsAlertCheck(deps);
  assert.equal(result.action, 'error');
  assert.equal(sent.length, 0);
});

test('a failed watermark WRITE does not undo the alert that already went out', async () => {
  const { deps, sent } = harness({
    snapshot: troubledSnapshot(),
    state: EMPTY_STATE,
    writeImpl: async () => { throw new Error('write failed'); },
  });
  const result = await runOpsAlertCheck(deps);
  assert.equal(result.sent, true);
  assert.equal(sent.length, 1);
});

// THE POINT OF THE WHOLE WATERMARK. Not "the same incident is quiet twice in one
// run" — that passes happily against a module-level Set. The second harness below
// inherits NOTHING except the stored state row, which is what a Render restart
// leaves behind.
//
// COUNTER-EXAMPLE, RAN IT: give the restarted harness an empty process-memory
// watermark instead of the stored row. It goes red on `action` — 'seed' where
// 'quiet' is expected.
//
// That verdict is worth reading carefully, because it is NOT the failure the task
// brief predicted. A lost watermark does not produce a re-send storm: the
// first-run seed branch catches it and stays silent. It produces the opposite and
// quieter bug — every restart silently marks the CURRENTLY outstanding trouble as
// already-reported, so a deploy in the middle of a live class swallows exactly the
// alerts that mattered and nobody ever learns they existed. The assertion that
// distinguishes the two is `action === 'quiet'`, not the email count.
test('the watermark survives a process restart and does not re-send the world', async () => {
  // Healthy at boot, so the seed records nothing and the trouble that follows is
  // genuinely new. Seeding on an already-troubled snapshot would never alert at all.
  let snapshot = quietSnapshot();

  // "Process" 1: seed, then alert, then go quiet.
  let stored; // stands in for the database row, the ONLY thing that survives
  const first = {
    getOpsSnapshot: async () => snapshot,
    readAlertWatermark: async () => (stored === undefined ? null : stored),
    writeAlertWatermark: async (s) => { stored = s; },
    sendAlertEmail: async () => { firstSent.push(1); },
    log: SILENT_LOG,
  };
  const firstSent = [];
  await runOpsAlertCheck(first, { now: Date.parse('2026-09-15T18:00:00.000Z') }); // seed
  snapshot = troubledSnapshot(); // three learners hit trouble
  await runOpsAlertCheck(first, { now: Date.parse('2026-09-15T18:01:00.000Z') }); // alert
  await runOpsAlertCheck(first, { now: Date.parse('2026-09-15T18:10:00.000Z') }); // quiet
  assert.equal(firstSent.length, 1);

  // Render restarts. Brand-new closures, brand-new counters — only `stored` carries over.
  const secondSent = [];
  const second = {
    getOpsSnapshot: async () => snapshot,
    readAlertWatermark: async () => (stored === undefined ? null : stored),
    writeAlertWatermark: async (s) => { stored = s; },
    sendAlertEmail: async () => { secondSent.push(1); },
    log: SILENT_LOG,
  };
  const result = await runOpsAlertCheck(second, { now: Date.parse('2026-09-15T18:20:00.000Z') });
  assert.equal(result.action, 'quiet');
  assert.equal(secondSent.length, 0);
});

// The snapshot's no-learner-content rule was written for a page behind an ops
// password. This email goes to Resend. Assert both halves: the diagnostics ARE
// there, and the learner's own words are NOT.
// COUNTER-EXAMPLE: interpolate ${row.title} into the carve line -> red. Ran it.
test('the email carries the diagnosis but never the learner filename', async () => {
  const snap = quietSnapshot();
  snap.carves = {
    count: 1,
    failed: 1,
    hung: 0,
    rows: [carveRow({ id: 'mat_31', title: 'Brother Wilkins CS 240 midterm review.pdf' })],
  };
  snap.failures = { windowHours: 24, count: 1, byPhase: { stream: 1 }, rows: [failureRow()] };

  const { deps, sent } = harness({ snapshot: snap, state: EMPTY_STATE });
  await runOpsAlertCheck(deps);
  assert.equal(sent.length, 1);

  const wire = `${sent[0].subject}\n${sent[0].text}`;
  assert.match(wire, /mat_31/); // the id is how an operator finds it
  assert.match(wire, /APIError/); // the error class names the cause
  assert.doesNotMatch(wire, /Wilkins/);
  assert.doesNotMatch(wire, /midterm/);
  assert.doesNotMatch(wire, /\.pdf/);
});

test('Supabase switched off is a no-op', async () => {
  const { deps, sent } = harness({ snapshot: null, state: EMPTY_STATE });
  const result = await runOpsAlertCheck(deps);
  assert.equal(result.action, 'unavailable');
  assert.equal(sent.length, 0);
});

test('missing deps are a no-op rather than a crash', async () => {
  const result = await runOpsAlertCheck({ log: SILENT_LOG });
  assert.equal(result.action, 'misconfigured');
  assert.equal(result.sent, false);
});

// FOUND BY THE INTENT-CHECK PASS. A missing READER used to throw a TypeError that
// the inner catch turned into 'watermark-unreadable' — so a wiring mistake read as
// a transient Supabase failure and the alerter sent nothing for the whole pilot
// while logging something that looked temporary.
// COUNTER-EXAMPLE: drop readAlertWatermark from the guard -> action becomes
// 'watermark-unreadable'. Ran it; that is how it was found.
test('a wiring mistake is loud, not a permanent silent skip', async () => {
  const result = await runOpsAlertCheck({
    getOpsSnapshot: async () => quietSnapshot(),
    sendAlertEmail: async () => {},
    log: SILENT_LOG,
  });
  assert.equal(result.action, 'misconfigured');
});

test('startOpsAlerts actually runs the check, and the stopper stops it', async () => {
  let checks = 0;
  const deps = {
    getOpsSnapshot: async () => { checks += 1; return quietSnapshot(); },
    readAlertWatermark: async () => EMPTY_STATE,
    writeAlertWatermark: async () => {},
    sendAlertEmail: async () => { throw new Error('should never be called'); },
    log: SILENT_LOG,
  };
  const stop = startOpsAlerts(deps, { intervalMs: 5 });
  assert.equal(typeof stop, 'function');
  await new Promise((r) => setTimeout(r, 60));
  stop();
  assert.ok(checks > 0, 'the interval never fired');
  const afterStop = checks;
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(checks, afterStop);
});

// A rejecting logger is the one way a rejection can still escape: `deps.log` is
// resolved OUTSIDE runOpsAlertCheck's try, and its own outer catch calls
// log.error. An unhandled rejection terminates Node, i.e. takes down the caller.
// COUNTER-EXAMPLE: drop the `.catch(() => {})` from the setInterval callback ->
// the child below exits non-zero on unhandledRejection. Ran it.
test('a logger that throws cannot bring the process down', async () => {
  const { execFileSync } = require('node:child_process');
  const script = `
    const { startOpsAlerts } = require('./lib/ops-alerts.js');
    const exploding = { log() { throw new Error('logger is broken'); },
                        error() { throw new Error('logger is broken'); } };
    startOpsAlerts({
      getOpsSnapshot: async () => { throw new Error('boom'); },
      readAlertWatermark: async () => null,
      writeAlertWatermark: async () => {},
      sendAlertEmail: async () => {},
      log: exploding,
    }, { intervalMs: 5 });
    setTimeout(() => { console.log('SURVIVED'); process.exit(0); }, 80);
  `;
  const out = execFileSync(process.execPath, ['-e', script], {
    cwd: require('node:path').join(__dirname, '..', '..'),
    encoding: 'utf8',
  });
  assert.match(out, /SURVIVED/);
});

// A timer that keeps a ref holds the process open, and the deploy gate spawns
// server.js expecting it to exit. Asserted in a CHILD process, because an
// in-process check cannot observe the event loop draining.
// COUNTER-EXAMPLE: remove the `unref()` call -> the child times out. Ran it.
test('the interval never holds the process open', () => {
  const { execFileSync } = require('node:child_process');
  const script = `
    const { startOpsAlerts } = require('./lib/ops-alerts.js');
    startOpsAlerts({
      getOpsSnapshot: async () => null,
      readAlertWatermark: async () => null,
      writeAlertWatermark: async () => {},
      sendAlertEmail: async () => {},
      log: { log() {}, error() {} },
    }, { intervalMs: 50 });
    process.on('exit', () => process.stdout.write('EXITED'));
  `;
  const out = execFileSync(process.execPath, ['-e', script], {
    cwd: require('node:path').join(__dirname, '..', '..'),
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.match(out, /EXITED/);
});

// -----------------------------------------------------------------------------
// Plain language (2026-09-30) — the first live email read "decomposer in request
// — Error (HTTP 400)" six times when the news was "credits ran out".
// Messages below are the real ones from generation_failures on 2026-09-29.
// -----------------------------------------------------------------------------

const { classifyFailureCause, FAILURE_CAUSES } = require('../../lib/ops-alerts.js');

// COUNTER-EXAMPLE: check `status === 400` before the credit-balance message ->
// credits_exhausted reads as request_rejected -> red.
test('last night\'s real errors each get the right plain cause', () => {
  const cases = [
    [{ statusCode: 400, errorName: 'Error', message: '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}' }, 'credits_exhausted'],
    [{ statusCode: 401, errorName: 'Error', message: '401 {"type":"error","error":{"type":"authentication_error","message":"API key is invalid."}}' }, 'bad_api_key'],
    [{ statusCode: null, errorName: 'Error', message: 'Expected double-quoted property name in JSON at position 22980 (line 1 column 22981)' }, 'bad_model_output'],
    [{ statusCode: null, errorName: 'TypeError', message: 'x.toReadableStream is not a function' }, 'code_bug'],
    [{ statusCode: 529, errorName: 'APIError', message: 'Overloaded' }, 'anthropic_overloaded'],
    [{ statusCode: 400, errorName: 'Error', message: 'messages: text content blocks must be non-empty' }, 'request_rejected'],
    [{}, 'unknown'],
  ];
  for (const [input, expected] of cases) assert.equal(classifyFailureCause(input), expected, JSON.stringify(input));
});

// PRIVACY: only a fixed sentence may leave for Resend, never provider text.
// COUNTER-EXAMPLE: return `msg.slice(0, 60)` for unknown errors -> red.
test('the classifier only ever returns a slug from the fixed list', () => {
  const weird = ['Chelsea wrote: my midterm', '', null, 42, 'x'.repeat(5000)];
  for (const message of weird) {
    const slug = classifyFailureCause({ message, statusCode: 418, errorName: 'Weird' });
    assert.ok(Object.prototype.hasOwnProperty.call(FAILURE_CAUSES, slug), `got ${slug}`);
  }
});

// COUNTER-EXAMPLE: drop the grouping in buildBody -> six bullet lines -> red.
test('an outage leads the subject and repeated failures collapse to one line with a count', async () => {
  const snap = quietSnapshot();
  snap.failures.rows = [1, 2, 3, 4, 5, 6].map((n) =>
    failureRow({
      at: `2026-09-15T17:5${n}:00.000Z`,
      sessionId: null,
      agent: 'decomposer',
      phase: 'request',
      error: 'Error',
      statusCode: 400,
      cause: 'credits_exhausted',
    }),
  );
  const { deps, sent } = harness({ snapshot: snap, state: EMPTY_STATE });
  await runOpsAlertCheck(deps, { now: Date.parse('2026-09-15T18:00:00.000Z') });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, 'Summit alert: Anthropic credits ran out — 6 AI calls failed');
  const bullets = sent[0].text.split('\n').filter((l) => l.startsWith('•'));
  assert.equal(bullets.length, 1);
  assert.match(bullets[0], /^• 6× Anthropic account is OUT OF CREDITS/);
  assert.match(bullets[0], /processing an uploaded material/);
  assert.match(sent[0].text, /on session none/);
});
