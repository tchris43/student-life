// =====================================================================
// element-substrate-brief.test.js — #276 item 3, the forward-copy contract
// =====================================================================
// WHAT THIS PINS. The session brief must carry each principle's element set —
// the answer key Agent 3 descends against and the denominator Agent 4 scores
// k/n over — copied down from the master decomposition and joined ONLY on the
// unit_id Agent 2 emits (#297).
//
// WHY IT IS A CONTRACT TEST AND NOT A UNIT TEST. `scoring_n` becomes the
// denominator of a learner's score. Every failure mode in this file is SILENT:
// a wrong n does not throw, does not fail a test elsewhere, and does not look
// wrong on the score card — it just makes k/n mean something other than what it
// says, for that principle, forever. There is no loud version of this bug, so
// the assertions have to be the alarm.
//
// The join is the whole risk. Measured 2026-08-20 on live data: 475 principles
// in 77 project sessions, none carrying a unit_id, and an id-string fallback
// resolving 117/475 — which is why "never guess" is asserted here directly
// rather than left as a comment in the module.

const test = require('node:test');
const assert = require('node:assert');
const { attachElementSubstrate } = require('../../lib/element-substrate-brief');
const { validateGameplan } = require('../../lib/three-agent');

// A master node carrying the substrate Scott's v13c Decomposer mints: three
// derivable elements (which are what n counts) and one input (which is not).
function masterNode(unitId, overrides = {}) {
  return {
    unit_id: unitId,
    label: `unit ${unitId}`,
    depends_on: [],
    scoring_n: 3,
    scoring_path: [
      { step_key: 's1', kind: 'derivable', prompt: 'q1', canonical: 'a1', builds_on: [] },
      { step_key: 's2', kind: 'input', prompt: 'here is the term', leaf_ref: 'lf_x' },
      { step_key: 's3', kind: 'derivable', prompt: 'q2', canonical: 'a2', builds_on: ['s1'] },
      { step_key: 's4', kind: 'derivable', prompt: 'q3', canonical: 'a3', builds_on: ['s3'] },
    ],
    ...overrides,
  };
}

function master(nodes) {
  return { decomposition: nodes };
}

function principle(id, extra = {}) {
  return { id, label: `principle ${id}`, depends_on: [], analogical_rating: 'workable', ...extra };
}

function brief(principles) {
  return { principle_hierarchy: principles };
}

// ---------------------------------------------------------------------
// The happy path — the thing that has to work the day Scott's line lands
// ---------------------------------------------------------------------

// CE: fails if the join key is changed away from unit_id, or if the copy is
// dropped for any principle that legitimately names a master node.
test('a principle naming a master unit gets that unit\'s element set', () => {
  const g = brief([principle('p1', { unit_id: 'u7' })]);
  const { stats } = attachElementSubstrate(g, master([masterNode('u3'), masterNode('u7')]));

  assert.strictEqual(g.principle_hierarchy[0].scoring_n, 3);
  assert.strictEqual(g.principle_hierarchy[0].scoring_path.length, 4);
  assert.strictEqual(g.principle_hierarchy[0].scoring_path[0].canonical, 'a1');
  assert.strictEqual(stats.attached, 1);
});

// CE: fails if anyone "helpfully" recounts, reorders, filters out input steps,
// or otherwise transforms the path on the way down. Scott's spec says
// forward-copy; A3 descends against the path IN ORDER and the input steps are
// what A2 scripts as given material, so a filtered copy silently changes what
// the session hands the learner.
test('the element set is copied VERBATIM — order, input steps, and all', () => {
  const node = masterNode('u1');
  const g = brief([principle('p1', { unit_id: 'u1' })]);
  attachElementSubstrate(g, master([node]));

  assert.deepStrictEqual(g.principle_hierarchy[0].scoring_path, node.scoring_path);
});

// CE: fails if copySteps is replaced with a shared reference. The master is the
// project's artifact and outlives the session; a shared reference means a later
// mutation of the session brief silently edits the project's answer key.
test('the copy does not alias the master — mutating the brief cannot reach back', () => {
  const node = masterNode('u1');
  const g = brief([principle('p1', { unit_id: 'u1' })]);
  attachElementSubstrate(g, master([node]));

  g.principle_hierarchy[0].scoring_path[0].canonical = 'MUTATED';
  assert.strictEqual(node.scoring_path[0].canonical, 'a1');
});

// ---------------------------------------------------------------------
// Never guess — the assertions that exist because the failure is silent
// ---------------------------------------------------------------------

// CE: fails the moment someone adds an id-string fallback. This is the exact
// fallback that was measured and rejected: it resolves 25% of live principles,
// and a coincidental hit binds the WRONG element set. `p1` matching a unit named
// `p1` must still attach NOTHING, because the match would be a coincidence of
// naming and not a statement that they are the same principle.
test('a principle with NO unit_id gets nothing, even when its id matches a unit', () => {
  const g = brief([principle('u1')]); // id collides with the unit_id on purpose
  const { stats } = attachElementSubstrate(g, master([masterNode('u1')]));

  assert.strictEqual(g.principle_hierarchy[0].scoring_path, undefined);
  assert.strictEqual(g.principle_hierarchy[0].scoring_n, undefined);
  assert.strictEqual(stats.attached, 0);
  assert.strictEqual(stats.withUnitId, 0);
});

// CE: fails if a label/canonical_text content match is ever introduced. That is
// the A5 approach (encoding-record.js:143) and it is correct THERE, where a
// near-miss is a recoverable trace. Here a near-miss is a wrong denominator.
test('an identical label does not join — content matching is not the key', () => {
  const g = brief([{ id: 'p1', label: 'unit u1', depends_on: [], analogical_rating: 'strong' }]);
  attachElementSubstrate(g, master([masterNode('u1')]));

  assert.strictEqual(g.principle_hierarchy[0].scoring_path, undefined);
});

// CE: fails if an unknown unit_id is allowed to fall through to a positional or
// nearest-match binding. A2 naming a unit the master does not have is real
// drift; the right answer is no substrate plus a countable signal, never a guess.
test('a unit_id that matches no master node attaches nothing, and is counted', () => {
  const g = brief([principle('p1', { unit_id: 'u_does_not_exist' })]);
  const { stats } = attachElementSubstrate(g, master([masterNode('u1')]));

  assert.strictEqual(g.principle_hierarchy[0].scoring_path, undefined);
  assert.strictEqual(stats.unresolved, 1);
  assert.strictEqual(stats.attached, 0);
});

// ---------------------------------------------------------------------
// The denominator — where a silent wrong number would come from
// ---------------------------------------------------------------------

// CE: fails if scoring_n is recounted locally instead of copied. The master's
// own validator (scoring_n_mismatch, lib/master-gameplan-schema.js) is the ONE
// place the count is policed; a second derivation here can only ever disagree
// with it, and then the brief and the master each claim a different n for the
// same principle with nothing to arbitrate.
test('scoring_n is COPIED from the master, not recounted', () => {
  // A master that somehow carries a count its own path does not support. This
  // module must not silently "fix" it — the mismatch belongs upstream.
  const node = masterNode('u1', { scoring_n: 99 });
  const g = brief([principle('p1', { unit_id: 'u1' })]);
  attachElementSubstrate(g, master([node]));

  assert.strictEqual(g.principle_hierarchy[0].scoring_n, 99);
});

// CE: fails if a path with no count is attached bare. A scoring_path with no
// scoring_n is unusable to the scorer, so deriving is the lesser evil here —
// but ONLY here, where the master offered no number to disagree with. Note the
// input step must not be counted: n is derivable steps only.
test('a master path with no scoring_n derives one from the DERIVABLE steps only', () => {
  const node = masterNode('u1');
  delete node.scoring_n;
  const g = brief([principle('p1', { unit_id: 'u1' })]);
  attachElementSubstrate(g, master([node]));

  assert.strictEqual(g.principle_hierarchy[0].scoring_n, 3); // 3 derivable, 1 input
});

// CE: fails if an empty path is allowed to attach with a denominator. This is
// the mirror of the gap intent-check caught on item 1: scoring_n over an empty
// element set gives every learner k/n = 0/n forever, and it looks like a very
// hard principle rather than like a bug.
test('an empty scoring_path attaches NOTHING — never a denominator over nothing', () => {
  const node = masterNode('u1', { scoring_path: [], scoring_n: 5 });
  const g = brief([principle('p1', { unit_id: 'u1' })]);
  const { stats } = attachElementSubstrate(g, master([node]));

  assert.strictEqual(g.principle_hierarchy[0].scoring_n, undefined);
  assert.strictEqual(g.principle_hierarchy[0].scoring_path, undefined);
  assert.strictEqual(stats.attached, 0);
});

// ---------------------------------------------------------------------
// Inert-by-default — today's production behavior, which must not change
// ---------------------------------------------------------------------

// CE: fails if the pass ever becomes required or starts writing defaults. Every
// gameplan in production today omits unit_id (measured: 475/475), so this is not
// an edge case — it is currently the ONLY case, and it must stay a no-op.
test('a pre-#297 gameplan is left completely untouched', () => {
  const before = brief([principle('p1'), principle('p2')]);
  const snapshot = JSON.parse(JSON.stringify(before));
  attachElementSubstrate(before, master([masterNode('u1')]));

  assert.deepStrictEqual(before, snapshot);
});

// CE: fails if a missing master is treated as an error rather than as "nothing
// to copy". Standalone sessions and project session 1 both arrive here with
// null, and both must produce a working session.
test('a null master is a no-op, not a failure', () => {
  const g = brief([principle('p1', { unit_id: 'u1' })]);
  const { stats } = attachElementSubstrate(g, null);

  assert.strictEqual(g.principle_hierarchy[0].scoring_path, undefined);
  assert.strictEqual(stats.attached, 0);
});

// CE: fails if a master whose decomposition is missing/malformed throws. The
// Architect's artifact is model-authored; an unexpected shape must degrade to no
// substrate, never take down a synthesis that already succeeded.
test('a malformed master degrades to no substrate instead of throwing', () => {
  for (const bad of [{}, { decomposition: null }, { decomposition: 'nope' }, { decomposition: [null, 7] }]) {
    const g = brief([principle('p1', { unit_id: 'u1' })]);
    assert.doesNotThrow(() => attachElementSubstrate(g, bad));
    assert.strictEqual(g.principle_hierarchy[0].scoring_path, undefined);
  }
});

// CE: fails if a gameplan with no principle_hierarchy throws on the array access.
test('a gameplan with no principle_hierarchy is a no-op', () => {
  assert.doesNotThrow(() => attachElementSubstrate({}, master([masterNode('u1')])));
  assert.doesNotThrow(() => attachElementSubstrate(null, master([masterNode('u1')])));
});

// ---------------------------------------------------------------------
// The schema seam — the attach happens BEFORE the gameplan is persisted
// ---------------------------------------------------------------------

// CE: fails if unit_id / scoring_n / scoring_path are not declared on
// principle_hierarchy items in schemas/gameplan.json. That object is
// additionalProperties:false, so an undeclared field is not merely ignored — the
// enriched gameplan stops validating. This is the seam where the whole feature
// would break invisibly in the other direction: synthesis is already wrapped in
// a try/catch, so the symptom would be a session that quietly loses its
// substrate rather than an error anyone sees.
test('the enriched gameplan still validates against the real schema', () => {
  const g = {
    schema_version: '2.2.0',
    mode: 'course',
    course_id: 'c1',
    topic: 'Contribution margin',
    motivation: 'Wants to run a food franchise.',
    background_landscape: {
      items: [{ name: 'Jamba Juice', kind: 'interest', depth_notes: 'Follows the brand.' }],
      verified_item: 'Jamba Juice',
      verification_status: 'verified',
    },
    observed_relationship_to_material: 'Knows revenue vs cost loosely.',
    what_didnt_surface: 'No exposure to fixed vs variable costs.',
    analogical_domain: { domain: 'Jamba Juice', depth_notes: 'Follows the brand.' },
    posture: 'no history — start at Tier 4',
    principle_hierarchy: [
      {
        id: 'p1',
        label: 'Fixed vs variable costs',
        depends_on: [],
        analogical_rating: 'strong',
        type: 'trunk',
        unit_id: 'u1',
      },
    ],
    source_material_refs: null,
  };

  // Valid BEFORE the attach — so a failure below is the attach's doing.
  assert.strictEqual(validateGameplan(g).valid, true);

  attachElementSubstrate(g, master([masterNode('u1')]));
  assert.strictEqual(g.principle_hierarchy[0].scoring_n, 3);

  const after = validateGameplan(g);
  assert.strictEqual(after.valid, true, JSON.stringify(after.errors, null, 2));
});

// ---------------------------------------------------------------------
// The mixed brief — a real session, where only some principles are carved
// ---------------------------------------------------------------------

// CE: fails if attaching to one principle leaks into its neighbours, or if a
// single unresolved unit_id aborts the rest of the pass.
test('each principle is resolved independently', () => {
  const g = brief([
    principle('p1', { unit_id: 'u1' }),          // attaches
    principle('p2'),                              // no pointer
    principle('p3', { unit_id: 'u_missing' }),    // unresolved
    principle('p4', { unit_id: 'u2' }),           // master node has no substrate
  ]);
  const nodeWithoutSubstrate = { unit_id: 'u2', label: 'u2', depends_on: [] };
  const { stats } = attachElementSubstrate(g, master([masterNode('u1'), nodeWithoutSubstrate]));

  assert.strictEqual(g.principle_hierarchy[0].scoring_n, 3);
  assert.strictEqual(g.principle_hierarchy[1].scoring_path, undefined);
  assert.strictEqual(g.principle_hierarchy[2].scoring_path, undefined);
  assert.strictEqual(g.principle_hierarchy[3].scoring_path, undefined);
  // openQuestions (#320) counts a SECOND, independent forward-copy on the same
  // join — 0 here because none of these fixtures carry a minted question. It is
  // deliberately not folded into `attached`, which counts element substrates: a
  // node can carry one and not the other, and one log line that conflated them
  // could not tell "no substrate" from "no open question".
  assert.deepStrictEqual(stats, { principles: 4, withUnitId: 3, attached: 1, unresolved: 1, openQuestions: 0 });
});
