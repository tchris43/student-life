// @covers L10 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for isEmptyA3Turn — the #176 abrupt-close guard boundary.
//
// The bug (two live sessions 2026-07-22): A3 occasionally returns a turn with 0
// chars of visible text (native adaptive thinking consumed the turn, a tool-only
// end_loop, or a max_tokens/filter stop with no text_delta). The /api/chat close
// gate accepted that empty turn — a tool-only end_loop(incomplete_session)
// reached scoreSession + phase='closed', scoring the session at 0; other empties
// were persisted as a blank learner-facing turn. This predicate gates BOTH the
// close branch (`&& !a3EmptyTurn`) and the persist branch (`!a3EmptyTurn && ...`)
// in the handler: true → skip close/score/persist, keep phase='loop', send the
// learner a retryable error; false → normal flow.
//
// Loop-phase ONLY — intake (A1) empties are legitimate (handoff rides the
// end_intake tool arg; the visible final turn is intentionally blank).
//
// Run: node --test tests/unit/empty-a3-turn.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// require.main guard in server.js prevents app.listen() firing on require.
const { isEmptyA3Turn } = require('../../server.js');

// Case 1 — the bug signature: loop phase + zero visible text → true (guard fires,
// session cannot close/score/persist on it).
// Counter-example: fails if the guard were removed / always returned false — the
// exact pre-fix behavior that scored sessions 0d5160d7 / 7d2f0126 at 0.
test('loop phase + empty text → true (guard fires)', () => {
  assert.equal(isEmptyA3Turn('loop', ''), true);
});

// Case 2 — a normal A3 turn with real text → false (guard does NOT fire, close
// and persist proceed as before).
// Counter-example: fails if the predicate ignored the text and always returned
// true — every A3 turn would become a retryable error and the loop would never
// advance.
test('loop phase + real text → false (normal flow)', () => {
  assert.equal(isEmptyA3Turn('loop', 'That firm faces a price ceiling. What happens to the shortage?'), false);
});

// Whitespace-only must count as empty — a turn that is just spaces/newlines is
// still nothing the learner can read, and .trim() must catch it.
// Counter-example: fails if .trim() were dropped — a "\n\n" turn would slip
// through as non-empty and close/score the session on blank text.
test('loop phase + whitespace-only text → true (trimmed to empty)', () => {
  assert.equal(isEmptyA3Turn('loop', '   \n\t  '), true);
});

// Intake (A1) empty turns are LEGITIMATE — the handoff rides the end_intake tool
// arg and the visible final turn is intentionally blank. The guard must NOT fire
// in intake, or every A1 handoff would break.
// Counter-example: fails if the phase check were removed — A1 handoffs would be
// treated as recoverable errors and intake could never hand off to A2.
test('intake phase + empty text → false (A1 handoff empties are legitimate)', () => {
  assert.equal(isEmptyA3Turn('intake', ''), false);
});

// Any non-loop phase is out of scope (awaiting_close_response, closed, design_*).
// Counter-example: fails if the check were `!== 'intake'` instead of
// `!== 'loop'`, pulling unrelated phases into the guard.
test('non-loop, non-intake phase + empty text → false (out of scope)', () => {
  assert.equal(isEmptyA3Turn('awaiting_close_response', ''), false);
  assert.equal(isEmptyA3Turn('closed', ''), false);
});

// Null / undefined visible text (defensive — fullResponse is always a string in
// the handler, but the predicate must not throw if a caller passes null).
// Counter-example: fails (throws) if the String()/null coercion were removed.
test('loop phase + null/undefined text → true, no throw', () => {
  assert.equal(isEmptyA3Turn('loop', null), true);
  assert.equal(isEmptyA3Turn('loop', undefined), true);
});
