// Contract test — the episode + world_state write-time gate (#305).
//
// The surface: an episode is written after session N and read at the open of
// session N+1, possibly days later, by an Agent 3 that has no other source for
// the authored world. Nothing downstream re-checks it. So this validator is the
// only thing standing between a bad Architect turn and a session pointed at the
// wrong material — which fails SILENTLY (no crash, a perfectly normal-looking
// session about the wrong subject).
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  validateEpisodeShape,
  checkEpisodeUnitIntegrity,
  validateEpisode,
  validateWorldState,
} = require('../../lib/episode-schema.js');

function goodEpisode(over = {}) {
  return {
    session_index: 2,
    world_episode: 'The archive floods; the index is the only surviving map.',
    authored_contents: { archetype: 'master', pinned_path: ['a', 'b'] },
    bet_settling_beat: 'when the learner first tries to reach a flooded shelf',
    close_spec: { form: 'transfer problem', scope: 'this session', rubric: ['names the invariant'] },
    analogical_map: [{ unit_id: 'u2', rating: 'strong', bridge: 'shelf ≈ bucket' }],
    moves: [{ unit_id: 'u2', move: 'let them mis-file once' }],
    ...over,
  };
}

const MASTER = {
  curriculum: [
    { session_index: 1, units: ['u1'] },
    { session_index: 2, units: ['u2', 'u3'] },
  ],
};

// --- shape ------------------------------------------------------------------

test('a well-formed episode passes the shape check', () => {
  assert.strictEqual(validateEpisodeShape(goodEpisode()).valid, true);
});

test('each required field is actually required', () => {
  // Counter-example: authoring the schema with an empty `required` array — every
  // field would be "optional" and a half-authored episode would persist clean.
  for (const field of [
    'session_index', 'world_episode', 'authored_contents', 'bet_settling_beat', 'close_spec',
  ]) {
    const ep = goodEpisode();
    delete ep[field];
    assert.strictEqual(
      validateEpisodeShape(ep).valid, false, `missing ${field} must fail`,
    );
  }
});

test('a close_spec without a rubric fails', () => {
  // The rubric is what A4 later scores against. An episode whose close has no
  // rubric produces a close nobody can grade.
  const ep = goodEpisode({ close_spec: { form: 'x', scope: 'y' } });
  assert.strictEqual(validateEpisodeShape(ep).valid, false);
});

test('an empty rubric array fails too', () => {
  // Counter-example: requiring the KEY but not minItems — `rubric: []` would pass
  // and is exactly as ungradeable as no rubric at all.
  const ep = goodEpisode({ close_spec: { form: 'x', scope: 'y', rubric: [] } });
  assert.strictEqual(validateEpisodeShape(ep).valid, false);
});

test('an unknown archetype is ACCEPTED', () => {
  // Deliberate. Archetypes are Scott's pedagogy; a new one is a prompt change.
  // Counter-example: writing `archetype` as an Ajv enum — the first archetype
  // Scott adds would fail every episode write until the backend redeployed.
  const ep = goodEpisode({ authored_contents: { archetype: 'some-new-thing' } });
  assert.strictEqual(validateEpisodeShape(ep).valid, true);
});

test('extra top-level fields are accepted', () => {
  // Same forward-compatibility reasoning: the Architect may emit more than the
  // backend knows about, and rejecting the write would lose the whole episode.
  assert.strictEqual(validateEpisodeShape(goodEpisode({ future_field: 1 })).valid, true);
});

// --- unit integrity ---------------------------------------------------------

test('a unit_id outside this session\'s curriculum is an ERROR', () => {
  // THE assertion this file exists for. Counter-example: checking membership
  // against the whole decomposition instead of the session's `units` — every
  // unit in the project would pass, and an episode could steer session 2 at
  // session 7's material with nothing objecting.
  const ep = goodEpisode({ moves: [{ unit_id: 'u9', move: 'x' }] });
  const r = checkEpisodeUnitIntegrity(ep, MASTER);
  assert.strictEqual(r.valid, false);
  assert.ok(r.errors[0].includes('u9'));
});

test('unit_ids inside the curriculum pass', () => {
  const r = checkEpisodeUnitIntegrity(goodEpisode(), MASTER);
  assert.strictEqual(r.valid, true);
  assert.deepStrictEqual(r.errors, []);
});

test('both analogical_map and moves are checked, not just the first', () => {
  // Counter-example: an implementation that returns after the first array.
  const ep = goodEpisode({
    analogical_map: [{ unit_id: 'u2', rating: 'ok', bridge: 'b' }],
    moves: [{ unit_id: 'u404', move: 'x' }],
  });
  assert.strictEqual(checkEpisodeUnitIntegrity(ep, MASTER).valid, false);
});

test('a session_index past the end of the arc WARNS, it does not fail', () => {
  // Authoring one past the last planned session is the Architect's judgment.
  const r = checkEpisodeUnitIntegrity(goodEpisode({ session_index: 99 }), MASTER);
  assert.strictEqual(r.valid, true);
  assert.strictEqual(r.warnings.length, 1);
});

test('no master gameplan warns rather than throwing', () => {
  const r = checkEpisodeUnitIntegrity(goodEpisode(), null);
  assert.strictEqual(r.valid, true);
  assert.ok(r.warnings[0].includes('not checked'));
});

test('integrity checking never throws on malformed input', () => {
  // It runs on Architect output, which is a model. Defensive by design.
  for (const bad of [null, undefined, 'string', 42, []]) {
    assert.doesNotThrow(() => checkEpisodeUnitIntegrity(bad, MASTER));
  }
  assert.doesNotThrow(() => checkEpisodeUnitIntegrity(goodEpisode(), { curriculum: 'not-array' }));
});

// --- the merged gate --------------------------------------------------------

test('validateEpisode skips the integrity check when the shape is wrong', () => {
  // Counter-example: running integrity on a shape-failed object — it would read
  // undefined fields and report a confusing unit error instead of the real one.
  const r = validateEpisode({ session_index: 1 }, MASTER);
  assert.strictEqual(r.valid, false);
  assert.ok(r.errors.length > 0);
  assert.ok(!r.errors.some((e) => e.includes('unit_id')));
});

test('validateEpisode passes a good episode against its master', () => {
  assert.strictEqual(validateEpisode(goodEpisode(), MASTER).valid, true);
});

// --- world_state ------------------------------------------------------------

test('world_state accepts any non-empty object', () => {
  // Deliberately permissive — its content is per-archetype prose-ish state and
  // pinning a structure would reject valid A5 output the first time Scott adds
  // an archetype.
  assert.strictEqual(validateWorldState({ artifact_stretch: 'ch. 3 drafted' }).valid, true);
  assert.strictEqual(validateWorldState({ anything: { nested: true } }).valid, true);
});

test('world_state rejects the shapes that mean A5 wrote nothing', () => {
  // The real failure: A5 emitting null/""/{} and the Architect then authoring the
  // next episode against no world at all.
  for (const bad of [null, undefined, {}, '', 'text', 42, []]) {
    assert.strictEqual(
      validateWorldState(bad).valid, false, `${JSON.stringify(bad)} must fail`,
    );
  }
});
