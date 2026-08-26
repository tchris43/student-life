// =====================================================================
// scoped-recarve-schema.test.js — the graft unit must not drift from the master
// =====================================================================
// WHY THIS EXISTS. `RECARVE_TOOL.input_schema.properties.unit` was a hand-typed
// copy of the decomposition-unit shape, carrying a description that claimed
// "same shape as a decomposition unit" while quietly falling behind it. The
// intent-check pass on #320 found the cost: `open_question` had been added to
// every other path that mints a node, and a graft could never carry one.
//
// That is the expensive direction. A graft is minted for exactly the material
// the original carve MISSED — the gap a learner had to point out — which is
// where Agent 3 improvising an opening question is least affordable. And nothing
// would have failed: the graft validates, persists, and teaches, just without
// the field.
//
// So the assertions below are not about `open_question` specifically. They pin
// the DERIVATION, so the next field added to a unit cannot go missing here.

const test = require('node:test');
const assert = require('node:assert');
const { RECARVE_TOOL } = require('../../lib/scoped-recarve');
const MASTER = require('../../schemas/master_gameplan.json');

const graftUnit = RECARVE_TOOL.input_schema.properties.unit;
const masterUnit = MASTER.properties.decomposition.items;

test('every master unit property exists on the graft unit', () => {
  // The whole point. COUNTER-EXAMPLE: replace the derivation with a hand-written
  // object literal again — this goes red the first time master_gameplan.json
  // gains a field, which is exactly when a silent copy would have started lying.
  const missing = Object.keys(masterUnit.properties)
    .filter((k) => !graftUnit.properties[k]);
  assert.deepStrictEqual(missing, [],
    `graft unit is missing master properties: ${missing.join(', ')}`);
});

test('open_question is reachable on a graft', () => {
  // The specific instance the intent-check caught, kept as its own assertion so
  // a failure names the thing that broke rather than "some property".
  assert.ok(graftUnit.properties.open_question,
    'a grafted node must be able to carry its minted open question');
});

test('the graft-only additions survive the derivation', () => {
  // teaching_text is NOT on the master unit (which is additionalProperties:true,
  // so it was always legal, just undeclared). The scoped-recall addendum asks for
  // it by name, so deriving must not drop it.
  assert.ok(graftUnit.properties.teaching_text);
});

test('the graft keeps its own STRICTER leaf rule', () => {
  // Deliberately tighter than the master: a graft fills a known gap, so a leaf
  // with no canonical_text is a leaf nothing can be graded against. The master
  // stays permissive for legacy carves; this must not inherit that.
  assert.ok(graftUnit.properties.leaves.items.required.includes('canonical_text'));
  assert.ok(!(masterUnit.properties.leaves.items.required || []).includes('canonical_text'),
    'if the master ever tightens too, this test is no longer proving anything');
});

test('the graft keeps the collision rule a fresh carve does not have', () => {
  // A graft is inserted into a decomposition that already exists, so its unit_id
  // has a constraint the master's does not. Derivation must not flatten it back.
  assert.match(graftUnit.properties.unit_id.description, /collide/i);
});

test('open_question is NOT required with the flag off', () => {
  // Same accept-before-require posture as every other mint path: requiring it
  // before Scott's Decomposer publishes would fail every graft, because his
  // prompt cannot emit a field it has never been told about.
  assert.ok(!graftUnit.required.includes('open_question'));
  assert.deepStrictEqual(graftUnit.required, ['unit_id', 'label', 'depends_on']);
});

test('open_question IS required once the flag is on', () => {
  const prev = process.env.OPEN_QUESTION_REQUIRED;
  const modPath = require.resolve('../../lib/scoped-recarve');
  process.env.OPEN_QUESTION_REQUIRED = '1';
  delete require.cache[modPath];
  try {
    const fresh = require('../../lib/scoped-recarve');
    const req = fresh.RECARVE_TOOL.input_schema.properties.unit.required;
    assert.ok(req.includes('open_question'));
  } finally {
    if (prev === undefined) delete process.env.OPEN_QUESTION_REQUIRED;
    else process.env.OPEN_QUESTION_REQUIRED = prev;
    delete require.cache[modPath];
  }
});
