// @covers S2, S3 (seeded from risk_register.md — claim not yet confirmed by a human)
// Contract test for the close-detector NET GATE (#198).
//
// THE INVARIANT THIS PINS: the net stands down only when a close ACTUALLY took
// (awaiting_close armed, or scored + closed) — NOT merely because A3 emitted the
// end_loop tool. Those two conditions diverge on every soft-fail path, and the
// original gate (`!endLoopDetected`) switched the net off exactly there: A3 fired
// the tool, the close did not take, the session stranded in phase='loop', and the
// safety net for a stranded close never looked. Live failure: session 16f7144d
// (2026-07-28) — A3 posed a full Tier-4 transfer problem, the learner answered it,
// no score row was ever written.
//
// COUNTER-EXAMPLE (what makes this test real): re-introduce the old gate by making
// shouldRunCloseNet return false whenever A3 fired end_loop — i.e. add an
// `endLoopDetected` input and `&& !endLoopDetected` to the return — and the four
// SOFT-FAIL tests below fail. That is the precise regression this pins. To make
// that bite, every soft-fail call passes `endLoopDetected: true` — ignored by
// today's gate (which must not read it), fatal to the regressed one. Without it,
// the regressed gate would see `!undefined === true` and these tests would lie.
//
// Run: node --test tests/unit/close-net-gate.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shouldRunCloseNet } = require('../../server.js');

// A turn where everything is nominal and the session is still open — the net's
// intended run condition. Individual tests override one field at a time.
const OPEN_SESSION = {
  enabled: true,
  phase: 'loop',
  a3EmptyTurn: false,
  closeArmedOrScored: false,
  validSessionId: true,
  dbEnabled: true,
  clientDisconnected: false,
  // The standard A3 prompt, which emits the ⟦n/N⟧ marker both of the net's
  // deterministic gates read. Without it the net is skipped entirely — see the
  // variant block at the bottom of this file.
  turnAgent: 'agent3',
};

// =====================================================================
// THE #198 REGRESSION — the four ways a close fails to take.
//
// Each is a turn where A3 DID fire end_loop and the close did NOT take, so the
// session is left in 'loop'. `closeArmedOrScored` stays false in all of them —
// that is the whole point of tracking took-vs-emitted separately. The gate must
// RUN the net on every one; the old gate ran it on none.
// =====================================================================

test('#198 soft-fail 1: transfer_problem with no application_problem → net RUNS', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, endLoopDetected: true }), true);
});

test('#198 soft-fail 2: problem in tool but not visible in text → net RUNS', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, endLoopDetected: true }), true);
});

test('#198 soft-fail 3: unknown close_type → net RUNS', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, endLoopDetected: true }), true);
});

test('#198 soft-fail 4: outer gate missed (stop_reason !== tool_use) → net RUNS', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, endLoopDetected: true }), true);
});

test('#198 the original signature: A3 never fired end_loop at all → net RUNS', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION }), true);
});

// =====================================================================
// SUPPRESSION — the net must never double-arm or race a REAL close.
// This is the other half of the contract: widening the gate must not make the
// net fire on sessions that already closed correctly.
// =====================================================================

test('a close that TOOK (armed awaiting_close) suppresses the net', () => {
  assert.equal(
    shouldRunCloseNet({ ...OPEN_SESSION, closeArmedOrScored: true }),
    false,
  );
});

test('a close that TOOK (scored + closed) suppresses the net', () => {
  assert.equal(
    shouldRunCloseNet({ ...OPEN_SESSION, closeArmedOrScored: true }),
    false,
  );
});

// =====================================================================
// THE REMAINING GATE TERMS — each must independently block.
// Positive-and-negative per the edge-case checklist: every "should not run"
// below pairs with the OPEN_SESSION "should run" above.
// =====================================================================

test('flag off → net never runs (dark by default)', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, enabled: false }), false);
});

test('non-loop phase → net does not run', () => {
  for (const phase of ['intake', 'closed', 'awaiting_close_response', 'design', 'fluency_drill']) {
    assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, phase }), false, `phase=${phase}`);
  }
});

test('empty A3 turn → net does not run (no text to classify)', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, a3EmptyTurn: true }), false);
});

test('invalid session id → net does not run (the arm is a DB write)', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, validSessionId: false }), false);
});

test('DB disabled → net does not run (nowhere to arm)', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, dbEnabled: false }), false);
});

// #198 follow-up (2026-07-28): a disconnected client never received the turn's
// visible text, so arming would route the learner's NEXT (unrelated) message into
// scoring as if it answered a problem they never saw. Same harm class as #126's
// posedProblemVisible guard — missed transport instead of missed content.
test('client disconnected mid-stream → net does not run (learner never saw the turn)', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, clientDisconnected: true }), false);
});

// =====================================================================
// FAIL-CLOSED on malformed input. The gate authorizes a session-ending state
// change, so anything other than an explicit, correctly-typed green light must
// block. Catches a caller that passes undefined for a term it forgot to thread.
// =====================================================================

test('no arguments at all → does not run', () => {
  assert.equal(shouldRunCloseNet(), false);
});

test('empty object → does not run', () => {
  assert.equal(shouldRunCloseNet({}), false);
});

test('truthy-but-not-true values do not satisfy the gate', () => {
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, enabled: 1 }), false);
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, enabled: 'true' }), false);
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, validSessionId: 'yes' }), false);
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, dbEnabled: 1 }), false);
});

test('a truthy non-true clientDisconnected does NOT block (same quirk as closeArmedOrScored)', () => {
  // `!== true` means only a literal true blocks — a truthy non-boolean (e.g. a
  // stringly-typed 'yep' from a careless caller) does NOT, so the net WOULD run.
  // Mirrors the closeArmedOrScored case below. Pinned deliberately: documents that
  // callers must pass a real boolean, not "shouldn't this obviously suppress?".
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, clientDisconnected: 'yep' }), true);
});

test('a truthy non-true closeArmedOrScored does NOT suppress (fail safe direction is === true)', () => {
  // Suppression is the safe direction — a missed net reproduces today's bug
  // (recoverable), a spurious arm ends a live session (not). But `!== true` means
  // only a literal true suppresses, so a caller passing a truthy non-boolean would
  // RUN the net. Pinned deliberately: this documents that callers must pass a real
  // boolean, and fails if someone "helpfully" loosens it to a truthiness check.
  assert.equal(shouldRunCloseNet({ ...OPEN_SESSION, closeArmedOrScored: 'armed' }), true);
});

// =====================================================================
// VARIANT EXEMPTION — the net only runs where its gates CAN work
// =====================================================================
// WHY THIS EXISTS: after the e2bf08a8 false positive (2026-09-03), the net's two
// deterministic gates both read A3's ⟦n/N⟧ progress marker — gate 0a counts
// marker-bearing turns for session depth, gate 0b vetoes a mid-course marker.
// Three A3 variants never emit that marker at all, so on them gate 0a is pinned
// at loopTurns=1 and the net can NEVER arm: it would classify (and bill a Haiku
// call) on every single loop turn to no possible effect. Taylor ruled 2026-09-03
// that the net is skipped for those variants outright, so "no safety net on this
// surface" is an explicit decision rather than an accident of prompt wording.
//
// COUNTER-EXAMPLE (what makes these tests real): delete the
// `&& closeDetector.emitsProgressMarker(turnAgent) === true` term from
// shouldRunCloseNet and every markerless-variant test below fails.

test('the net RUNS on the two A3 prompts that emit the progress marker', () => {
  for (const turnAgent of ['agent3', 'agent3_project']) {
    assert.equal(
      shouldRunCloseNet({ ...OPEN_SESSION, turnAgent }), true,
      `${turnAgent} emits ⟦n/N⟧, so the gates work and the net must run`,
    );
  }
});

test('the net is SKIPPED on every markerless A3 variant', () => {
  // Verified 2026-09-03 by grepping all five A3 prompts for the marker
  // instruction: these three carry none.
  for (const turnAgent of [
    'agent3_why_summit',
    'demo/agent3_demo_standalone',
    'agent3_single_gap',
  ]) {
    assert.equal(
      shouldRunCloseNet({ ...OPEN_SESSION, turnAgent }), false,
      `${turnAgent} emits no ⟦n/N⟧, so the net could bill but never arm`,
    );
  }
});

test('an unknown / missing turnAgent is SKIPPED (allowlist, not denylist)', () => {
  // A new A3 variant defaults to "no net" until it is deliberately added to
  // MARKER_EMITTING_A3_PROMPTS. Both directions of a mistake here only turn the
  // net off — it can never cause a false arm — so the allowlist is chosen to make
  // adding a variant force a look at that list.
  for (const turnAgent of [undefined, null, '', 'agent3_some_future_variant', 'agent1']) {
    assert.equal(
      shouldRunCloseNet({ ...OPEN_SESSION, turnAgent }), false,
      `turnAgent=${String(turnAgent)} must not run the net`,
    );
  }
});
