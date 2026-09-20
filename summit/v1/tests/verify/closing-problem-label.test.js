// @covers L16
//
// BUG (Taylor, 2026-09-19): the session rail says "Closing problem" for the ENTIRE
// scan, not just when the closing problem is actually the step the learner is on.
// A learner three questions into a nine-concept scan already sees the last step
// named and sitting there, which reads as "you are nearly done" from the first turn.
//
// THE CAUSE, in plain words: the server knows whether the closing problem is live —
// the spine handler works it out on every read (lib/probe-spine.js
// handleProbeV2Spine, `onTransfer = !!(t && t.problem && !t.learner_answer)`) — and
// then THROWS IT AWAY. shapeSessionSpine accepts `onTransfer` in its parameter list
// (lib/probe-spine.js:336) and never puts it in the object it returns, so the rail's
// payload has no field saying whether that step is reached. public/probe.html:1989
// renders the "Closing problem" row unconditionally as a result, falling back to a
// local `transferPending` flag that is only ever set when the problem streams in
// during THIS page load — so a resumed session never sets it at all.
//
// The contract these tests pin:
//   1. shapeSessionSpine REPORTS onTransfer, so the client is told rather than
//      guessing. False while the scan is running, true once the problem is posed.
//   2. an ANSWERED closing problem is not "on the transfer step" either — the
//      learner is past it, and the rail must not park there.
//   3. the endpoint carries the flag through to the browser. The bug survives a
//      correct shaper if the handler drops the field on its way out.
//
// RED-BEFORE-GREEN: `onTransfer` is absent from every return in shapeSessionSpine
// today, so each assertion below fails as `undefined !== false/true` — an assertion
// failure, not a crash or a bad import.
//
// NOT COVERED HERE: the RENDERING. Whether probe.html actually hides the row when
// the flag is false is a DOM question this file cannot reach. This pins the flag the
// renderer needs in order to be able to hide it at all.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shapeSessionSpine, handleProbeV2Spine } = require('../../lib/probe-spine.js');

// A three-concept material, shaped like probe_payload's principle_hierarchy.
function payload() {
  return {
    principle_hierarchy: [
      { id: 'p1', label: 'Base case — every recursion needs one', depends_on: [] },
      { id: 'p2', label: 'Recursive step — the problem must shrink', depends_on: ['p1'] },
      { id: 'p3', label: 'Memoisation — when caching is valid', depends_on: ['p2'] },
    ],
  };
}

// Mid-scan: two concepts seen, sitting on the second. Nothing about this state says
// the closing problem is anywhere near.
const MID_SCAN = { principle_id: 'p2', seen: ['p1', 'p2'], probes: 1 };

// ── 1. The shaper reports the step it was told about ─────────────────────────

test('mid-scan, the spine says the closing problem is NOT the current step', () => {
  // THE REPORTED BUG. COUNTER-EXAMPLE: this is the live behaviour — shapeSessionSpine
  // takes `onTransfer` and returns an object that has never carried it, so the rail
  // has nothing to gate on and names the last step from turn one.
  const spine = shapeSessionSpine({ payload: payload(), probeState: MID_SCAN, onTransfer: false });
  assert.equal(spine.onTransfer, false,
    'the rail payload must SAY the closing problem is not reached, not leave it undefined');
});

test('once the closing problem is posed, the spine says so', () => {
  // The positive half, so a fix cannot pass by hardcoding false and hiding the row
  // forever — which would cost the learner the one step that says the scan is over.
  const spine = shapeSessionSpine({ payload: payload(), probeState: MID_SCAN, onTransfer: true });
  assert.equal(spine.onTransfer, true);
});

test('an empty material still reports the flag rather than omitting it', () => {
  // The early-return branch (all.length === 0) builds its own object literal and is
  // the easy place to forget the field. A payload with no hierarchy is the first-use
  // case: the material carved to nothing, or the read failed.
  const spine = shapeSessionSpine({ payload: { principle_hierarchy: [] }, probeState: {}, onTransfer: false });
  assert.equal(spine.onTransfer, false);
});

test('the flag defaults to false when the caller says nothing', () => {
  // Fail-soft direction. An unknown transfer state must read as "not there yet":
  // naming the last step early is the bug, so the default cannot be the bug.
  const spine = shapeSessionSpine({ payload: payload(), probeState: MID_SCAN });
  assert.equal(spine.onTransfer, false);
});

// ── 2. The endpoint carries it to the browser ────────────────────────────────

function res() {
  const r = { code: null, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}

function deps(transferRow) {
  return {
    isValidSessionId: () => true,
    getSessionMeta: async () => ({ userId: 'u1', materialId: 'mat-1' }),
    getProbePayload: async () => ({ payload: payload(), config: null }),
    getProbeState: async () => MID_SCAN,
    getProbeTransfer: async () => transferRow,
  };
}

const req = { user_id: 'u1', params: { sessionId: 'probe-v2-abc123' } };

test('the spine endpoint tells the browser the closing problem is not reached yet', async () => {
  // END TO END, the reported bug. COUNTER-EXAMPLE: the handler already computes
  // `onTransfer` correctly (lib/probe-spine.js, just above its return) and hands it
  // to a shaper that discards it — so a fix has to survive the round trip, not just
  // be right inside the pure function.
  const r = res();
  await handleProbeV2Spine(req, r, deps(null));
  assert.equal(r.code, 200);
  assert.equal(r.body.onTransfer, false);
});

test('the spine endpoint reports the closing problem once it is posed and unanswered', async () => {
  const r = res();
  await handleProbeV2Spine(req, r, deps({ problem: 'One last thing.', learner_answer: null }));
  assert.equal(r.body.onTransfer, true);
});

test('an ANSWERED closing problem is not the current step either', async () => {
  // The learner is past it and on their way to the report. COUNTER-EXAMPLE: gating
  // on `t.problem` alone would leave the rail parked on "Closing problem" through
  // scoring and into the report — the same never-moves complaint, later in the scan.
  const r = res();
  await handleProbeV2Spine(req, r, deps({ problem: 'One last thing.', learner_answer: 'my answer' }));
  assert.equal(r.body.onTransfer, false);
});

test('a material with no transfer dep wired still answers false, not undefined', async () => {
  // TRANSFER_CLOSE_ENABLED off: getProbeTransfer is simply absent from deps. The rail
  // must then never claim the step, because on this material there is no such step.
  const d = deps(null);
  delete d.getProbeTransfer;
  const r = res();
  await handleProbeV2Spine(req, r, d);
  assert.equal(r.body.onTransfer, false);
});

test('a session with no material returns the EMPTY spine, and it carries the flag too', async () => {
  // The other hand-built literal in the handler. Same forget-the-field risk as the
  // empty-hierarchy branch above, on a different code path.
  const d = deps(null);
  d.getSessionMeta = async () => ({ userId: 'u1', materialId: null });
  const r = res();
  await handleProbeV2Spine(req, r, d);
  assert.equal(r.code, 200);
  assert.equal(r.body.onTransfer, false);
});
