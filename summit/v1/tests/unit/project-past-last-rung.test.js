// Unit tests for isProjectPastLastRung — the Master Builder Phase 0 "past the
// last rung" completion gate (Scott's Master Builder scope §4b, the wander fix).
//
// The predicate is the single source of truth for both gate sites:
//   - POST /api/chat first-turn project-session start → 409 project_complete
//   - GET  /api/projects/:id → project.projectComplete (UI disables "next session")
//
// Run: node --test tests/unit/project-past-last-rung.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// require.main guard in server.js prevents app.listen() firing on require.
const server = require('../../server.js');
const { isProjectPastLastRung } = server;

const arc = (n) => Array.from({ length: n }, (_, i) => ({ session_index: i + 1 }));

// Case 1 — arc fully consumed → gate FIRES.
// Counter-example: fails if the predicate used `>` instead of `>=`, letting a
// learner start a 4th session on a 3-rung project (the exact Isaiah wander).
test('3-rung arc + 3 closed sessions → past last rung (true)', () => {
  assert.equal(isProjectPastLastRung(3, arc(3)), true);
});

// Case 2 — arc NOT yet consumed → gate does NOT fire (positive/negative pair).
// Counter-example: fails if the predicate over-triggered (e.g. `>=` on
// closedCount+1), blocking the legitimate final rung.
test('3-rung arc + 2 closed sessions → not past last rung (false)', () => {
  assert.equal(isProjectPastLastRung(2, arc(3)), false);
});

// Boundary — exactly at the last rung (N-1 closed on an N arc) must proceed.
test('3-rung arc + exactly last rung open (2 closed) → false', () => {
  assert.equal(isProjectPastLastRung(2, arc(3)), false);
});

// Case 3 — no master yet (session 1 builds it) → curriculum is null → FAIL-OPEN.
// Counter-example: fails if a null curriculum threw or returned true, bricking
// every project's first session before a master exists.
test('null curriculum (no master yet) → false (fail-open)', () => {
  assert.equal(isProjectPastLastRung(0, null), false);
  assert.equal(isProjectPastLastRung(5, undefined), false);
});

// Case 4 — malformed / empty arc must never gate (fail-open safety).
// Counter-example: fails if an empty array (length 0) satisfied `closedCount >=
// 0` and returned true, permanently locking a project with a garbage master.
test('empty or non-array curriculum → false (fail-open)', () => {
  assert.equal(isProjectPastLastRung(0, []), false);
  assert.equal(isProjectPastLastRung(3, []), false);
  assert.equal(isProjectPastLastRung(3, 'not-an-array'), false);
  assert.equal(isProjectPastLastRung(3, { curriculum: [] }), false);
});

// Single-rung project — a 1-session curriculum completes after its 1 session.
test('1-rung arc + 1 closed session → true', () => {
  assert.equal(isProjectPastLastRung(1, arc(1)), true);
});
