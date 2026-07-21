// Tests for buildFormIntakeSummary — the deterministic six-field summary the
// form-intake mode (todo #162) synthesizes from the learner's form answers.
//
// This is the load-bearing piece of the feature: the summary text must match the
// shape the Master-Architect was tuned to read (agent_master_intake.md §Handoff,
// labels a–f), because it rides forward as the intake's final assistant turn and
// the Architect stage runs unchanged. These tests pin the labels, the blank-field
// defaults, and the "what didn't surface" (f) computation.
//
// Run: node --test tests/unit/form-intake-summary.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildFormIntakeSummary } = require('../../lib/curriculum-designer.js');

// All six field labels, verbatim from agent_master_intake.md:111-121. If Scott
// retunes the summary shape, this list is the tripwire (template-drift coupling).
const LABELS = [
  'a. Goal —',
  'b. Source material —',
  'c. Standard-of-mastery inputs —',
  'd. Timeline and cadence —',
  'e. Design-weight preference —',
  "f. What didn't surface —",
];

test('emits all six a–f labels', () => {
  const out = buildFormIntakeSummary({ goal: 'Master Isaiah 40-45' });
  for (const label of LABELS) {
    assert.ok(out.includes(label), `missing label: ${label}`);
  }
  // Counter-example: this fails if someone drops a field or renames a label
  // (e.g. "c. Mastery —"), which would hand the Architect a shape it can't parse.
});

test('carries every provided answer through verbatim', () => {
  const out = buildFormIntakeSummary({
    goal: 'Understand supply and demand',
    mastery: 'Explain a shift vs a movement without notes',
    sourceEdges: 'Also the lecture 3 handout',
    timeline: 'Twice a week, midterm in 3 weeks',
    designWeight: 'Just propose it for me',
  });
  assert.ok(out.includes('a. Goal — Understand supply and demand'));
  assert.ok(out.includes('c. Standard-of-mastery inputs — Explain a shift vs a movement without notes'));
  assert.ok(out.includes('b. Source material — Also the lecture 3 handout'));
  assert.ok(out.includes('d. Timeline and cadence — Twice a week, midterm in 3 weeks'));
  assert.ok(out.includes('e. Design-weight preference — Just propose it for me'));
  assert.ok(out.includes("f. What didn't surface — Nothing flagged."));
  // Counter-example: fails if the builder rewrites/summarizes the learner's
  // words (it must be deterministic passthrough — the whole point of Option A).
});

test('blank optional fields fall back to their documented defaults', () => {
  const out = buildFormIntakeSummary({ goal: 'Just the goal' });
  assert.ok(out.includes('b. Source material — As uploaded at project creation; no additional edges noted.'));
  assert.ok(out.includes("c. Standard-of-mastery inputs — Didn't surface."));
  assert.ok(out.includes('d. Timeline and cadence — No timeline pressure.'));
  assert.ok(out.includes('e. Design-weight preference — default — light (propose-and-confirm)'));
  // Counter-example: fails if a blank field emits an empty value ("c. ... — ")
  // which would give the Architect a null signal instead of an explicit gap.
});

test('f lists exactly the blank optional fields', () => {
  const out = buildFormIntakeSummary({ goal: 'G', timeline: 'weekly' });
  // mastery + sourceEdges blank, timeline provided → f names the two blanks only.
  assert.match(out, /f\. What didn't surface — .*standard of mastery/);
  assert.match(out, /f\. What didn't surface — .*source edges/);
  assert.ok(!/f\. What didn't surface — [^\n]*timeline/.test(out), 'timeline was provided → must not appear in f');
});

test('f reads "Nothing flagged." when every optional field is provided', () => {
  const out = buildFormIntakeSummary({ goal: 'G', mastery: 'M', sourceEdges: 'S', timeline: 'T', designWeight: 'D' });
  assert.ok(out.includes("f. What didn't surface — Nothing flagged."));
});

test('header tells the Architect no conversational follow-up ran (thin-input handling, Scott Q2)', () => {
  const out = buildFormIntakeSummary({ goal: 'G' });
  assert.match(out, /submitted via the design form/i);
  assert.match(out, /no conversational follow-up ran/i);
  // Counter-example: fails if the header is dropped — the Architect would then
  // treat form answers as if they'd been pressure-tested by the concrete-test
  // follow-up, which for a form they never were.
});

test('whitespace-only fields are treated as blank (trim), not as content', () => {
  const out = buildFormIntakeSummary({ goal: '  Real goal  ', mastery: '   ' });
  assert.ok(out.includes('a. Goal — Real goal'), 'goal is trimmed');
  assert.ok(out.includes("c. Standard-of-mastery inputs — Didn't surface."), 'whitespace mastery → didn\'t surface');
  // Counter-example: fails if a "   " answer counts as provided — it would push a
  // blank into the summary and omit the gap from f.
});

test('non-string / missing input is tolerated (defensive, no throw)', () => {
  const out = buildFormIntakeSummary({ goal: 'G', mastery: 12345, timeline: null });
  assert.ok(out.includes("c. Standard-of-mastery inputs — Didn't surface."));
  assert.ok(out.includes('d. Timeline and cadence — No timeline pressure.'));
  // buildFormIntakeSummary(undefined) must also not throw (default arg = {}).
  assert.doesNotThrow(() => buildFormIntakeSummary());
});
