'use strict';

// =====================================================================
// replay_expect_json.test.js — field assertions for the artifact agents.
// =====================================================================
// The Scorer and Decomposer emit structured objects, so a case can assert on a
// FIELD instead of grepping words out of serialized JSON. That makes these the
// most trustworthy checks in the harness — and the one that has to be gotten
// right, because a vacuous pass here would read as evidence.
//
// THE FAILURE THIS BLOCKS: treating a missing path as "nothing to check, so
// fine." A prompt edit that makes the Scorer stop emitting principle_gaps
// entirely would then come back green — the exact regression the case existed
// to catch, reported as a pass.
//
// COUNTER-EXAMPLE: change the `actual === undefined` branch to `continue` and
// the missing-path tests below go red.

const test = require('node:test');
const assert = require('node:assert');

const { scoreByExpectJson, readPath } = require('../../lib/replay-worker.js');

const artifact = {
  student_report: { summary: 'You placed at the recurrence step.' },
  principle_gaps: [
    { principle_id: 'P4', score: 3 },
    { principle_id: 'P14', score: 1 },
  ],
  lecture_score: null,
};

test('readPath walks dots and array indexes', () => {
  assert.strictEqual(readPath(artifact, 'principle_gaps[0].score'), 3);
  assert.strictEqual(readPath(artifact, 'principle_gaps[1].principle_id'), 'P14');
  assert.strictEqual(readPath(artifact, 'student_report.summary'),
    'You placed at the recurrence step.');
});

test('readPath returns undefined rather than throwing on a dead end', () => {
  assert.strictEqual(readPath(artifact, 'nope.not.here'), undefined);
  assert.strictEqual(readPath(artifact, 'principle_gaps[9].score'), undefined);
});

test('all assertions matching = pass', () => {
  const r = scoreByExpectJson(artifact, [
    { path: 'principle_gaps[0].score', equals: 3 },
    { path: 'principle_gaps[1].principle_id', equals: 'P14' },
  ]);
  assert.strictEqual(r.passed, true);
  assert.strictEqual(r.fail_reason, null);
  assert.strictEqual(r.scored_by, 'expect_json');
});

test('a wrong value fails and reports both sides', () => {
  const r = scoreByExpectJson(artifact, [{ path: 'principle_gaps[0].score', equals: 1 }]);
  assert.strictEqual(r.passed, false);
  assert.match(r.fail_reason, /= 3, expected 1/);
});

test('A MISSING PATH FAILS — it never passes vacuously', () => {
  // The regression this exists for: the Scorer stops emitting the field at all.
  const r = scoreByExpectJson(artifact, [{ path: 'principle_gaps[0].score', equals: 3 },
    { path: 'gap_classes[0].class', equals: 'vocabulary' }]);
  assert.strictEqual(r.passed, false);
  assert.match(r.fail_reason, /gap_classes\[0\]\.class is missing/);
});

test('an explicit null in the artifact is a real value, not a missing path', () => {
  // null and absent must not collapse: `lecture_score: null` is the Scorer
  // saying "no lecture score", which is a legitimate thing to assert on.
  const r = scoreByExpectJson(artifact, [{ path: 'lecture_score', equals: null }]);
  assert.strictEqual(r.passed, true);
});

test('no expectations = pass (the schema stops a checkless case being written)', () => {
  // Belt-and-braces: the table constraint already rejects a case with no check,
  // so an empty list here can only come from a hand-built call.
  assert.strictEqual(scoreByExpectJson(artifact, []).passed, true);
  assert.strictEqual(scoreByExpectJson(artifact, null).passed, true);
});
