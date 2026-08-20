// Contract test — the project-mode Agent 3 input payload (#305).
//
// This payload REPLACES the Agent-2 brief. Nothing downstream re-derives it and
// nothing validates it at read time, so a wrong payload does not fail — it
// produces a fluent session about slightly the wrong material. That is the exact
// silent-expensive shape, which is why the assembly is pure and pinned here.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  buildProjectSessionContext,
  buildProjectA3SystemPrompt,
} = require('../../lib/project-session-context.js');

const MASTER = {
  scope: 'mazes',
  spine: 'a cartographer who cannot see the whole map',
  mastery_archetype: 'master',
  standard_of_mastery: 'can derive the invariant unaided',
  session_length_target_minutes: 45,
  curriculum: [
    { session_index: 1, units: ['u1'], focus: 'orientation' },
    { session_index: 2, units: ['u2', 'u3'], focus: 'the invariant' },
  ],
  decomposition: [
    { unit_id: 'u1', label: 'what a wall is', depends_on: [] },
    { unit_id: 'u2', label: 'reachability', depends_on: ['u1'] },
    { unit_id: 'u3', label: 'the invariant', depends_on: ['u2'] },
    { unit_id: 'u9', label: 'much later material', depends_on: ['u3'] },
  ],
};

const EPISODE = { session_index: 2, world_episode: 'the flooded archive' };

// --- the payload carries what Scott listed ----------------------------------

test('the context carries every field Scott named as Agent 3 input', () => {
  const { context } = buildProjectSessionContext({
    master: MASTER, sessionIndex: 2, episode: EPISODE,
  });
  assert.strictEqual(context.spine, MASTER.spine);
  assert.strictEqual(context.mastery_archetype, 'master');
  assert.strictEqual(context.session_index, 2);
  assert.deepStrictEqual(context.curriculum_this_session, MASTER.curriculum[1]);
  assert.deepStrictEqual(context.episode, EPISODE);
  assert.ok(context.cross_session_record);
});

test('the curriculum entry is THIS session\'s, not the first one', () => {
  // Counter-example: `master.curriculum[0]`, or indexing by array position
  // instead of matching session_index. Both read as obviously correct and both
  // hand Agent 3 the wrong session's units whenever the arc is re-carved and an
  // entry is dropped — the array position and the session_index stop agreeing.
  const { context } = buildProjectSessionContext({ master: MASTER, sessionIndex: 2 });
  assert.strictEqual(context.curriculum_this_session.focus, 'the invariant');
});

// --- decomposition filtering ------------------------------------------------

test('the decomposition is filtered to this session\'s units AND their dependencies', () => {
  // Dependencies are included because Agent 3 refers back to what it is building
  // on and needs the label. Counter-example: filtering to `units` alone — Agent 3
  // could no longer name the foundation it is standing on.
  const { context } = buildProjectSessionContext({ master: MASTER, sessionIndex: 2 });
  const ids = context.decomposition.map((n) => n.unit_id).sort();
  assert.deepStrictEqual(ids, ['u1', 'u2', 'u3']);
});

test('material from LATER sessions is excluded', () => {
  // THE assertion for this filter. Counter-example: passing the whole
  // decomposition "to be safe" — Agent 3 would see u9 and could teach ahead of
  // the arc, which is exactly what a designed curriculum exists to prevent.
  const { context } = buildProjectSessionContext({ master: MASTER, sessionIndex: 2 });
  assert.ok(!context.decomposition.some((n) => n.unit_id === 'u9'));
});

test('a dependency cycle cannot hang the assembly', () => {
  // Decomposition is model-authored; a cycle is a bug but must not be a hang.
  const cyclic = {
    curriculum: [{ session_index: 1, units: ['a'] }],
    decomposition: [
      { unit_id: 'a', label: 'a', depends_on: ['b'] },
      { unit_id: 'b', label: 'b', depends_on: ['a'] },
    ],
  };
  const { context } = buildProjectSessionContext({ master: cyclic, sessionIndex: 1 });
  assert.strictEqual(context.decomposition.length, 2);
});

// --- degradation: assembling always produces something ----------------------

test('a missing episode warns but still produces a context', () => {
  // What to DO about a missing episode is Scott's call (#308 q1) and belongs to
  // the caller. Counter-example: throwing here — that hard-codes "block the
  // session" as the answer to a question that has not been ruled.
  const { context, warnings } = buildProjectSessionContext({
    master: MASTER, sessionIndex: 2, episode: null,
  });
  assert.strictEqual(context.episode, null);
  assert.ok(warnings.some((w) => w.includes('no episode')));
});

test('a session_index with no curriculum entry warns and does not throw', () => {
  const { context, warnings } = buildProjectSessionContext({ master: MASTER, sessionIndex: 7 });
  assert.strictEqual(context.curriculum_this_session, null);
  assert.deepStrictEqual(context.decomposition, []);
  assert.ok(warnings.some((w) => w.includes('session_index 7')));
});

test('assembling never throws on missing or malformed input', () => {
  for (const master of [null, undefined, {}, 'nonsense', 42, []]) {
    assert.doesNotThrow(() => buildProjectSessionContext({ master, sessionIndex: 1 }));
  }
  assert.doesNotThrow(() => buildProjectSessionContext());
  assert.doesNotThrow(() => buildProjectSessionContext({
    master: { curriculum: 'bad', decomposition: 'bad' }, sessionIndex: 1,
  }));
});

test('cross-session fields default to empty arrays, never undefined', () => {
  // Counter-example: passing them straight through. Agent 3 would be shown
  // `"learner_style": undefined`, which JSON.stringify drops silently for an
  // object property but which reads as a missing contract to anyone debugging.
  const { context } = buildProjectSessionContext({ master: MASTER, sessionIndex: 2 });
  const r = context.cross_session_record;
  assert.deepStrictEqual(r.owned_principles, []);
  assert.deepStrictEqual(r.learner_style, []);
  assert.deepStrictEqual(r.prior_session_summaries, []);
  assert.deepStrictEqual(r.gaps_from_previous, []);
});

test('supplied cross-session material is carried through', () => {
  const { context } = buildProjectSessionContext({
    master: MASTER,
    sessionIndex: 2,
    crossSession: {
      ownedPrinciples: ['p1'],
      learnerStyle: ['goes verse by verse'],
      priorSummaries: ['session 1 went well'],
      gaps: ['never settled the bet'],
    },
  });
  assert.deepStrictEqual(context.cross_session_record.learner_style, ['goes verse by verse']);
  assert.deepStrictEqual(context.cross_session_record.gaps_from_previous, ['never settled the bet']);
});

test('fields the master does not carry are omitted, not set to undefined', () => {
  const { context } = buildProjectSessionContext({
    master: { curriculum: [{ session_index: 1, units: [] }] }, sessionIndex: 1,
  });
  assert.ok(!('spine' in context));
  assert.ok(!('mastery_archetype' in context));
});

// --- the system-prompt wrapper ----------------------------------------------

test('the context is delivered inside sentinels, appended to the base prompt', () => {
  const out = buildProjectA3SystemPrompt('BASE PROMPT', { session_index: 2 });
  assert.ok(out.startsWith('BASE PROMPT'));
  assert.ok(out.includes('--- PROJECT SESSION CONTEXT ---'));
  assert.ok(out.includes('--- END OF PROJECT SESSION CONTEXT ---'));
  assert.ok(out.includes('"session_index": 2'));
});

test('a null context still produces a well-formed prompt', () => {
  // Counter-example: string-concatenating a null — Agent 3 would receive the
  // literal text "null" between the sentinels with no indication anything failed.
  const out = buildProjectA3SystemPrompt('BASE', null);
  assert.ok(out.includes('{}'));
});
