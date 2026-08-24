// Tests for lib/plan-overrides.js — the learner's edits to a proposed plan (#315).
//
// The load-bearing property here is CONTAINMENT: a learner's cut changes what THIS
// session drills and nothing else. Scott's constraint, verbatim from #315: "Do NOT
// write back into projects.master_decomposition (shared across every session of the
// project — one learner's cut must not change the plan for everyone)."
//
// The second load-bearing property is that a movement-cut cannot silently orphan its
// dependents. That one CANNOT be delegated to the gameplan validator: marking a unit
// status:'skipped' makes it orphan-exempt AND dependency-satisfying
// (lib/master-gameplan-schema.js:118-131), so a plan whose u4 depends on a cut u3
// validates clean. The guard has to live here.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  dependentsOf,
  cascadeFor,
  applyOverrides,
  EMPTY_OVERRIDES,
} = require('../../lib/plan-overrides.js');
const { UNTAUGHT_MARKS, MASTERY_MARKS } = require('../../lib/master-gameplan-schema.js');

// Scott's Isaiah 44 shape, reduced: 5 movements, u4 depends on u3+u1, u5 on u2+u4.
function decomposition() {
  return [
    {
      unit_id: 'u1',
      label: 'Movement 1 — Yet Now Reversal',
      depends_on: [],
      leaves: [
        { leaf_key: 'lf_1a', label: 'The endearing name given beside Jacob in 44:2', canonical_text: 'Jesurun (Jeshurun)' },
        { leaf_key: 'lf_1b', label: 'Meaning of Jesurun', canonical_text: 'the upright one' },
      ],
    },
    { unit_id: 'u2', label: 'Movement 2 — First and Last', depends_on: [], leaves: [{ leaf_key: 'lf_2a', label: 'cue two', canonical_text: 'kernel two' }] },
    { unit_id: 'u3', label: 'Movement 3 — The Witness', depends_on: [], leaves: [{ leaf_key: 'lf_3a', label: 'cue three', canonical_text: 'kernel three' }] },
    { unit_id: 'u4', label: 'Movement 4 — The Idol Maker', depends_on: ['u3', 'u1'], leaves: [] },
    { unit_id: 'u5', label: 'Movement 5 — Redeemed', depends_on: ['u2', 'u4'], leaves: [] },
  ];
}

function gameplan(extra = {}) {
  return {
    decomposition: decomposition(),
    curriculum: [
      { session_index: 1, units: ['u1', 'u2', 'u3'] },
      { session_index: 2, units: ['u4', 'u5'] },
    ],
    dropped_leaf_keys: [{ leaf_key: 'lf_2a', unit_id: 'u2', reason: 'named it unprompted' }],
    ...extra,
  };
}

// --- the dependency graph ----------------------------------------------------------

test('dependentsOf finds the DIRECT dependents of a unit', () => {
  assert.deepStrictEqual(dependentsOf('u3', decomposition()), ['u4']);
  assert.deepStrictEqual(dependentsOf('u2', decomposition()), ['u5']);
});

test('dependentsOf on a unit nobody depends on is empty — this is the free cut', () => {
  assert.deepStrictEqual(dependentsOf('u5', decomposition()), []);
});

test('cascadeFor is TRANSITIVE — cutting u3 takes u4, and u4 takes u5', () => {
  // Counter-example: an implementation that only walks one level returns ['u4'] and
  // leaves u5 depending on a unit that is no longer taught. That is exactly the
  // silent orphan Scott said not to ship.
  assert.deepStrictEqual(cascadeFor('u3', decomposition()).sort(), ['u3', 'u4', 'u5']);
});

test('cascadeFor includes the cut unit itself, so the caller has one list to apply', () => {
  assert.deepStrictEqual(cascadeFor('u5', decomposition()), ['u5']);
});

test('cascadeFor terminates on a dependency cycle instead of hanging', () => {
  // A cycle is schema-invalid, but a hand-edited or legacy gameplan can carry one and
  // an infinite walk here would hang the request rather than render a plan.
  const cyclic = [
    { unit_id: 'a', depends_on: ['b'], leaves: [] },
    { unit_id: 'b', depends_on: ['a'], leaves: [] },
  ];
  assert.deepStrictEqual(cascadeFor('a', cyclic).sort(), ['a', 'b']);
});

test('cascadeFor on an unknown unit_id returns just that id, no throw', () => {
  assert.deepStrictEqual(cascadeFor('nope', decomposition()), ['nope']);
});

// --- applying the overrides --------------------------------------------------------

test('no overrides leaves the gameplan deep-equal to what came in', () => {
  const before = gameplan();
  const after = applyOverrides(before, EMPTY_OVERRIDES);
  assert.deepStrictEqual(after, before);
});

test('applyOverrides never mutates the gameplan it was handed', () => {
  // This is the containment property in its cheapest form. The caller reads the stored
  // master_decomposition into the draft before rendering; a mutating implementation
  // would edit the object that read produced and could hand it onward to a writer.
  const before = gameplan();
  const snapshot = JSON.parse(JSON.stringify(before));
  applyOverrides(before, { suppressedLeafKeys: ['lf_1a'], cutUnitIds: ['u3'], restoredLeafKeys: [] });
  assert.deepStrictEqual(before, snapshot, 'input gameplan was mutated');
});

test('a suppressed card lands in dropped_leaf_keys tagged source:learner', () => {
  // The source tag is what preserves Scott's QA read: he needs to tell his own
  // curation apart from the learner's after the fact.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: ['lf_1a'], cutUnitIds: [], restoredLeafKeys: [],
  });
  const entry = after.dropped_leaf_keys.find((d) => d.leaf_key === 'lf_1a');
  assert.ok(entry, 'suppressed leaf is in dropped_leaf_keys');
  assert.strictEqual(entry.source, 'learner');
  assert.strictEqual(entry.unit_id, 'u1');
});

test("the Architect's own drops keep their reason and get NO learner source tag", () => {
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: ['lf_1a'], cutUnitIds: [], restoredLeafKeys: [],
  });
  const architectDrop = after.dropped_leaf_keys.find((d) => d.leaf_key === 'lf_2a');
  assert.strictEqual(architectDrop.reason, 'named it unprompted');
  assert.notStrictEqual(architectDrop.source, 'learner');
});

test('a restored card is REMOVED from dropped_leaf_keys', () => {
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: [], restoredLeafKeys: ['lf_2a'],
  });
  assert.strictEqual(after.dropped_leaf_keys.find((d) => d.leaf_key === 'lf_2a'), undefined);
});

test('restore beats suppress when a key is somehow in both lists', () => {
  // Ordering/tie-break seam. The learner's last action is the restore in the only way
  // this state is reachable through the UI, and the safe direction is KEEPING a card:
  // a card that should have gone gets drilled, rather than one they asked for vanishing.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: ['lf_2a'], cutUnitIds: [], restoredLeafKeys: ['lf_2a'],
  });
  assert.strictEqual(after.dropped_leaf_keys.find((d) => d.leaf_key === 'lf_2a'), undefined);
});

test('a cut movement leaves the curriculum entirely', () => {
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: ['u3', 'u4', 'u5'], restoredLeafKeys: [],
  });
  const taught = after.curriculum.flatMap((s) => s.units);
  assert.deepStrictEqual(taught, ['u1', 'u2']);
});

test("a cut movement is marked untaught so the orphan check exempts it", () => {
  // Not cosmetic: without a mark, checkDependencyCompleteness raises orphan_unit for
  // every cut unit and approve rejects the plan the learner just edited.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: ['u3', 'u4', 'u5'], restoredLeafKeys: [],
  });
  const u3 = after.decomposition.find((u) => u.unit_id === 'u3');
  assert.ok(UNTAUGHT_MARKS.has(u3.status), 'a cut unit must carry an untaught mark');
});

test("a cut movement is 'not_covered' — NEVER a mastery mark (Taylor 2026-08-24)", () => {
  // The whole point of the separate value. 'skipped' asserts the diagnostic proved the
  // learner owns the material; a learner saying "don't teach me this" asserts nothing
  // about what they know. Counter-example: write 'skipped' here and this goes red while
  // every other test in this file stays green — which is exactly how the conflation
  // would have shipped.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: ['u3'], restoredLeafKeys: [],
  });
  const u3 = after.decomposition.find((u) => u.unit_id === 'u3');
  assert.strictEqual(u3.status, 'not_covered');
  assert.ok(!MASTERY_MARKS.has(u3.status), 'a learner cut must never read as mastery');
});

test("the Architect's own elected-skip mark is NOT overwritten by a learner cut", () => {
  // A unit the diagnostic verified, which the learner then also cuts. The mastery
  // evidence is real and must survive — the cut changes coverage, not the record.
  const g = gameplan();
  g.decomposition.find((u) => u.unit_id === 'u3').status = 'verified';
  const after = applyOverrides(g, {
    suppressedLeafKeys: [], cutUnitIds: ['u3'], restoredLeafKeys: [],
  });
  const u3 = after.decomposition.find((u) => u.unit_id === 'u3');
  assert.strictEqual(u3.status, 'verified');
  assert.ok(!after.curriculum.flatMap((s) => s.units).includes('u3'), 'still cut');
});

test("a 'not_covered' unit still validates as a promotable master", () => {
  // The new enum value has to be legal in the LIVE propose_curriculum schema, or approve
  // 409s on every plan a learner edited.
  const { validateMaster } = require('../../lib/master-gameplan-schema.js');
  const master = {
    scope: 'Isaiah 44',
    standard_of_mastery: { target: 'can reproduce the reversal unprompted' },
    decomposed_source_material: 'prose',
    ...gameplan(),
  };
  const after = applyOverrides(master, {
    suppressedLeafKeys: [], cutUnitIds: cascadeFor('u3', decomposition()), restoredLeafKeys: [],
  });
  const v = validateMaster(after);
  assert.strictEqual(v.valid, true, JSON.stringify(v.errors));
});

test('restoring a card CLEARS the not_covered mark, it does not just re-schedule', () => {
  // A unit back in the curriculum but still marked untaught would be orphan-exempt for
  // no reason, and would read to the Architect as material it need not cover.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: ['u3'], restoredLeafKeys: ['lf_3a'],
  });
  const u3 = after.decomposition.find((u) => u.unit_id === 'u3');
  assert.ok(!UNTAUGHT_MARKS.has(u3.status));
});

test('a session emptied by cuts is dropped, not left as an empty session', () => {
  // Counter-example: keeping { session_index: 2, units: [] } renders as a session that
  // teaches nothing and would be scheduled as a real rung.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: ['u4', 'u5'], restoredLeafKeys: [],
  });
  assert.strictEqual(after.curriculum.length, 1);
  assert.strictEqual(after.curriculum[0].session_index, 1);
});

test('cutting every movement yields an empty curriculum rather than throwing', () => {
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: ['u1', 'u2', 'u3', 'u4', 'u5'], restoredLeafKeys: [],
  });
  assert.deepStrictEqual(after.curriculum, []);
});

test('an override naming a key that no longer exists is discarded, not an error', () => {
  // The re-propose case: the Architect re-runs and the old leaf_key is gone. Per the
  // spec, stale keys are silently discarded so a re-propose cannot dead-end the screen.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: ['lf_gone'], cutUnitIds: ['u_gone'], restoredLeafKeys: ['lf_never'],
  });
  assert.strictEqual(after.dropped_leaf_keys.find((d) => d.leaf_key === 'lf_gone'), undefined);
  assert.strictEqual(after.curriculum.flatMap((s) => s.units).length, 5);
});

test('applyOverrides tolerates a gameplan with no decomposition at all', () => {
  // The live pre-merge state (lib/master-gameplan-schema.js:60 forbids the Architect
  // from emitting decomposition), so this is the common shape, not an edge case.
  const bare = { curriculum: [{ session_index: 1, units: ['u1'] }] };
  const after = applyOverrides(bare, { suppressedLeafKeys: ['lf_1a'], cutUnitIds: [], restoredLeafKeys: [] });
  assert.ok(Array.isArray(after.dropped_leaf_keys));
});

// --- CONTRACT: the surfaces #315 changed, pinned for the next edit ---------------------
//
// Written per CLAUDE.md § "Contract-test the changed surface". Each assertion below is
// an assumption a CONSUMER makes, converted straight from the blast-radius pass.

const { renderPlan } = require('../../lib/gameplan-display.js');

test('CONTRACT: applyOverrides output still validates as a promotable master', () => {
  // The consumer is POST /curriculum/approve, which applies overrides and then runs
  // validateMasterForPromotion on the result. If a cut left the shape invalid — an
  // empty units array, a dangling curriculum entry — approve would 409 on a plan the
  // learner legitimately edited, and the learner could never start the project.
  const { validateMaster } = require('../../lib/master-gameplan-schema.js');
  const master = {
    scope: 'Isaiah 44',
    standard_of_mastery: { target: 'can reproduce the reversal unprompted' },
    decomposed_source_material: 'prose',
    ...gameplan(),
  };
  const after = applyOverrides(master, {
    suppressedLeafKeys: ['lf_1a'], cutUnitIds: cascadeFor('u3', decomposition()), restoredLeafKeys: [],
  });
  const v = validateMaster(after);
  assert.strictEqual(v.valid, true, JSON.stringify(v.errors));
});

test('CONTRACT: a card the learner cut is invisible to the fluency word bank', () => {
  // The consumer is db.writeCanonicalFluencyNodes, which is handed
  // merged.dropped_leaf_keys at approve and drops those nodes from the drill deck.
  // It matches on leaf_key alone, so a learner drop MUST carry a real leaf_key —
  // a suppression stored under any other shape would leave the card in the deck.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: ['lf_1a'], cutUnitIds: [], restoredLeafKeys: [],
  });
  const keys = after.dropped_leaf_keys.map((d) => d.leaf_key);
  assert.ok(keys.includes('lf_1a'));
});

test('CONTRACT: renderPlan never shows a card that applyOverrides dropped', () => {
  // The two halves have to agree or the learner approves a plan that differs from the
  // one that gets committed — the exact failure gameplan-display was built to prevent.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: ['lf_1a'], cutUnitIds: [], restoredLeafKeys: [],
  });
  const shown = renderPlan(after).movements.flatMap((m) => m.cards.map((c) => c.leaf_key));
  assert.ok(!shown.includes('lf_1a'));
});

test('CONTRACT: renderPlan shows no movement that applyOverrides cut', () => {
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: cascadeFor('u3', decomposition()), restoredLeafKeys: [],
  });
  const shown = renderPlan(after).movements.map((m) => m.unit_id);
  assert.deepStrictEqual(shown.sort(), ['u1', 'u2']);
});

// --- fixes from the intent-check pass on this diff (2026-08-24) ------------------------

test("a cut movement's cards are DROPPED too, not just left on an unscheduled unit", () => {
  // db.writeCanonicalFluencyNodes walks every unit in the decomposition and filters only
  // on dropped_leaf_keys — it never reads `status`. Without this the learner cuts a
  // movement and then drills its cards anyway.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: ['u3'], restoredLeafKeys: [],
  });
  const keys = after.dropped_leaf_keys.map((d) => d.leaf_key);
  assert.ok(keys.includes('lf_3a'), 'the cut movement\'s leaf must be dropped');
  const entry = after.dropped_leaf_keys.find((d) => d.leaf_key === 'lf_3a');
  assert.strictEqual(entry.source, 'learner');
});

test('cutting a movement does NOT disturb another movement\'s cards', () => {
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: ['u3'], restoredLeafKeys: [],
  });
  const keys = after.dropped_leaf_keys.map((d) => d.leaf_key);
  assert.ok(!keys.includes('lf_1a'));
  assert.ok(!keys.includes('lf_1b'));
});

test('restoring a card UN-CUTS its movement, so the card has somewhere to live', () => {
  // Otherwise the card is neither dropped nor scheduled: it renders nowhere and is
  // never drilled, and the learner has no way to tell the restore did nothing.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: ['u3'], restoredLeafKeys: ['lf_3a'],
  });
  assert.ok(after.curriculum.flatMap((s) => s.units).includes('u3'));
  const u3 = after.decomposition.find((u) => u.unit_id === 'u3');
  assert.notStrictEqual(u3.status, 'skipped');
  assert.strictEqual(after.dropped_leaf_keys.find((d) => d.leaf_key === 'lf_3a'), undefined);
});

test('un-cutting one movement leaves the REST of the cascade cut', () => {
  // Restoring a card is not an undo of the whole cascade — only of the movement that
  // owns the card. u4/u5 stay cut because nothing asked for them back.
  const after = applyOverrides(gameplan(), {
    suppressedLeafKeys: [], cutUnitIds: ['u3', 'u4', 'u5'], restoredLeafKeys: ['lf_3a'],
  });
  const taught = after.curriculum.flatMap((s) => s.units);
  assert.ok(taught.includes('u3'));
  assert.ok(!taught.includes('u4'));
  assert.ok(!taught.includes('u5'));
});
