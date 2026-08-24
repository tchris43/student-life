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

// --- #315: the plan GROUPED BY MOVEMENT, cards as cue -> kernel ------------------------
//
// Scott's wrong-vs-right, verbatim from #315:
//   Wrong — "one 'Session 1 — covering u1_yet_now_spirit_on_seed, u2_first_and_last…
//            and 1 more' line that leaks raw unit_ids"
//   Right — "'MOVEMENT 1: Yet Now Reversal' as a header, then its cards as cue -> kernel"

function isaiah(extra = {}) {
  return {
    decomposition: [
      {
        unit_id: 'u1_yet_now',
        label: 'Movement 1 — Yet Now Reversal',
        depends_on: [],
        leaves: [
          { leaf_key: 'lf_1a', label: 'The endearing name given beside Jacob in 44:2', canonical_text: 'Jesurun (Jeshurun)' },
          { leaf_key: 'lf_1b', label: 'Meaning of Jesurun', canonical_text: 'the upright one' },
        ],
      },
      {
        unit_id: 'u2_first_last',
        label: 'Movement 2 — First and Last',
        depends_on: ['u1_yet_now'],
        leaves: [{ leaf_key: 'lf_2a', label: 'cue two', canonical_text: 'kernel two' }],
      },
    ],
    curriculum: [{ session_index: 1, units: ['u1_yet_now', 'u2_first_last'] }],
    ...extra,
  };
}

test('movements carry the human title, never the raw unit_id', () => {
  const r = renderPlan(isaiah());
  assert.deepStrictEqual(
    r.movements.map((m) => m.label),
    ['Movement 1 — Yet Now Reversal', 'Movement 2 — First and Last'],
  );
});

test('each kept card renders as cue -> kernel', () => {
  // Scott's example pair. label is the cue, canonical_text is the kernel.
  const r = renderPlan(isaiah());
  assert.deepStrictEqual(r.movements[0].cards[0], {
    leaf_key: 'lf_1a',
    cue: 'The endearing name given beside Jacob in 44:2',
    kernel: 'Jesurun (Jeshurun)',
  });
});

test('a DROPPED card does not appear among a movement\'s cards', () => {
  // Counter-example: a render that lists every leaf shows the learner cards that were
  // curated away as though they were being taught.
  const r = renderPlan(isaiah({ dropped_leaf_keys: [{ leaf_key: 'lf_1b', unit_id: 'u1_yet_now', reason: 'already solid' }] }));
  assert.deepStrictEqual(r.movements[0].cards.map((c) => c.leaf_key), ['lf_1a']);
});

test('movements are limited to what the curriculum actually teaches', () => {
  // A carved-but-unscheduled unit is not part of this plan, same rule `covering` uses.
  const g = isaiah();
  g.curriculum = [{ session_index: 1, units: ['u1_yet_now'] }];
  const r = renderPlan(g);
  assert.deepStrictEqual(r.movements.map((m) => m.unit_id), ['u1_yet_now']);
});

test('each movement reports its DEPENDENTS, so a cut can be guarded on screen', () => {
  const r = renderPlan(isaiah());
  assert.deepStrictEqual(r.movements[0].dependents, [
    { unit_id: 'u2_first_last', label: 'Movement 2 — First and Last' },
  ]);
  assert.deepStrictEqual(r.movements[1].dependents, []);
});

test('dependents are TRANSITIVE and always carry a label', () => {
  // The server cascades transitively, so a direct-only list would name one movement in
  // the confirm dialog and then quietly take two. And a dependent that this session does
  // not teach still has to be NAMED — printing its unit_id is the leak #315 is about.
  const g = isaiah();
  g.decomposition.push({ unit_id: 'u3_witness', label: 'Movement 3 — The Witness', depends_on: ['u2_first_last'], leaves: [] });
  g.curriculum = [{ session_index: 1, units: ['u1_yet_now', 'u2_first_last', 'u3_witness'] }];
  const r = renderPlan(g);
  assert.deepStrictEqual(r.movements[0].dependents.map((d) => d.unit_id), ['u2_first_last', 'u3_witness']);
  assert.ok(r.movements[0].dependents.every((d) => d.label && !d.label.startsWith('u')));
});

test('the restorable set is every dropped card, with its cue, kernel and movement', () => {
  const r = renderPlan(isaiah({ dropped_leaf_keys: [{ leaf_key: 'lf_1b', unit_id: 'u1_yet_now', reason: 'already solid' }] }));
  assert.deepStrictEqual(r.restorable, [{
    leaf_key: 'lf_1b',
    cue: 'Meaning of Jesurun',
    kernel: 'the upright one',
    unit_id: 'u1_yet_now',
    unit_label: 'Movement 1 — Yet Now Reversal',
  }]);
});

test('with no decomposition merged in, movements is empty rather than a wall of unit_ids', () => {
  // The live pre-merge shape: the Architect is forbidden to emit `decomposition`
  // (master-gameplan-schema.js:60), so an unmerged draft has labels for nothing. An
  // empty list lets the screen fail soft; a list of raw ids is the bug Scott reported.
  const r = renderPlan({ curriculum: [{ session_index: 1, units: ['u1_yet_now'] }] });
  assert.deepStrictEqual(r.movements, []);
});

test('skippedCards is STILL emitted — Scott reads it for QA, the learner just is not shown it', () => {
  // #315: "KEEP the architect emitting them — Scott uses them for QA — just stop
  // rendering them to the learner." The drop is a frontend decision, not a data one.
  const r = renderPlan(isaiah({ dropped_leaf_keys: [{ leaf_key: 'lf_1b', unit_id: 'u1_yet_now', reason: 'already solid' }] }));
  assert.strictEqual(r.skippedCards.length, 1);
});
