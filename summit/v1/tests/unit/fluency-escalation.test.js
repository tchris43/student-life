// Tests for lib/fluency-escalation.js — the rung ladder (shared-todo #324).
//
// SCOPE OF THIS FILE, deliberately narrow: it covers the parts of Scott's ladder
// that his backend doc SETTLES. The promotion gate's "separate encounter" rule
// (#345 fork 1) and both demotion paths (forks 2-4) are his pedagogy and are NOT
// built — see the escalationOpenForks() test at the bottom, which is the tripwire
// that makes finishing them impossible to forget.
//
// Every test names the counter-example it defends.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  buildLadder, renderRungCue, unaidedEncounters, isChunkReady, openMovements,
  currentSpan, nextRung, escalationOpenForks, DEFAULT_ESCALATION_CONFIG, LEVEL,
} = require('../../lib/fluency-escalation.js');

// The real shape of scope baee2201, trimmed to three movements. Note the node_key
// form: `unit_<N>_<slug>`, NOT a bare `unit_<N>` — verified against the live DB.
const NODES = [
  { id: 't1', nodeKey: 'unit_1_servant_presented', label: 'The Servant Presented', parentNodeKey: null, canonicalText: 'The servant is presented' },
  { id: 't2', nodeKey: 'unit_2_servant_commissioned', label: 'The Servant Commissioned', parentNodeKey: null, canonicalText: 'The servant is commissioned' },
  { id: 't3', nodeKey: 'unit_3_new_song', label: 'The New Song', parentNodeKey: null, canonicalText: 'A new song is sung' },
  { id: 'l1', nodeKey: 'bruised_reed', label: 'Bruised reed', parentNodeKey: 'unit_1_servant_presented', canonicalText: 'bruised reed unbroken' },
  { id: 'l2', nodeKey: 'mishpat', label: 'Mishpat', parentNodeKey: 'unit_1_servant_presented', canonicalText: 'mishpat carries three uses' },
  { id: 'l3', nodeKey: 'isles_await', label: 'Isles await', parentNodeKey: 'unit_2_servant_commissioned', canonicalText: 'isles await instruction' },
  { id: 'l4', nodeKey: 'kedar', label: 'Kedar', parentNodeKey: 'unit_3_new_song', canonicalText: 'kedar villages lift voices' },
];

// --- the ladder ---------------------------------------------------------------

test('movements are ordered by the INTEGER in unit_<N>, not lexically', () => {
  // Scott's arc is unit_1..unit_6. A lexical sort passes on six movements and
  // silently mis-orders the moment a carve reaches unit_10 — and a mis-ordered
  // ladder turns every correct session recitation into an order failure.
  // Counter-example: nodes.sort((a,b) => a.nodeKey.localeCompare(b.nodeKey)).
  const many = [
    { id: 'a', nodeKey: 'unit_10_last', parentNodeKey: null, canonicalText: 'x' },
    { id: 'b', nodeKey: 'unit_2_second', parentNodeKey: null, canonicalText: 'x' },
    { id: 'c', nodeKey: 'unit_1_first', parentNodeKey: null, canonicalText: 'x' },
    { id: 'la', nodeKey: 'la', parentNodeKey: 'unit_10_last', canonicalText: 'y' },
    { id: 'lb', nodeKey: 'lb', parentNodeKey: 'unit_2_second', canonicalText: 'y' },
    { id: 'lc', nodeKey: 'lc', parentNodeKey: 'unit_1_first', canonicalText: 'y' },
  ];
  const ladder = buildLadder(many);
  assert.deepStrictEqual(ladder.map((u) => u.nodeKey), ['unit_1_first', 'unit_2_second', 'unit_10_last']);
});

test('each movement carries its own leaves, in authored order', () => {
  // Counter-example: grouping by array position instead of parent_node_key.
  const ladder = buildLadder(NODES);
  assert.deepStrictEqual(ladder.map((u) => u.nodeKey), [
    'unit_1_servant_presented', 'unit_2_servant_commissioned', 'unit_3_new_song',
  ]);
  assert.deepStrictEqual(ladder[0].leaves.map((l) => l.nodeKey), ['bruised_reed', 'mishpat']);
  assert.strictEqual(ladder[2].leaves.length, 1);
});

test('a movement with no leaves is dropped from the ladder', () => {
  // A trunk nothing hangs off cannot be produced, so it must not occupy a rung or
  // block the movements after it.
  // Counter-example: keeping every trunk regardless of leaf count.
  const ladder = buildLadder([
    { id: 't', nodeKey: 'unit_1_empty', parentNodeKey: null, canonicalText: 'x' },
    ...NODES.filter((n) => n.nodeKey === 'unit_2_servant_commissioned' || n.nodeKey === 'isles_await'),
  ]);
  assert.deepStrictEqual(ladder.map((u) => u.nodeKey), ['unit_2_servant_commissioned']);
});

test('a trunk whose node_key does not carry a unit number is dropped', () => {
  // The ladder is Scott's ordered arc; a trunk with no place in it has no rung.
  // Counter-example: defaulting an unparseable key to 0 or to Infinity, either of
  // which silently inserts it at one end of the recitation.
  const ladder = buildLadder([
    { id: 't', nodeKey: 'emergent_thing', parentNodeKey: null, canonicalText: 'x' },
    { id: 'l', nodeKey: 'child', parentNodeKey: 'emergent_thing', canonicalText: 'y' },
  ]);
  assert.deepStrictEqual(ladder, []);
});

// --- the cue: assembled from stored fields, never generated -------------------

test('the movement cue is Scott\'s fixed frame around the stored label', () => {
  // Ruling 3: place-label + fixed frame, assembled from stored fields, no
  // generation, no content hint.
  // Counter-example: rotating the wording, or interpolating any canonical_text.
  const ladder = buildLadder(NODES);
  assert.strictEqual(
    renderRungCue({ level: LEVEL.MOVEMENT, units: [ladder[0]] }),
    'The Servant Presented — give me the whole movement, in order.',
  );
});

test('the session cue names the scope and never a movement', () => {
  // Counter-example: listing the movements in the cue, which would hand the
  // learner the retrieval structure the rung exists to test.
  const ladder = buildLadder(NODES);
  const cue = renderRungCue({ level: LEVEL.SESSION, units: ladder, sessionLabel: 'Isaiah 42' });
  assert.strictEqual(cue, 'Produce all of Isaiah 42, movement by movement.');
  assert.ok(!cue.includes('Servant'), 'the cue must not leak movement labels');
});

test('no cue ever contains a canonical', () => {
  // The whole point of place-retrieval. Counter-example: rendering
  // unit.canonicalText, which Scott says is frame/reference and NEVER a scored or
  // shown slot.
  const ladder = buildLadder(NODES);
  for (const unit of ladder) {
    const cue = renderRungCue({ level: LEVEL.MOVEMENT, units: [unit] });
    assert.ok(!cue.includes(unit.canonicalText), `cue leaked the canonical for ${unit.nodeKey}`);
  }
});

// --- unaided encounters: the mechanical half of the promotion gate ------------

const rep = (day, assistance, outcome = 'pass', level = 'leaf', session = 's1') => ({
  created_at: new Date(Date.UTC(2026, 0, day)).toISOString(),
  assistance_level: assistance,
  outcome,
  level,
  drill_session_id: session,
});

test('only unaided passes count as encounters', () => {
  // Scott: cleared unaided (assistance_level = none), CORRECTNESS-GATED. A
  // recovered miss banks 'operational' and must not count toward promotion.
  // Counter-example: counting any pass, or counting a fail.
  const reps = [
    rep(1, 'none'), rep(2, 'operational'), rep(3, 'conceptual'),
    rep(4, 'none', 'fail'), rep(5, 'none'),
  ];
  assert.strictEqual(unaidedEncounters(reps).length, 2);
});

test('two passes in ONE sitting are ONE encounter', () => {
  // Scott's own wrong-case: "a leaf nailed twice five minutes apart promotes, then
  // collapses a week later." Same drill session, same day.
  // Counter-example: counting raw rep rows.
  const reps = [rep(1, 'none', 'pass', 'leaf', 's1'), rep(1, 'none', 'pass', 'leaf', 's1')];
  assert.strictEqual(unaidedEncounters(reps).length, 1);
});

test('passes on different days in different sittings are separate encounters', () => {
  // Counter-example: collapsing everything to a single encounter.
  const reps = [rep(1, 'none', 'pass', 'leaf', 's1'), rep(4, 'none', 'pass', 'leaf', 's2')];
  assert.strictEqual(unaidedEncounters(reps).length, 2);
});

test('a leaf needs N separate encounters, and N is config', () => {
  // Scott: "N = 2 and 'separate encounter' are config."
  // Counter-example: hardcoding 2.
  const one = [rep(1, 'none')];
  const two = [rep(1, 'none', 'pass', 'leaf', 's1'), rep(4, 'none', 'pass', 'leaf', 's2')];
  assert.strictEqual(isChunkReady(one), false);
  assert.strictEqual(isChunkReady(two), true);
  assert.strictEqual(isChunkReady(two, { ...DEFAULT_ESCALATION_CONFIG, encountersToChunkReady: 3 }), false);
});

test('session-grain and movement-grain reps never count toward a LEAF promotion', () => {
  // The level column exists precisely so a movement recitation cannot inflate the
  // retention of a leaf inside it (migration 094's stated reason).
  // Counter-example: ignoring rep.level when counting encounters.
  const reps = [
    rep(1, 'none', 'pass', 'movement', 's1'),
    rep(4, 'none', 'pass', 'session', 's2'),
  ];
  assert.strictEqual(unaidedEncounters(reps).length, 0);
});

// --- which rung is open -------------------------------------------------------

test('a movement opens only when ALL of its leaves are chunk-ready', () => {
  // Scott, Ruling 2. Counter-example: opening on ANY leaf, or on a majority.
  const ladder = buildLadder(NODES);
  const twice = [rep(1, 'none', 'pass', 'leaf', 's1'), rep(4, 'none', 'pass', 'leaf', 's2')];
  // unit_1 has two leaves; only one of them is ready.
  const partial = openMovements(ladder, { l1: twice });
  assert.deepStrictEqual(partial.map((u) => u.nodeKey), []);
  const full = openMovements(ladder, { l1: twice, l2: twice, l3: twice });
  assert.deepStrictEqual(full.map((u) => u.nodeKey), [
    'unit_1_servant_presented', 'unit_2_servant_commissioned',
  ]);
});

test('the cumulative span accretes one movement at a time and never jumps', () => {
  // Scott, Ruling 1: "accreting 1-2, 1-3, ... 1-6; NEVER a single 0-to-all-6 jump."
  // Counter-example: returning the full ladder length once the first span clears.
  const sessionRep = (span) => ({
    created_at: '2026-01-05T00:00:00.000Z',
    assistance_level: 'none',
    outcome: 'pass',
    level: 'session',
    span_end: span,
  });
  assert.strictEqual(currentSpan([]), 2, 'the first cumulative rung is 1-2');
  assert.strictEqual(currentSpan([sessionRep(2)]), 3);
  assert.strictEqual(currentSpan([sessionRep(2), sessionRep(3)]), 4);
});

test('an aided or failed session recitation does not advance the span', () => {
  // Scott: the step advances on ONE CLEAN UNAIDED recitation.
  // Counter-example: advancing on any session-grain rep.
  const dirty = {
    created_at: '2026-01-05T00:00:00.000Z',
    assistance_level: 'operational',
    outcome: 'pass',
    level: 'session',
    span_end: 2,
  };
  assert.strictEqual(currentSpan([dirty]), 2);
});

test('nextRung offers the LEAF rung while nothing is chunk-ready', () => {
  // Counter-example: offering a movement cue against leaves the learner has not
  // yet earned, which is the #124 generation-to-exposure inversion at chunk grain.
  const ladder = buildLadder(NODES);
  assert.strictEqual(nextRung(ladder, { repsByLeafId: {}, sessionReps: [] }).level, LEVEL.LEAF);
});

test('nextRung offers a MOVEMENT before a cumulative span', () => {
  // The ladder climbs; it does not skip a rung because a later one is technically
  // available. Counter-example: checking the session rung first.
  const ladder = buildLadder(NODES);
  const twice = [rep(1, 'none', 'pass', 'leaf', 's1'), rep(4, 'none', 'pass', 'leaf', 's2')];
  const r = nextRung(ladder, { repsByLeafId: { l1: twice, l2: twice, l3: twice }, sessionReps: [] });
  assert.strictEqual(r.level, LEVEL.MOVEMENT);
  assert.strictEqual(r.units[0].nodeKey, 'unit_1_servant_presented');
});

test('the cumulative rung is skipped entirely on a single-movement scope', () => {
  // Spec AC13. A 1-1 span is the movement rung under another name.
  // Counter-example: offering a degenerate one-movement "session" production.
  const ladder = buildLadder(NODES.filter((n) => n.nodeKey.startsWith('unit_3') || n.nodeKey === 'kedar'));
  const twice = [rep(1, 'none', 'pass', 'leaf', 's1'), rep(4, 'none', 'pass', 'leaf', 's2')];
  const movementDone = [{
    created_at: '2026-01-05T00:00:00.000Z', assistance_level: 'none', outcome: 'pass', level: 'movement', node_id: 't3',
  }];
  const r = nextRung(ladder, { repsByLeafId: { l4: twice }, sessionReps: [], movementReps: movementDone });
  assert.notStrictEqual(r.level, LEVEL.SESSION);
});

// --- the tripwire -------------------------------------------------------------

test('the unruled forks are declared, so shipping past them is impossible to forget', () => {
  // Forks 1-4 on shared-todo #345 are Scott's pedagogy and are NOT built. This
  // asserts the module SAYS so. It goes red the day someone deletes an entry
  // without answering it, which is the only moment the omission is visible.
  // Counter-example: quietly implementing a demotion rule and dropping the note.
  const forks = escalationOpenForks();
  assert.ok(forks.includes('separate_encounter'), 'fork 1 — what makes two encounters separate');
  assert.ok(forks.includes('faded_leaf_span'), 'fork 2 — does a reached span hold when a leaf fades');
  assert.ok(forks.includes('order_grain'), 'fork 3 — order demotion is inert at movement grain in v1');
  assert.ok(forks.includes('association_strength'), 'fork 4 — where association strength lives');
});
