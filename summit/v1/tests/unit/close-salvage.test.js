// Contract test for the EMPTY-TURN CLOSE SALVAGE (2026-08-05).
//
// THE INVARIANT THIS PINS: when A3 returns a blank turn that nonetheless carries a
// real transfer_problem in its end_loop tool payload, the posed problem is promoted
// into the visible turn so the ordinary close path can run — and in EVERY other
// empty-turn shape, nothing is promoted and the #176 guard keeps its rejection.
//
// The live failure it fixes: A3 emits a thinking block + end_loop(transfer_problem)
// with zero text_delta. isEmptyA3Turn rejects the whole turn, the close never takes,
// the learner is told "that response came back blank — please resend," and the
// session runs in phase='loop' forever. 19 such turns across two of Scott's sessions
// on 2026-08-04/05 (275fbee9, 390c5c81), both permanently stranded.
//
// COUNTER-EXAMPLE (what makes this test real): widen the guard to salvage any close
// type — drop the `close_type !== 'transfer_problem'` check — and
// "leaves an empty incomplete_session close alone" fails. That widening is the
// tempting-but-wrong fix: it re-creates #176 (a blank final message plus a session
// scored abruptly at 0) for every tool-only incomplete_session close. Separately,
// drop the "visible text must be empty" check and "does not touch a turn that
// already has visible text" fails — that one guards against double-posting the
// problem alongside the #126 posedProblemVisible path.
//
// Run: node --test tests/unit/close-salvage.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { salvageCloseProblem, isEmptyA3Turn, posedProblemVisible } = require('../../server.js');

const PROBLEM = 'A colleague says caching fixed their latency. What do you ask them first, and why?';

// The exact live failure shape: blank visible turn, tool carries the posed problem.
const BLANK_TURN_WITH_PROBLEM = {
  phase: 'loop',
  clientDisconnected: false,
  endLoopDetected: true,
  streamStopReason: 'tool_use',
  endLoopInput: { close_type: 'transfer_problem', application_problem: PROBLEM },
  visibleText: '',
  validSessionId: true,
  dbEnabled: true,
};

test('promotes the tool problem when A3 returns a blank transfer_problem turn', () => {
  assert.equal(salvageCloseProblem(BLANK_TURN_WITH_PROBLEM), PROBLEM);
});

test('trims the promoted problem', () => {
  const salvaged = salvageCloseProblem({
    ...BLANK_TURN_WITH_PROBLEM,
    endLoopInput: { close_type: 'transfer_problem', application_problem: `\n\n  ${PROBLEM}\n ` },
  });
  assert.equal(salvaged, PROBLEM);
});

test('whitespace-only visible text still counts as blank', () => {
  assert.equal(salvageCloseProblem({ ...BLANK_TURN_WITH_PROBLEM, visibleText: '\n   \t ' }), PROBLEM);
});

// --- the salvage must NOT fire ------------------------------------------------

test('leaves an empty incomplete_session close alone', () => {
  // THE #176 CASE. An incomplete_session close ends the session and scores it — it
  // is not a question the learner answers — so nothing may be promoted into the
  // visible turn on its behalf, and the blank turn must stay rejected.
  //
  // NOTE the payload carries an application_problem even though close_type is
  // incomplete_session. That is deliberate and load-bearing: A3 populates the tool
  // freely and the input is parsed, NOT schema-validated, so this shape is reachable
  // in production. It is also what makes the counter-example bite — with a bare
  // { close_type: 'incomplete_session' } this test would pass for the wrong reason
  // (no problem text) and would keep passing even if the close_type check were
  // deleted, pinning nothing.
  assert.equal(salvageCloseProblem({
    ...BLANK_TURN_WITH_PROBLEM,
    endLoopInput: { close_type: 'incomplete_session', application_problem: PROBLEM },
  }), null);

  // Same for an unrecognised close type — salvage is an allowlist, not a denylist.
  assert.equal(salvageCloseProblem({
    ...BLANK_TURN_WITH_PROBLEM,
    endLoopInput: { close_type: 'something_new', application_problem: PROBLEM },
  }), null);
});

test('does not touch a turn that already has visible text', () => {
  // The #126 posedProblemVisible guard owns the "wrote a bare lead-in" case. If
  // salvage also fired here the learner would see the problem twice.
  assert.equal(salvageCloseProblem({
    ...BLANK_TURN_WITH_PROBLEM,
    visibleText: 'Now — the close.',
  }), null);
});

test('does not fire when the tool carries no problem text', () => {
  for (const application_problem of [undefined, null, '', '   ', 42, {}]) {
    assert.equal(salvageCloseProblem({
      ...BLANK_TURN_WITH_PROBLEM,
      endLoopInput: { close_type: 'transfer_problem', application_problem },
    }), null, `application_problem=${JSON.stringify(application_problem)} must not salvage`);
  }
});

test('does not fire outside the loop phase', () => {
  // A1 intake turns are legitimately blank — the handoff rides the end_intake tool.
  for (const phase of ['intake', 'awaiting_close_response', 'closed', undefined]) {
    assert.equal(salvageCloseProblem({ ...BLANK_TURN_WITH_PROBLEM, phase }), null);
  }
});

test('does not fire when the learner already disconnected', () => {
  assert.equal(salvageCloseProblem({
    ...BLANK_TURN_WITH_PROBLEM,
    clientDisconnected: true,
  }), null);
});

test('mirrors the close gate: needs end_loop detected and stop_reason tool_use', () => {
  // Salvage must never open a close that the ordinary end_loop gate would refuse.
  assert.equal(salvageCloseProblem({ ...BLANK_TURN_WITH_PROBLEM, endLoopDetected: false }), null);
  assert.equal(salvageCloseProblem({ ...BLANK_TURN_WITH_PROBLEM, streamStopReason: 'end_turn' }), null);
  assert.equal(salvageCloseProblem({ ...BLANK_TURN_WITH_PROBLEM, endLoopInput: null }), null);
});

test('does not fire when the close could not possibly arm', () => {
  // THE WORSE-THAN-BEFORE CASE (intent-check, 2026-08-05). The ordinary close gate
  // also requires isValidSessionId, and arming pending_close requires the DB. If
  // salvage ran without them it would show the learner a final unaided problem that
  // the close then silently refuses to arm — they answer, nothing routes to A4,
  // nothing is scored, and no error is shown. That is strictly worse than the
  // "please resend" this replaces, because the old path at least recovered.
  //
  // COUNTER-EXAMPLE: delete either the validSessionId or dbEnabled check from
  // salvageCloseProblem and this test fails.
  assert.equal(salvageCloseProblem({ ...BLANK_TURN_WITH_PROBLEM, validSessionId: false }), null);
  assert.equal(salvageCloseProblem({ ...BLANK_TURN_WITH_PROBLEM, dbEnabled: false }), null);
  // Absent (not merely false) must also refuse — fail-safe direction is `=== true`.
  assert.equal(salvageCloseProblem({ ...BLANK_TURN_WITH_PROBLEM, validSessionId: undefined }), null);
  assert.equal(salvageCloseProblem({ ...BLANK_TURN_WITH_PROBLEM, dbEnabled: undefined }), null);
});

test('no input at all is a no-op, not a throw', () => {
  assert.equal(salvageCloseProblem(), null);
  assert.equal(salvageCloseProblem({}), null);
});

// --- the seam with the two guards it hands off to -----------------------------

test('a salvaged turn is no longer empty, and its problem reads as posed', () => {
  // This is WHY the salvage is placed before both guards rather than inside them:
  // once the tool text is promoted, the ordinary close path runs untouched. If this
  // ever fails, the salvage stopped reaching the close and the session strands again.
  const salvaged = salvageCloseProblem(BLANK_TURN_WITH_PROBLEM);
  const fullResponse = '' + salvaged;

  assert.equal(isEmptyA3Turn('loop', fullResponse), false, 'must clear the #176 empty-turn guard');
  assert.equal(posedProblemVisible(fullResponse, PROBLEM), true, 'must clear the #126 posed guard');
});
