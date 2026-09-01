// #344 item 3 — the bridge that keeps the live probe agents alive through the carve
// contract change.
//
// WHAT MOVES. Scott's Probe Decomposer emits on the Master Decomposer's contract:
// `decompose_source`, nodes with unit_id / leaves / scoring_path / open_question,
// PLUS a per-node `seed` and a top-level `depth_target`. The Gap-Finder, Pre-Test,
// Prober and Scorer all read the OLD shape — a flat `principle_hierarchy` and a flat
// `seeds` array — and their prompts are Scott's to edit later, not now.
//
// So the new payload is stored and the old shape is DERIVED. Nothing about the live
// agents changes on the day the carve does. That is the whole gate: item 2 without
// item 3 breaks every probe in the pilot.
//
// THE FIREWALL IS THE LOAD-BEARING HALF, and it got WIDER, not just moved. The old
// seal stripped seed and extension answers. The new node shape adds a third thing
// that must never cross: `scoring_path[].canonical` — the model answer for each
// derivation step. An agent that speaks to a student holding the step canonicals has
// the answer key in a new coat. "The refusal is the product."
//
// Run: node --test tests/unit/probe-legacy-view.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { deriveLegacyProbeView, isNewCarveShape } = require('../../lib/probe-legacy-view.js');

const CARVE = () => ({
  scope: 'Hash tables',
  depth_target: 'exam level — trace and justify',
  decomposition: [
    {
      unit_id: 'u1',
      label: 'Hashing turns a key into a position',
      depends_on: [],
      open_question: 'What does a dictionary do instead of searching?',
      scoring_n: 2,
      scoring_path: [
        { step_key: 's1', kind: 'derivable', prompt: 'name the operation', canonical: 'IT COMPUTES THE SLOT' },
        { step_key: 's2', kind: 'input', prompt: 'the table size', canonical: 'N' },
      ],
      leaves: [
        { leaf_key: 'lf_det', label: 'deterministic', canonical_text: 'same key, same slot', kind: 'recall' },
      ],
      seed: {
        problem: 'Given naive_hash, name two colliding keys.',
        answer: 'THE SEED ANSWER',
        rubric: 'credit for order-insensitivity',
        extensions: [{ condition: 'if they get it', answer: 'THE EXTENSION ANSWER', rubric: 'r2' }],
      },
    },
    {
      unit_id: 'u2',
      label: 'Collisions are not a bug',
      depends_on: ['u1'],
      open_question: 'What happens when two keys land in one slot?',
      scoring_n: 1,
      scoring_path: [{ step_key: 's3', kind: 'derivable', prompt: 'name the strategy', canonical: 'CHAINING' }],
      leaves: [],
      seed: { problem: 'Delete the overwrite loop. What breaks?', answer: 'A2', rubric: 'r3', extensions: [] },
    },
  ],
});

// ── shape detection ──────────────────────────────────────────────────

test('isNewCarveShape tells the two payloads apart', () => {
  // Every material carved before the cutover holds the old shape, and both must keep
  // working off the same column. Detection keys on `decomposition`, which the old
  // payload never had, rather than on the absence of `seeds`.
  assert.equal(isNewCarveShape(CARVE()), true);
  assert.equal(isNewCarveShape({ principle_hierarchy: [], seeds: [], depth_target: 'd' }), false);
  assert.equal(isNewCarveShape(null), false);
  assert.equal(isNewCarveShape({ decomposition: 'not an array' }), false);
});

// ── the derivation ───────────────────────────────────────────────────

test('every node becomes a conceptual principle', () => {
  const v = deriveLegacyProbeView(CARVE());
  const concepts = v.principle_hierarchy.filter((p) => p.kind === 'conceptual');
  assert.deepEqual(concepts.map((p) => p.id), ['u1', 'u2']);
  assert.equal(concepts[0].label, 'Hashing turns a key into a position');
  assert.deepEqual(concepts[1].depends_on, ['u1'], 'the dependency edges survive');
});

test('every leaf becomes a recall principle keyed by leaf_key', () => {
  // Without this the recall checks the Prober runs would silently stop having
  // anything to check — the leaves are where the recall items live.
  const v = deriveLegacyProbeView(CARVE());
  const recall = v.principle_hierarchy.filter((p) => p.kind === 'recall');
  assert.deepEqual(recall.map((p) => p.id), ['lf_det']);
  assert.equal(recall[0].label, 'deterministic');
});

test('seeds come out flat, one per node that has one', () => {
  const v = deriveLegacyProbeView(CARVE());
  assert.equal(v.seeds.length, 2);
  assert.equal(v.seeds[0].problem, 'Given naive_hash, name two colliding keys.');
});

test('depth_target is carried through from the top level', () => {
  assert.equal(deriveLegacyProbeView(CARVE()).depth_target, 'exam level — trace and justify');
});

test('a node with no seed contributes no seed, and still contributes its principle', () => {
  const c = CARVE();
  delete c.decomposition[1].seed;
  const v = deriveLegacyProbeView(c);
  assert.equal(v.seeds.length, 1);
  assert.equal(v.principle_hierarchy.filter((p) => p.kind === 'conceptual').length, 2,
    'a seedless node is still a concept the map should show');
});

// ── scan order ───────────────────────────────────────────────────────

test('seeds follow the confirmed scan order when one exists', () => {
  // The professor confirmed a tops-first order. Handing the Prober seeds in carve
  // order would silently ignore the ordering decision he was asked to make.
  const v = deriveLegacyProbeView(CARVE(), { scan: [{ unit_id: 'u2', order: 1 }, { unit_id: 'u1', order: 2 }] });
  assert.deepEqual(v.seeds.map((s) => s.problem), [
    'Delete the overwrite loop. What breaks?',
    'Given naive_hash, name two colliding keys.',
  ]);
});

test('a scan naming only some nodes yields only those seeds', () => {
  const v = deriveLegacyProbeView(CARVE(), { scan: [{ unit_id: 'u2', order: 1 }] });
  assert.equal(v.seeds.length, 1);
  // The principles are NOT filtered — the map still describes the whole carve; the
  // scan decides what is ASKED, not what exists.
  assert.equal(v.principle_hierarchy.filter((p) => p.kind === 'conceptual').length, 2);
});

test('a scan naming a unit_id that does not exist is ignored, not fatal', () => {
  const v = deriveLegacyProbeView(CARVE(), { scan: [{ unit_id: 'ghost', order: 1 }, { unit_id: 'u1', order: 2 }] });
  assert.equal(v.seeds.length, 1);
  assert.equal(v.seeds[0].problem, 'Given naive_hash, name two colliding keys.');
});

// ── THE FIREWALL ─────────────────────────────────────────────────────

test('the prober-facing view carries NO seed answer', () => {
  const v = deriveLegacyProbeView(CARVE(), { forProber: true });
  assert.equal(JSON.stringify(v).includes('THE SEED ANSWER'), false);
  assert.equal('answer' in v.seeds[0], false, 'stripped by ABSENCE, not by an empty string');
});

test('the prober-facing view carries NO extension answer', () => {
  const v = deriveLegacyProbeView(CARVE(), { forProber: true });
  assert.equal(JSON.stringify(v).includes('THE EXTENSION ANSWER'), false);
  assert.equal('answer' in v.seeds[0].extensions[0], false);
  assert.equal(v.seeds[0].extensions[0].condition, 'if they get it', 'the condition still crosses');
});

test('the prober-facing view carries NO scoring_path canonical — the NEW leak', () => {
  // This is the field the old seal never had to think about. A step canonical is the
  // model answer for one derivation step; an agent holding the full list holds the
  // answer key in pieces.
  const v = deriveLegacyProbeView(CARVE(), { forProber: true });
  const s = JSON.stringify(v);
  assert.equal(s.includes('IT COMPUTES THE SLOT'), false);
  assert.equal(s.includes('CHAINING'), false);
});

test('the prober-facing view carries no leaf canonical_text either', () => {
  // Same argument one level down: canonical_text is the model answer for a recall
  // item, and the recall check is exactly where handing it over destroys the check.
  const v = deriveLegacyProbeView(CARVE(), { forProber: true });
  assert.equal(JSON.stringify(v).includes('same key, same slot'), false);
});

test('the SCORER-facing view keeps every answer', () => {
  // The inverse assertion matters as much: a firewall that strips both ways would
  // leave the Scorer grading blind, and it would look like a working firewall.
  const v = deriveLegacyProbeView(CARVE(), { forProber: false });
  const s = JSON.stringify(v);
  assert.ok(s.includes('THE SEED ANSWER'));
  assert.ok(s.includes('THE EXTENSION ANSWER'));
  assert.equal(v.seeds[0].answer, 'THE SEED ANSWER');
});

test('forProber defaults to FALSE — a caller must ask for the sealed view', () => {
  // Deliberate: the seal that faces the learner is applied by ONE call site
  // (sealProberPayload) which already exists and is already tested. A default of
  // true here would create a second, silent firewall and split the responsibility.
  assert.ok(JSON.stringify(deriveLegacyProbeView(CARVE())).includes('THE SEED ANSWER'));
});

// ── purity ───────────────────────────────────────────────────────────

test('deriveLegacyProbeView never mutates the stored carve', () => {
  const c = CARVE();
  const snapshot = JSON.stringify(c);
  deriveLegacyProbeView(c, { forProber: true });
  assert.equal(JSON.stringify(c), snapshot);
});

test('a malformed carve degrades to an empty view rather than throwing', () => {
  // This runs on the request path for a live probe. A throw here is a learner
  // staring at an error; an empty view is a probe that reports it has nothing.
  for (const bad of [null, undefined, {}, { decomposition: null }, 'nope']) {
    const v = deriveLegacyProbeView(bad);
    assert.deepEqual(v.principle_hierarchy, []);
    assert.deepEqual(v.seeds, []);
  }
});
