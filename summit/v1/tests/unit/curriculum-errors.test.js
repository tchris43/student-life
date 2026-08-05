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
const {
  describeCurriculumErrors,
  buildCurriculumRepairMessage,
} = require('../../public/curriculum-errors');
const { legalUnitsForRepair } = require('../../lib/curriculum-designer');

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

// ---------------------------------------------------------------------------
// CONTRACT — the repair message must carry the CLOSED LEGAL SET.
//
// The shared surface is the `proposal_invalid` SSE payload: the server projects the
// decomposition with legalUnitsForRepair (lib/curriculum-designer.js) and the client
// formats it with buildCurriculumRepairMessage. Both halves are exercised together
// below, because the invariant the Architect depends on only holds if BOTH hold —
// a projection that drops units and a formatter that prints all of what it gets
// still produces a message missing legal options.
//
// Origin 2026-08-05: the message named only the OFFENDING unit_id, so repair required
// recalling all 17 from long context. Live: project d18c272c (invented an 18th unit
// 'triage_drill'), session dc64b0c7. Neither recovered.
// ---------------------------------------------------------------------------

// A decomposition shaped like the real thing — the heavy fields (canonical_branch,
// leaves, prose) are present precisely so the projection is proven to drop them.
const DECOMP = [
  { unit_id: 'recursion', label: 'Recursion', depends_on: [], canonical_branch: { canonical_text: 'x'.repeat(4000) }, leaves: [{ leaf_key: 'base_case' }] },
  { unit_id: 'memoization', label: 'Memoization', depends_on: ['recursion'], canonical_branch: { canonical_text: 'y'.repeat(4000) }, leaves: [] },
  { unit_id: 'dp_tables', label: 'Bottom-up DP', depends_on: ['memoization'], canonical_branch: { canonical_text: 'z'.repeat(4000) }, leaves: [] },
];

// THE contract. Counter-example: revert either half to the pre-fix behavior — the
// server sending only `errors`, or the client building the message from
// describeCurriculumErrors alone — and the legal ids vanish from the message, which
// is exactly the state in which the two live rejections could not be repaired.
test('CONTRACT: the repair message contains EVERY legal unit_id from the decomposition', () => {
  const msg = buildCurriculumRepairMessage(
    [{ code: 'curriculum_unit_not_in_decomposition', unit_id: 'triage_drill', session_index: 4 }],
    legalUnitsForRepair(DECOMP),
  );
  for (const u of DECOMP) {
    assert.ok(msg.includes(u.unit_id), `repair message is missing legal unit_id "${u.unit_id}"`);
  }
  // The violation still has to be stated — the legal set REPLACES nothing.
  assert.match(msg, /triage_drill/);
  assert.match(msg, /Session 4/);
});

// Counter-example: a message that lists the ids without saying they are exhaustive
// reads as a hint, not a constraint — the model stays free to invent an 18th unit,
// which is the original failure.
test('the legal set is stated as CLOSED, and the count matches the list', () => {
  const msg = buildCurriculumRepairMessage([{ code: 'orphan_unit', unit_id: 'dp_tables' }], legalUnitsForRepair(DECOMP));
  assert.match(msg, /ONLY valid unit_ids/);
  assert.match(msg, /3 units in this project's decomposition/);
  assert.match(msg, /Do not invent, rename, merge, or split units/);
});

// ELECTED SKIP (Taylor ruled 2026-08-05). checkDependencyCompleteness exempts a unit
// marked 'verified'/'skipped' from the orphan check — the diagnostic proved the learner
// already owns it, so it may be taught in no session.
// Counter-example: drop the already_owned split and the message tells the Architect to
// cover all N units, re-scheduling material the learner tested out of — teaching back
// exactly what the elected-skip ruling exists to skip.
const DECOMP_WITH_SKIP = [
  { unit_id: 'recursion', label: 'Recursion', depends_on: [], status: 'verified' },
  { unit_id: 'memoization', label: 'Memoization', depends_on: ['recursion'] },
  { unit_id: 'dp_tables', label: 'Bottom-up DP', depends_on: ['memoization'], status: 'skipped' },
];

test('CONTRACT: a unit the learner already owns is excluded from the must-cover set', () => {
  const units = legalUnitsForRepair(DECOMP_WITH_SKIP);
  assert.deepEqual(units.map((u) => u.already_owned), [true, false, true]);

  const msg = buildCurriculumRepairMessage([], units);
  // The must-cover instruction counts ONLY the unowned unit.
  assert.match(msg, /must cover these 1 units/);
  assert.match(msg, /covering all 1 units above/);
  assert.doesNotMatch(msg, /covering all 3/);
  // ...and the owned ones are named as exempt, not silently dropped.
  assert.match(msg, /2 units are already mastered/);
  assert.match(msg, /leaving them unscheduled is NOT an error/);
});

// An exempt unit is exempt from COVERAGE, not banned from the plan, and it still
// satisfies dependents. Counter-example: copy that says "must not teach these" would
// make a valid curriculum that DOES teach one look illegal, and copy that omits the
// dependency note invites the Architect to re-add a unit just to satisfy depends_on.
test('an already-mastered unit stays a legal unit_id and still satisfies dependents', () => {
  const msg = buildCurriculumRepairMessage([], legalUnitsForRepair(DECOMP_WITH_SKIP));
  assert.match(msg, /recursion — Recursion/);          // still listed as legal
  assert.doesNotMatch(msg, /must not/i);
  assert.match(msg, /still satisfy any dependency that builds on them/);
});

// The ordinary case must not sprout an empty "already mastered" section.
test('no status marks → one must-cover list and no already-mastered section', () => {
  const msg = buildCurriculumRepairMessage([], legalUnitsForRepair(DECOMP));
  assert.match(msg, /must cover these 3 units/);
  assert.doesNotMatch(msg, /already mastered/);
});

// Counter-example: a status the schema does NOT exempt on (checkDependencyCompleteness
// exempts exactly 'verified' and 'skipped') silently widening the exemption here would
// drop a unit from must-cover that the validator still orphan-checks — a rejection loop
// where the message itself tells the model to produce the rejected plan.
test('only verified/skipped exempt — any other status stays must-cover', () => {
  const units = legalUnitsForRepair([
    { unit_id: 'a', status: 'in_progress' },
    { unit_id: 'b', status: 'pending' },
    { unit_id: 'c' },
  ]);
  assert.deepEqual(units.map((u) => u.already_owned), [false, false, false]);
});

// depends_on is what makes a dependency-ordering rejection repairable — without it
// the Architect knows the order is wrong but not what constrains it (session
// dc64b0c7 half-fixed exactly this and complied only when Taylor stated the rule).
test('each legal unit carries its label and its dependencies', () => {
  const msg = buildCurriculumRepairMessage([], legalUnitsForRepair(DECOMP));
  assert.match(msg, /memoization — Memoization \(builds on: recursion\)/);
  assert.match(msg, /recursion — Recursion/);
  // A unit with no dependencies must NOT print an empty "(builds on: )".
  assert.doesNotMatch(msg, /builds on: \)/);
});

// Counter-example: projecting the raw unit ships canonical_branch + leaves on every
// rejection — kilobytes of prose per unit riding an error payload, none of which
// constrains which unit_ids are legal.
test('the projection drops the heavy fields and keeps exactly the four that matter', () => {
  const units = legalUnitsForRepair(DECOMP);
  assert.equal(units.length, 3);
  assert.deepEqual(Object.keys(units[1]).sort(), ['already_owned', 'depends_on', 'label', 'unit_id']);
  const msg = buildCurriculumRepairMessage([], units);
  assert.ok(!msg.includes('x'.repeat(100)), 'canonical prose must not ride the repair message');
});

// Counter-example: a malformed stored unit emitting `undefined` as a unit_id would
// hand the Architect a fake legal option it would then try to schedule.
test('units without a usable unit_id are dropped, not emitted as blanks', () => {
  const units = legalUnitsForRepair([
    { unit_id: 'real', label: 'Real' },
    { label: 'no id at all' },
    null,
    { unit_id: '' },
  ]);
  assert.deepEqual(units.map((u) => u.unit_id), ['real']);
  assert.ok(!buildCurriculumRepairMessage([], units).includes('undefined'));
});

// The degrade path: an older server, or a decomposition read that failed, sends no
// units. Counter-example: a formatter that assumes the array throws, and the "Ask me
// to fix it" button dies silently — strictly worse than the pre-fix message.
test('no units → the message still carries the errors, minus the legal set', () => {
  for (const units of [undefined, null, []]) {
    const msg = buildCurriculumRepairMessage([{ code: 'orphan_unit', unit_id: 'recursion' }], units);
    assert.match(msg, /REJECTED and was NOT saved/);
    assert.match(msg, /recursion/);
    assert.doesNotMatch(msg, /ONLY valid unit_ids/);
    assert.match(msg, /Raw validator errors: /);
  }
});

// The raw errors survived the refactor out of index.html — they are what a future
// debugger reads when the plain-language line is not enough.
test('the raw validator errors are still appended verbatim as JSON', () => {
  const errors = [{ code: 'curriculum_unit_not_in_decomposition', unit_id: 'triage_drill', session_index: 18 }];
  const msg = buildCurriculumRepairMessage(errors, legalUnitsForRepair(DECOMP));
  assert.ok(msg.includes('Raw validator errors: ' + JSON.stringify(errors)));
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
