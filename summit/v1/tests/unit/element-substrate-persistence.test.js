// Contract test — the element substrate SURVIVES persistence (#276 item 2).
//
// Item 2 is a verification, not a build: "confirm scoring_path/scoring_n survive on
// the persisted decomposition and no validation strips unknown node fields." The
// verification passes today. This file is what stops it from quietly stopping to.
//
// WHY IT NEEDS PINNING AT ALL. The substrate is carried, never re-derived — the
// Decomposer authors it once and every downstream consumer forward-copies it. So a
// field that gets stripped anywhere on the write path is gone for good, and the
// symptom is not an error: it is Agent 4 scoring against an element set with a
// smaller n. The denominator IS the score, so a silently shortened scoring_path
// produces a wrong number that looks entirely reasonable.
//
// The three ways it could break are each asserted below: a schema that stops
// declaring the fields, an Ajv instance that starts stripping, and a persistence
// path that rebuilds units field-by-field.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const schema = require('../../schemas/master_gameplan.json');
const masterGameplanSchema = require('../../lib/master-gameplan-schema.js');

const LIB = path.join(__dirname, '..', '..', 'lib');
const read = (f) => fs.readFileSync(path.join(LIB, f), 'utf8');

// A unit carrying a full element set, shaped per #276 item 1.
function unitWithSubstrate() {
  return {
    unit_id: 'u1',
    label: 'unit one',
    depends_on: [],
    teaching_text: 'text that teaches unit one well enough to be non-empty',
    canonical_branch: { label: 'unit one', canonical_text: 'the kernel' },
    leaves: [{ leaf_key: 'lf_a', label: 'cue a', canonical_text: 'answer a', kind: 'recall' }],
    scoring_n: 2,
    scoring_path: [
      {
        step_key: 'st_1',
        kind: 'derivable',
        prompt: 'what follows from the premise',
        canonical: 'the conclusion',
        builds_on: [],
      },
      {
        step_key: 'st_2',
        kind: 'derivable',
        prompt: 'why does that hold',
        canonical: 'because of the mechanism',
        builds_on: ['st_1'],
      },
      { step_key: 'st_in', kind: 'input', leaf_ref: 'lf_a' },
    ],
  };
}

function masterWithSubstrate() {
  return {
    scope: 'a test scope',
    standard_of_mastery: {
      target: 'the learner can do the thing',
      mastery_unit: 'the principle',
      done_looks_like: 'they produce it unaided',
      depth: 'working',
    },
    decomposed_source_material: 'some prose about the source',
    decomposition: [unitWithSubstrate()],
    curriculum: [{ session_index: 1, units: ['u1'] }],
  };
}

// --- the schema declares the fields, and does not require them ---------------------

test('decomposition units accept scoring_path and scoring_n', () => {
  const item = schema.properties.decomposition.items;
  assert.ok(item.properties.scoring_path, 'scoring_path is declared');
  assert.ok(item.properties.scoring_n, 'scoring_n is declared');
});

test('neither field is required — Scott ruled accept-not-require', () => {
  // Scott, 2026-08-18: "do NOT require them — a node with no scoring_path is valid".
  // Counter-example: the second-pass tightening landing early, which would invalidate
  // every master carved before v13c ships.
  const req = schema.properties.decomposition.items.required || [];
  assert.ok(!req.includes('scoring_path'));
  assert.ok(!req.includes('scoring_n'));
});

test('a master with NO substrate still validates', () => {
  const m = masterWithSubstrate();
  delete m.decomposition[0].scoring_path;
  delete m.decomposition[0].scoring_n;
  const v = masterGameplanSchema.validateMasterForPromotion(m);
  assert.strictEqual(v.valid, true, JSON.stringify(v.errors));
});

// --- the round trip: what goes in comes out ----------------------------------------

test('a master WITH the substrate validates for promotion', () => {
  const v = masterGameplanSchema.validateMasterForPromotion(masterWithSubstrate());
  assert.strictEqual(v.valid, true, JSON.stringify(v.errors));
});

test('validation does not MUTATE the element set', () => {
  // THE load-bearing assertion. Ajv can be configured to strip unknown properties
  // (removeAdditional) or fill defaults (useDefaults), and both edit the object in
  // place. Either would silently shorten scoring_path on the way to the database.
  const m = masterWithSubstrate();
  const before = JSON.stringify(m);
  masterGameplanSchema.validateMasterForPromotion(m);
  assert.strictEqual(JSON.stringify(m), before, 'validation must be read-only');
});

test('a scoring_path with NO scoring_n is rejected', () => {
  // Not in dispute, and the reasoning is sound: A4 reads n as undefined, so the k/n
  // signal the whole loop runs on becomes NaN with no bad value for anyone to see.
  const m = masterWithSubstrate();
  delete m.decomposition[0].scoring_n;
  assert.strictEqual(masterGameplanSchema.validateMasterForPromotion(m).valid, false);
});

test('a MISMATCHED scoring_n is a WARNING, never a rejection', () => {
  // Scott ruled this on #298 ask 4, restoring his 2026-08-18 position: "the count
  // drifts run-to-run, so do not reject on mismatch." Rejecting means a real carve
  // whose count wobbles cannot be promoted at all — the situation the ruling exists
  // to prevent. And the drift is the measurement that decides whether the rule can
  // ever be tightened, so it must be RECORDED rather than blocked or silently fixed.
  //
  // Counter-example: folding this back into the errors array "for consistency".
  const m = masterWithSubstrate();
  m.decomposition[0].scoring_n = 99;
  const v = masterGameplanSchema.validateMasterForPromotion(m);
  assert.strictEqual(v.valid, true, 'a mismatch must not reject');
  assert.ok(
    (v.warnings || []).some((w) => w.code === 'scoring_n_mismatch'),
    'but it must be recorded as a warning',
  );
  assert.strictEqual(m.decomposition[0].scoring_n, 99, 'and must not be rewritten');
});

// --- nothing on the write path strips unknown node fields ----------------------------

test('no Ajv instance strips or rewrites properties', () => {
  // Counter-example: someone adds removeAdditional:true "to keep payloads tidy".
  // That single option would delete the whole substrate on every promotion, with no
  // error and no test failure anywhere else.
  for (const f of ['master-gameplan-schema.js', 'three-agent.js']) {
    const src = read(f);
    assert.ok(!/removeAdditional/.test(src), `${f} must not strip additional properties`);
    assert.ok(!/useDefaults/.test(src), `${f} must not fill defaults into validated objects`);
  }
  const server = fs.readFileSync(path.join(LIB, '..', 'server.js'), 'utf8');
  assert.ok(!/removeAdditional/.test(server), 'server.js must not strip additional properties');
});

test('the Architect never RE-EMITS the substrate — it only points at unit_ids', () => {
  // #276 item 2: the Architect "consumes the decomposition whole, points at unit_ids,
  // does NOT re-emit scoring_path". The two places curriculum-designer rebuilds units
  // field-by-field are context views sent TO the model, not writes. If either ever
  // became the source of a persisted decomposition, the substrate would be dropped
  // by omission — so this asserts they stay projections.
  const src = read('curriculum-designer.js');
  assert.ok(src.includes('legalUnitsForRepair'), 'the repair projection still exists');
  // Neither projection may be handed to the persistence call.
  assert.ok(
    !/setProjectDecomposeOutput\([^)]*legalUnitsForRepair/s.test(src),
    'the repair projection must never be persisted',
  );
  assert.ok(
    !/setProjectDecomposeOutput\([^)]*already_decomposed_units/s.test(src),
    'the chunk skeleton must never be persisted',
  );
});

test('the decompose store writes the whole unit objects', () => {
  // The positive half of the assertion above: persistence takes finalUnits, the
  // model's own output, not a projection of it.
  const src = read('decompose-runner.js');
  assert.ok(
    /setProjectDecomposeOutput\(projectId,\s*\{[^}]*decomposition:\s*(triagedUnits|finalUnits)/s.test(src),
    'the carve is stored whole',
  );
});

test('decomposition units stay open to fields the schema has not met yet', () => {
  // The substrate arrived as unknown fields once. step_key, k/n and whatever #276
  // items 4-7 add will arrive the same way, and additionalProperties:false on this
  // object is what would make each of those a breaking change instead of an additive
  // one. (Leaf objects are already open — that is how `class` and `triage` ride.)
  assert.notStrictEqual(
    schema.properties.decomposition.items.additionalProperties, false,
    'decomposition units must stay open',
  );
});
