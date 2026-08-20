// ── The catalog verifier — every authored problem must EARN its place ───────
//
// IN ONE LINE: this test runs the falsifiable claim behind every catalog entry,
// so a problem that does not actually punish the belief it is matched to cannot
// ship.
//
// WHY IT IS A GATE TEST AND NOT A SCRIPT (Taylor, 2026-08-20). The catalog is
// going to grow from ten entries to roughly a hundred, drafted in batch rather
// than hand-authored one at a time. Nobody on this project is a DP expert, so
// review is not the gate — running the claim is. Putting it in tests/unit means
// every future entry passes through it automatically, including ones added by an
// agent that never read this comment.
//
// COUNTER-EXAMPLE (characterization discipline, CLAUDE.md): this test fails if
// someone adds a catalog entry with no check, or writes a `discriminates` claim
// whose correct and under-belief implementations return the same number. Both
// happened during authoring — LC1143's textbook input did not discriminate, and
// LC104's claim did not reproduce at all.

const test = require('node:test');
const assert = require('node:assert');

const { CATALOG } = require('../../lib/misconception-catalog');
const { CHECKS, UNVERIFIED } = require('../../lib/misconception-catalog-checks');

// Every {problemId, principleId} the catalog actually offers, across all materials.
function allCatalogEntries() {
  const out = [];
  for (const [materialId, byPrinciple] of Object.entries(CATALOG)) {
    for (const [principleId, problems] of Object.entries(byPrinciple)) {
      for (const p of problems) out.push({ materialId, principleId, ...p });
    }
  }
  return out;
}

test('every catalog entry carries a check, or an explicit unverified reason', () => {
  const orphans = allCatalogEntries()
    .filter((e) => !CHECKS[e.id] && !UNVERIFIED[e.id])
    .map((e) => `${e.principleId}/${e.id} (${e.title})`);

  assert.deepStrictEqual(
    orphans, [],
    'These catalog entries claim to discriminate a belief but nothing tests that claim. '
    + 'Add a check to lib/misconception-catalog-checks.js, or list the entry in UNVERIFIED '
    + 'with the reason it could not be made runnable.',
  );
});

test('every check reproduces its declared numbers', () => {
  for (const [id, check] of Object.entries(CHECKS)) {
    const actual = check.run();

    assert.strictEqual(
      typeof actual.correct, 'number',
      `${id}: check.run() must return a numeric \`correct\``,
    );
    assert.strictEqual(
      typeof actual.under_belief, 'number',
      `${id}: check.run() must return a numeric \`under_belief\``,
    );

    assert.deepStrictEqual(
      { correct: actual.correct, under_belief: actual.under_belief },
      check.expect,
      `${id}: the discriminator claim did not reproduce on input "${check.input}". `
      + 'Either the implementations drifted or the claim was never true.',
    );
  }
});

test('a check that does not separate the two implementations is not a discriminator', () => {
  for (const [id, check] of Object.entries(CHECKS)) {
    // must_differ:false is the deliberate exception — LC46's evidence IS the
    // equality (memoisation buys nothing there). Everything else must separate.
    if (check.must_differ === false) continue;

    const { correct, under_belief: underBelief } = check.run();
    assert.notStrictEqual(
      correct, underBelief,
      `${id}: correct and under-belief both produced ${correct} on "${check.input}", so this `
      + 'problem does NOT punish the belief it is matched to. A learner sent here would get the '
      + 'right answer while still holding the wrong belief — the exact silent failure the '
      + 'catalog exists to avoid. Find a discriminating input or drop the entry.',
    );
  }
});

test('every UNVERIFIED entry states a reason, and the list stays small', () => {
  for (const [id, reason] of Object.entries(UNVERIFIED)) {
    assert.ok(
      typeof reason === 'string' && reason.trim().length > 40,
      `${id}: an unverified entry must carry a real explanation of why its claim could not be run.`,
    );
  }

  // Not a style rule. Each name here is a problem shipping on an untested claim,
  // so the list growing is the signal that the batch-authoring pass stopped
  // being checkable. Raise this deliberately, with a reason, or clear the backlog.
  assert.ok(
    Object.keys(UNVERIFIED).length <= 3,
    `${Object.keys(UNVERIFIED).length} catalog entries are shipping unverified. `
    + 'Rule on them before authoring more.',
  );
});
