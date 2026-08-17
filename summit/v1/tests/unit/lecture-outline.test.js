// Lecture Mode — the annotated outline (spec A1/A2/A3).
// Each test names the counter-example: the code change that would make it fail.
const { test } = require('node:test');
const assert = require('node:assert');
const { buildLectureOutline } = require('../../lib/lecture-outline');

const H = [
  { id: 'p1', label: 'Base case' },
  { id: 'p2', label: 'Recursive call returns a value' },
  { id: 'p3', label: 'Return vs update' },
  { id: 'p4', label: 'Diameter and max path sum' },
  { id: 'p5', label: 'Complexity' },
];
const writer = (n) => `Objective for ${n.id}`;

test('A1: every topic gets a bullet, objectives only where a gap was found', () => {
  const out = buildLectureOutline({
    principleHierarchy: H, gappedPrincipleIds: ['p3'], writeObjective: writer,
  });
  // Counter-example: an implementation that filters to gaps would return 1 bullet.
  assert.equal(out.bullets.length, 5);
  assert.deepEqual(out.bullets.map((b) => b.objective !== null), [false, false, true, false, false]);
  assert.equal(out.objectiveCount, 1);
});

test('A3: a learner with NO gaps gets the full outline, not an empty one', () => {
  const out = buildLectureOutline({
    principleHierarchy: H, gappedPrincipleIds: [], writeObjective: writer,
  });
  // Counter-example: "no gaps → nothing to show" would return 0 bullets. That is the
  // failure mode this test exists for — the outline is notes, not a gap list.
  assert.equal(out.bullets.length, 5);
  assert.equal(out.objectiveCount, 0);
  assert.equal(out.annotated, false);
  assert.ok(out.bullets.every((b) => b.objective === null));
});

test('A2: objectives are capped at 3', () => {
  const out = buildLectureOutline({
    principleHierarchy: H, gappedPrincipleIds: ['p1', 'p2', 'p3', 'p4', 'p5'], writeObjective: writer,
  });
  // Counter-example: dropping the cap yields 5 objectives — a wall, not a study aid.
  assert.equal(out.objectiveCount, 3);
  assert.equal(out.bullets.length, 5);
});

test('the cap is spent in hierarchy order — the FOUNDATIONAL gaps win, not the last ones', () => {
  const out = buildLectureOutline({
    principleHierarchy: H, gappedPrincipleIds: ['p1', 'p2', 'p3', 'p4', 'p5'], writeObjective: writer,
  });
  // Counter-example: iterating the gap list instead of the hierarchy, or reversing,
  // would annotate p3/p4/p5 and leave the base layer bare.
  assert.deepEqual(out.bullets.map((b) => b.id).filter((_, i) => out.bullets[i].objective), ['p1', 'p2', 'p3']);
});

test('a writeObjective that throws costs the annotation, never the outline', () => {
  const out = buildLectureOutline({
    principleHierarchy: H,
    gappedPrincipleIds: ['p2'],
    writeObjective: () => { throw new Error('model down'); },
  });
  // Counter-example: letting it propagate means one model failure = no notes at all,
  // right before a lecture. Fail-soft is the whole point.
  assert.equal(out.bullets.length, 5);
  assert.equal(out.objectiveCount, 0);
});

test('an empty or blank objective does not count against the cap', () => {
  let calls = 0;
  const out = buildLectureOutline({
    principleHierarchy: H,
    gappedPrincipleIds: ['p1', 'p2', 'p3', 'p4'],
    writeObjective: (n) => { calls += 1; return n.id === 'p1' ? '   ' : `Objective ${n.id}`; },
  });
  // Counter-example: counting a blank string would silently burn a cap slot and ship
  // an outline with a labelled-but-empty focus point.
  assert.equal(out.objectiveCount, 3);
  assert.equal(calls, 4);
  assert.equal(out.bullets[0].objective, null);
});

test('no hierarchy → an empty outline, never a throw', () => {
  // Counter-example: indexing into a missing array 500s the learner's page.
  for (const bad of [undefined, null, [], 'nope', {}]) {
    const out = buildLectureOutline({ principleHierarchy: bad, gappedPrincipleIds: ['p1'] });
    assert.equal(out.bullets.length, 0);
    assert.equal(out.objectiveCount, 0);
  }
});

test('a missing writeObjective degrades to the plain outline', () => {
  const out = buildLectureOutline({ principleHierarchy: H, gappedPrincipleIds: ['p1'] });
  // Counter-example: calling an undefined dep throws and takes the outline with it.
  assert.equal(out.bullets.length, 5);
  assert.equal(out.objectiveCount, 0);
});
