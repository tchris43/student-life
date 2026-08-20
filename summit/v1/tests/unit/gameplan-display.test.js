// Tests for lib/gameplan-display.js — the learner-facing plan (#288 item 3).
//
// The load-bearing property is that the DISPLAY CANNOT DISAGREE WITH THE PLAN. The
// learner confirms what they are shown; if the render drifts from the gameplan, they
// approve something other than what gets committed, and nothing downstream would
// ever notice. Every derivation below is read straight from the gameplan.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { renderPlan, humanList, unitLabel } = require('../../lib/gameplan-display.js');

function plan(overrides = {}) {
  return {
    decomposition: [
      { unit_id: 'u1', label: 'reversal of reputation', leaves: [{ leaf_key: 'lf_a', label: 'a symbol of flesh' }] },
      { unit_id: 'u2', label: 'the trust question', leaves: [{ leaf_key: 'lf_b', label: 'the king who chose' }] },
      { unit_id: 'u3', label: 'the sign of deliverance', leaves: [] },
    ],
    curriculum: [
      { session_index: 1, units: ['u1'] },
      { session_index: 2, units: ['u2'] },
    ],
    ...overrides,
  };
}

// --- the headline, in Scott's words ------------------------------------------------

test('the headline is Scott\'s sentence', () => {
  // Tone approved verbatim by Taylor 2026-08-20, from #288:
  // "here's your plan: covering X, Y; skipping Z (you showed you know it)"
  const r = renderPlan(plan({ dropped_units: [{ unit_id: 'u3', reason: 'named it unprompted' }] }));
  assert.strictEqual(
    r.headline,
    "Here's your plan: covering reversal of reputation and the trust question; "
    + 'skipping the sign of deliverance (you showed you know it).',
  );
});

test('with nothing dropped, the skipping clause is absent entirely', () => {
  // Counter-example: emitting "skipping nothing", which invites the learner to hunt
  // for a curation decision that was never made.
  const r = renderPlan(plan());
  assert.ok(!/skipping/.test(r.headline), r.headline);
  assert.ok(r.headline.startsWith("Here's your plan: covering"));
});

test('a long plan stops naming and starts counting', () => {
  const units = Array.from({ length: 9 }, (_, i) => ({ unit_id: `u${i}`, label: `topic ${i}` }));
  const r = renderPlan({
    decomposition: units,
    curriculum: [{ session_index: 1, units: units.map((u) => u.unit_id) }],
  });
  assert.ok(/and 5 more/.test(r.headline), r.headline);
});

test('an empty plan says so instead of pretending', () => {
  assert.strictEqual(renderPlan({}).headline, 'This plan is still being put together.');
  assert.strictEqual(renderPlan(null).headline, 'This plan is still being put together.');
});

test('an all-dropped plan reads as a problem, not as a normal plan', () => {
  // Rare, and the learner has to SEE it to push back. Counter-example: rendering
  // "covering ; skipping everything" as though it were a working plan.
  const r = renderPlan(plan({
    curriculum: [],
    dropped_units: [{ unit_id: 'u1', reason: 'knows it' }],
  }));
  assert.ok(/Nothing is scheduled yet/.test(r.headline), r.headline);
});

// --- covering is read from the CURRICULUM ------------------------------------------

test('covering comes from the curriculum, not from the decomposition', () => {
  // THE drift guard. A unit carved but never scheduled is not being covered,
  // whether or not anyone remembered to list it under dropped_units. Counter-example:
  // deriving covering as "decomposition minus dropped_units", which would promise
  // the learner a topic that is not on the schedule.
  const r = renderPlan(plan());   // u3 is carved, scheduled nowhere, and NOT in dropped_units
  assert.deepStrictEqual(r.covering.map((c) => c.unit_id), ['u1', 'u2']);
  assert.ok(!r.headline.includes('sign of deliverance'));
});

test('each covered unit carries the session it lands in', () => {
  const r = renderPlan(plan());
  assert.deepStrictEqual(r.covering.map((c) => c.session_index), [1, 2]);
  assert.deepStrictEqual(r.sessions, [
    { session_index: 1, units: ['reversal of reputation'] },
    { session_index: 2, units: ['the trust question'] },
  ]);
});

test('a scheduled unit missing from the decomposition still shows, by id', () => {
  // Never silently drop something the curriculum committed to teaching.
  const r = renderPlan(plan({ curriculum: [{ session_index: 1, units: ['u_GHOST'] }] }));
  assert.deepStrictEqual(r.covering.map((c) => c.label), ['u_GHOST']);
});

// --- drops -------------------------------------------------------------------------

test('a drop is named with its reason', () => {
  const r = renderPlan(plan({ dropped_units: [{ unit_id: 'u3', reason: 'named it unprompted' }] }));
  assert.deepStrictEqual(r.skipping, [{
    unit_id: 'u3', label: 'the sign of deliverance', reason: 'named it unprompted',
  }]);
});

test('a drop with no reason renders visibly, not hidden', () => {
  // An unreviewable drop should LOOK wrong rather than look tidy. Counter-example:
  // filtering out reasonless drops, which quietly removes the learner's chance to
  // ask for the topic back.
  const r = renderPlan(plan({ dropped_units: [{ unit_id: 'u3' }] }));
  assert.strictEqual(r.skipping.length, 1);
  assert.strictEqual(r.skipping[0].reason, null);
});

test('dropped CARDS are surfaced separately from dropped units', () => {
  // A learner fine with skipping a topic may still want one fact kept; burying
  // cards inside the unit list makes that uncorrectable.
  const r = renderPlan(plan({
    dropped_leaf_keys: [{ leaf_key: 'lf_a', unit_id: 'u1', reason: 'already solid' }],
  }));
  assert.deepStrictEqual(r.skippedCards, [{
    leaf_key: 'lf_a', label: 'a symbol of flesh', reason: 'already solid',
  }]);
  assert.strictEqual(r.skipping.length, 0, 'a dropped card is not a dropped unit');
});

// --- unmet flags -------------------------------------------------------------------

test('an unmet re-carve flag is shown to the learner', () => {
  // The worst failure in this loop is a correction that vanishes silently, leaving
  // the learner to assume it was handled. Counter-example: rendering only the plan
  // and letting unmet flags live in the logs.
  const r = renderPlan(plan({
    recarve_flags: [{ missing: 'the bit about Sennacherib', note: 'this passage never covers it' }],
  }));
  assert.deepStrictEqual(r.unmetFlags, [{
    missing: 'the bit about Sennacherib', note: 'this passage never covers it',
  }]);
});

test('a blank flag is not rendered', () => {
  const r = renderPlan(plan({ recarve_flags: [{ missing: '   ' }, null] }));
  assert.deepStrictEqual(r.unmetFlags, []);
});

// --- shape + robustness --------------------------------------------------------------

test('the output is structured, never a prose blob', () => {
  // The frontend owns layout; a server emitting finished HTML or markdown would put
  // copy changes behind a deploy.
  const r = renderPlan(plan());
  for (const key of ['covering', 'skipping', 'skippedCards', 'sessions', 'unmetFlags']) {
    assert.ok(Array.isArray(r[key]), `${key} is an array`);
  }
  assert.strictEqual(typeof r.headline, 'string');
});

test('garbage in every field degrades instead of throwing', () => {
  // This renders on the learner's screen mid-design; an exception here is a blank
  // page at the moment they are asked to confirm.
  for (const bad of [{}, { decomposition: 'x', curriculum: 7 }, { dropped_units: 'no' }, []]) {
    assert.doesNotThrow(() => renderPlan(bad), JSON.stringify(bad));
  }
});

test('counts agree with the lists they summarize', () => {
  const r = renderPlan(plan({ dropped_units: [{ unit_id: 'u3', reason: 'r' }] }));
  assert.strictEqual(r.coveringCount, r.covering.length);
  assert.strictEqual(r.skippingCount, r.skipping.length);
  assert.strictEqual(r.sessionCount, r.sessions.length);
});

// --- helpers --------------------------------------------------------------------------

test('humanList writes lists the way a person does', () => {
  assert.strictEqual(humanList(['a']), 'a');
  assert.strictEqual(humanList(['a', 'b']), 'a and b');
  assert.strictEqual(humanList(['a', 'b', 'c']), 'a, b and c');
  assert.strictEqual(humanList([]), '');
});

test('unitLabel prefers the human name and falls back to the key last', () => {
  assert.strictEqual(unitLabel({ unit_id: 'u1', label: 'nice name' }), 'nice name');
  assert.strictEqual(unitLabel({ unit_id: 'u1', canonical_branch: { label: 'branch name' } }), 'branch name');
  assert.strictEqual(unitLabel({ unit_id: 'u1' }), 'u1');
  assert.strictEqual(unitLabel({ unit_id: 'u1', label: '   ' }), 'u1', 'blank is not a name');
});
