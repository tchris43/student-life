// Tests for the Architect CURATION fields (#288 items 1-2).
//
// Scott's frame: the Decomposer generates the ceiling and never drops; the
// Architect curates down to THIS learner. Two things have to be true for that to
// be safe — a master with NO curation must stay valid (most masters, forever), and
// a leaf the Architect dropped must actually stop being drilled.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const schema = require('../../schemas/master_gameplan.json');
const masterGameplanSchema = require('../../lib/master-gameplan-schema.js');

// --- item 1: the schema ACCEPTS but never REQUIRES ------------------------------

test('the curation fields exist on the schema', () => {
  assert.ok(schema.properties.dropped_units, 'dropped_units is declared');
  assert.ok(schema.properties.dropped_leaf_keys, 'dropped_leaf_keys is declared');
});

test('neither curation field is required', () => {
  // Scott: "do NOT hard-reject when absent (no diagnostic -> no drops)". This is
  // THE tolerance guarantee — counter-example: adding either to `required`, which
  // would invalidate every master ever carved and every learner with no diagnostic.
  assert.ok(!schema.required.includes('dropped_units'));
  assert.ok(!schema.required.includes('dropped_leaf_keys'));
});

test('a drop must carry a reason', () => {
  // A drop with no stated reason cannot be reviewed at the confirm loop, or
  // overridden, or rendered on the professor gap-map. Counter-example: making
  // `reason` optional "to be tolerant" — tolerance belongs on the ARRAY, not on
  // the contents of a drop that was actually made.
  assert.deepStrictEqual(schema.properties.dropped_units.items.required, ['unit_id', 'reason']);
  assert.ok(schema.properties.dropped_leaf_keys.items.required.includes('reason'));
});

test('a master with no curation at all still validates', () => {
  // The live case: every master carved before the curator prompt ships.
  const master = minimalMaster();
  const v = masterGameplanSchema.validateMasterForPromotion(master);
  assert.strictEqual(v.valid, true, `expected valid, got ${JSON.stringify(v.errors)}`);
});

test('a master WITH curation validates too', () => {
  const master = minimalMaster();
  master.dropped_units = [{ unit_id: 'u_known', reason: 'probe showed command of it' }];
  master.dropped_leaf_keys = [{ leaf_key: 'lf_b', unit_id: 'u1', reason: 'named it unprompted' }];
  const v = masterGameplanSchema.validateMasterForPromotion(master);
  assert.strictEqual(v.valid, true, `expected valid, got ${JSON.stringify(v.errors)}`);
});

// --- item 2: dropped leaves stop being drilled -----------------------------------
//
// writeCanonicalFluencyNodes needs Supabase, so the filter is tested through the
// pure predicate it is built from plus a direct shape check. The integration path
// is covered by the existing word-bank db tests.

const { isLeafKept } = require('../../lib/leaf-triage.js');

// Mirrors the filter in db.writeCanonicalFluencyNodes. Kept in step with it by the
// shape test below, which fails if the production expression changes form.
function keptLeaves(leaves, droppedLeafKeys) {
  const droppedKeys = new Set(
    (Array.isArray(droppedLeafKeys) ? droppedLeafKeys : [])
      .map((d) => (typeof d === 'string' ? d : (d && d.leaf_key)))
      .filter((k) => typeof k === 'string' && k),
  );
  return leaves.filter((l) => isLeafKept(l) && !droppedKeys.has(l && l.leaf_key));
}

const LEAVES = [
  { leaf_key: 'lf_a' },
  { leaf_key: 'lf_b' },
  { leaf_key: 'lf_c' },
];

test('a dropped leaf does not become a drillable node', () => {
  // The failure Scott named: curation lands in the curriculum, the drill keeps
  // serving the dropped cards, and the learner is told "skipping Z" then drilled on Z.
  const kept = keptLeaves(LEAVES, [{ leaf_key: 'lf_b', unit_id: 'u1', reason: 'knows it' }]);
  assert.deepStrictEqual(kept.map((l) => l.leaf_key), ['lf_a', 'lf_c']);
});

test('no curation means nothing is dropped', () => {
  // Counter-example: treating an absent/empty list as "drop everything", which
  // would empty the word bank for every pre-curator master.
  for (const empty of [undefined, null, [], 'nonsense', {}]) {
    assert.strictEqual(keptLeaves(LEAVES, empty).length, 3, `empty case: ${JSON.stringify(empty)}`);
  }
});

test('a bare string list is honored too', () => {
  // Tolerant of the obvious future shape. Silently ignoring it would drop the
  // curation without a word — the same silent class as the flag-spelling bug.
  assert.deepStrictEqual(keptLeaves(LEAVES, ['lf_a']).map((l) => l.leaf_key), ['lf_b', 'lf_c']);
});

test('a dropped key that matches nothing is harmless', () => {
  assert.strictEqual(keptLeaves(LEAVES, [{ leaf_key: 'lf_ZZZ', reason: 'x' }]).length, 3);
});

test('curation and leaf triage compose — either one alone excludes', () => {
  // They answer different questions: triage asks "is this worth drilling at all",
  // curation asks "does THIS learner still need it". A leaf can be perfectly good
  // and still dropped. Counter-example: replacing one filter with the other.
  const leaves = [
    { leaf_key: 'lf_a' },
    { leaf_key: 'lf_b', triage: { status: 'reject' } },
    { leaf_key: 'lf_c' },
  ];
  const kept = keptLeaves(leaves, [{ leaf_key: 'lf_c', reason: 'knows it' }]);
  assert.deepStrictEqual(kept.map((l) => l.leaf_key), ['lf_a']);
});

test('the production filter still has the shape this file mirrors', () => {
  // Guards the copy above from silently drifting out of step with db.js.
  const fs = require('node:fs');
  const path = require('node:path');
  const db = fs.readFileSync(path.join(__dirname, '..', '..', 'db.js'), 'utf8');
  assert.ok(
    db.includes('isLeafKept(l) && !droppedKeys.has(l && l.leaf_key)'),
    'db.writeCanonicalFluencyNodes must still filter on BOTH triage and curation',
  );
  assert.ok(db.includes('droppedLeafKeys = []'), 'and must still default to no curation');
});

// --- helper -----------------------------------------------------------------------

function minimalMaster() {
  // Shaped against schemas/master_gameplan.json's ACTUAL required set — the first
  // draft of this fixture was missing depends_on / session_index / units and a
  // structured standard_of_mastery, and failed for those reasons rather than for
  // anything to do with curation.
  return {
    scope: 'a test scope',
    standard_of_mastery: {
      target: 'the learner can do the thing',
      mastery_unit: 'the principle',
      done_looks_like: 'they produce it unaided',
      depth: 'working',
    },
    decomposed_source_material: 'some prose about the source',
    decomposition: [{
      unit_id: 'u1',
      label: 'unit one',
      depends_on: [],
      teaching_text: 'text that teaches unit one well enough to be non-empty',
      canonical_branch: { label: 'unit one', canonical_text: 'the kernel' },
      leaves: [
        { leaf_key: 'lf_a', label: 'cue a', canonical_text: 'answer a', kind: 'recall' },
        { leaf_key: 'lf_b', label: 'cue b', canonical_text: 'answer b', kind: 'recall' },
      ],
    }],
    curriculum: [{ session_index: 1, units: ['u1'] }],
  };
}
