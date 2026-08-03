// Unit tests for describeCurriculumErrors — the learner-facing copy for a
// REJECTED curriculum proposal.
// Run: node --test tests/unit/
//
// Contract this pins (2026-08-03): when the server rejects a proposed curriculum
// it sends the real validator errors with the `proposal_invalid` SSE event. The
// page must turn those into sentences that name WHICH topic and WHICH session —
// and the same lines are handed back to the Architect so it can self-correct.
// Before this existed the page printed one fixed sentence for every failure mode
// and discarded the errors, so neither the learner nor the model could act.
//
// Every test below names the counter-example it catches.

const test = require('node:test');
const assert = require('node:assert/strict');
const { describeCurriculumErrors } = require('../../public/curriculum-errors');

// The failure Taylor hit live on the Interview Prep project (17 units decomposed,
// 18 sessions proposed — session 18 taught a topic that was never in the source).
// Counter-example: a describer that only handles orphan/ordering codes falls through
// to [], the caller shows the generic sentence, and the learner is told the plan
// "left out a topic" when in fact it INVENTED one.
test('names the session and the invented topic when a unit is not in the source', () => {
  const lines = describeCurriculumErrors([
    { code: 'curriculum_unit_not_in_decomposition', unit_id: 'triage_drill', session_index: 18 },
  ]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /Session 18/);
  assert.match(lines[0], /triage_drill/);
  assert.match(lines[0], /isn’t one of the topics found in your source/);
});

// Counter-example: a describer that reports only the unit id ("triage_drill is
// wrong") gives the Architect no way to know WHICH of 18 sessions to edit.
test('an orphan unit is described without a session number', () => {
  const lines = describeCurriculumErrors([{ code: 'orphan_unit', unit_id: 'bit_manipulation' }]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /bit_manipulation/);
  assert.doesNotMatch(lines[0], /Session/);
  assert.match(lines[0], /no session teaches it/);
});

// Counter-example: dropping missing_dependency reduces this to "session 4 is out of
// order", which does not tell the Architect what to move or where.
test('an out-of-order dependency names BOTH the unit and what it builds on', () => {
  const lines = describeCurriculumErrors([
    {
      code: 'dependency_sequenced_after',
      unit_id: 'graphs',
      missing_dependency: 'trees',
      session_index: 4,
    },
  ]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /Session 4/);
  assert.match(lines[0], /graphs/);
  assert.match(lines[0], /trees/);
});

// Ajv shape errors arrive with NO `code` — {instancePath, message}. Counter-example:
// a describer that switches only on e.code silently returns [] for every shape
// failure, which is the exact "generic sentence, no information" regression.
test('an Ajv shape error (no code) still produces a line', () => {
  const lines = describeCurriculumErrors([
    { instancePath: '/curriculum/0/units', message: 'must NOT have fewer than 1 items' },
  ]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /must NOT have fewer than 1 items/);
  assert.match(lines[0], /\/curriculum\/0\/units/);
});

// Promotion-stage code, reachable only from the Approve button. Counter-example: a
// describer that falls through to "Validator error: missing_decomposed_source." tells
// the learner to adjust a plan that is not the problem — the source never processed,
// and no edit to the curriculum can fix it.
test('missing source prose is described as a source problem, not a plan problem', () => {
  const lines = describeCurriculumErrors([{ code: 'missing_decomposed_source' }]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /source material/);
  assert.doesNotMatch(lines[0], /Validator error/);
});

// Counter-example: an unrecognized code returned as [] would send the caller back
// to the generic fallback — a silent information loss exactly when something
// unexpected happened, which is when the detail matters most.
test('an unrecognized code still produces a line rather than being dropped', () => {
  const lines = describeCurriculumErrors([{ code: 'some_future_code', unit_id: 'x' }]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /some_future_code/);
});

// Counter-example: reporting only the first error would hide the other 16 from the
// Architect, so its "fix" would fail validation again on the next attempt.
test('every error produces its own line — none are collapsed or dropped', () => {
  const errors = [
    { code: 'orphan_unit', unit_id: 'a' },
    { code: 'orphan_unit', unit_id: 'b' },
    { code: 'curriculum_unit_not_in_decomposition', unit_id: 'c', session_index: 2 },
  ];
  const lines = describeCurriculumErrors(errors);
  assert.equal(lines.length, 3);
  assert.match(lines[0], /"?a"?/);
  assert.match(lines[2], /Session 2/);
});

// First-use / degenerate inputs. Counter-example: a describer that assumes an array
// throws on `undefined`, which would kill the whole SSE handler mid-turn and leave
// the learner staring at a dead stream instead of an explanation.
test('missing, empty, and malformed error payloads return [] without throwing', () => {
  assert.deepEqual(describeCurriculumErrors(undefined), []);
  assert.deepEqual(describeCurriculumErrors(null), []);
  assert.deepEqual(describeCurriculumErrors([]), []);
  assert.deepEqual(describeCurriculumErrors('not an array'), []);
  assert.deepEqual(describeCurriculumErrors([null, undefined, 'string', 42]), []);
  assert.deepEqual(describeCurriculumErrors([{}]), []); // no code, no message → nothing to say
});
