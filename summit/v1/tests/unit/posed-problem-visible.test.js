// Unit tests for posedProblemVisible — the #126 transfer_problem close guard.
//
// On an end_loop(close_type=transfer_problem) close, A3 MUST pose the problem in
// its VISIBLE turn text (agent3.md:358), not only stash it in the hidden tool
// field. In session 306364ef A3 streamed a bare lead-in ("Now — the close.") +
// end_loop with the problem only in application_problem; the learner saw nothing
// to answer, typed "ok", and A4 scored the "ok". This predicate gates the guard
// branch in the /api/chat end_loop handler: false → soft-fail (stay in loop, no
// pending_close, A3 re-poses); true → advance to awaiting_close_response.
//
// Length proxy, FAIL-OPEN: visible text shorter than the tool's problem copy
// cannot have contained the problem → not posed. Equal-or-longer → posed (never
// block a genuine close).
//
// Run: node --test tests/unit/posed-problem-visible.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// require.main guard in server.js prevents app.listen() firing on require.
const { posedProblemVisible } = require('../../server.js');

const PROBLEM = 'A firm faces a $12 price ceiling below equilibrium. Walk through what happens to quantity supplied, quantity demanded, and the resulting shortage.';

// Case 1 — visible text clearly contains a full posed problem (longer than the
// tool copy) → posed → guard does NOT fire.
// Counter-example: fails if the comparison were inverted (`>=` → `<`), which
// would block every legitimate close.
test('visible text longer than problem → true (posed)', () => {
  assert.equal(posedProblemVisible(PROBLEM + ' Show your reasoning.', PROBLEM), true);
});

// Case 2 — the #126 incident shape: A3 streamed only a lead-in, far shorter than
// the tool's problem copy → NOT posed → guard fires.
// Counter-example: fails if the guard were removed / always returned true — the
// exact pre-fix behavior that scored the learner's "ok".
test('bare lead-in shorter than problem → false (not posed)', () => {
  assert.equal(posedProblemVisible("That's the full arc. Now — the close.", PROBLEM), false);
});

// Boundary — visible length EXACTLY equals problem length must be treated as
// posed (fail-open `>=`, not `>`).
// Counter-example: fails if someone tightened `>=` to `>`, turning an
// equal-length genuine close into a false block.
test('visible length equals problem length → true (fail-open at boundary)', () => {
  assert.equal(posedProblemVisible('x'.repeat(20), 'y'.repeat(20)), true);
});

// Boundary — one char short → false.
// Counter-example: fails if the off-by-one slipped the other way.
test('visible one char shorter than problem → false', () => {
  assert.equal(posedProblemVisible('y'.repeat(19), 'y'.repeat(20)), false);
});

// Trim — a visible string padded with whitespace to LOOK long must trim to its
// real length before comparison.
// Counter-example: fails if .trim() were dropped — trailing spaces would fake a
// posed problem and let a bare lead-in through.
test('whitespace-padded visible text is trimmed before comparison → false', () => {
  assert.equal(posedProblemVisible('Now — the close.' + ' '.repeat(400), PROBLEM), false);
});

// Null / non-string safety — endLoopInput is parsed but not schema-validated, so
// either field could arrive null or non-string; the predicate must not throw.
// Counter-example: fails (throws) if the String()/null coercion were removed.
test('null / non-string inputs do not throw and fail open', () => {
  // null problem → problemLen 0 → any visible is >= 0 → true (never blocks).
  assert.equal(posedProblemVisible('anything', null), true);
  // null visible + real problem → visibleLen 0 < problemLen → false (blocks).
  assert.equal(posedProblemVisible(null, PROBLEM), false);
  // both null → 0 >= 0 → true.
  assert.equal(posedProblemVisible(null, null), true);
  // non-string problem (bad tool field) is coerced, not thrown.
  assert.equal(posedProblemVisible('short', 42), true); // '42'.length === 2
});
