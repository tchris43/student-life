// Tests for runEscalatedTurn — the wrapper that wires the ladder to the drill
// (shared-todo #324, option B ruled by Taylor 2026-09-01).
//
// The property that matters most here is NEGATIVE: fluency-drill-machine.step()
// must behave exactly as it always has on the leaf rung. The wrapper adds rungs
// ABOVE it; it does not change it. Several tests below exist only to pin that.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  runEscalatedTurn, buildLadder, LEVEL,
} = require('../../lib/fluency-escalation.js');
const { step } = require('../../lib/fluency-drill-machine.js');

const NODES = [
  { id: 't1', nodeKey: 'unit_1_a', label: 'Movement One', parentNodeKey: null, canonicalText: 'frame one' },
  { id: 't2', nodeKey: 'unit_2_b', label: 'Movement Two', parentNodeKey: null, canonicalText: 'frame two' },
  { id: 'l1', nodeKey: 'leaf_one', label: 'Leaf one', parentNodeKey: 'unit_1_a', canonicalText: 'bruised reed unbroken' },
  { id: 'l2', nodeKey: 'leaf_two', label: 'Leaf two', parentNodeKey: 'unit_2_b', canonicalText: 'isles await instruction' },
];
const LADDER = buildLadder(NODES);
const QUEUE = [
  { id: 'l1', nodeKey: 'leaf_one', label: 'Leaf one', canonicalText: 'bruised reed unbroken' },
  { id: 'l2', nodeKey: 'leaf_two', label: 'Leaf two', canonicalText: 'isles await instruction' },
];

const ready = [
  { created_at: '2026-01-01T10:00:00.000Z', assistance_level: 'none', outcome: 'pass', level: 'leaf', drill_session_id: 'd1' },
  { created_at: '2026-01-05T10:00:00.000Z', assistance_level: 'none', outcome: 'pass', level: 'leaf', drill_session_id: 'd2' },
];
const ALL_READY = { l1: ready, l2: ready };
const CTX = (over = {}) => ({
  queue: QUEUE, ladder: LADDER, repsByLeafId: {}, sessionReps: [], movementReps: [],
  sessionLabel: 'Isaiah 42', scopeId: 'scope-1', ...over,
});

// --- the leaf rung is delegated, byte for byte -------------------------------

test('with nothing chunk-ready the wrapper delegates to step() unchanged', () => {
  // Counter-example: the wrapper reimplementing leaf selection, which would give
  // the two drill paths two different opinions about who is due next.
  const mine = runEscalatedTurn(null, '', CTX());
  const theirs = step(null, '', QUEUE);
  assert.strictEqual(mine.rung.level, LEVEL.LEAF);
  assert.deepStrictEqual(mine.emissions, theirs.emissions);
  assert.deepStrictEqual(mine.effects, theirs.effects);
  assert.strictEqual(mine.state.pinned, theirs.state.pinned);
});

test('a leaf answer still grades through step(), with its rep intact', () => {
  // Counter-example: the wrapper swallowing the turn and dropping the leaf rep.
  const asked = runEscalatedTurn(null, '', CTX());
  const answered = runEscalatedTurn(asked.state, 'bruised reed unbroken', CTX());
  const rep = answered.effects.find((e) => e.type === 'rep');
  assert.ok(rep, 'a leaf rep was written');
  assert.strictEqual(rep.outcome, 'pass');
  assert.strictEqual(rep.assistanceLevel, 'none');
});

test('a chunk rung is NEVER offered while a leaf cue is outstanding', () => {
  // THE DANGEROUS CASE. Switching rungs mid-ask would drop the question the
  // learner is currently answering, and their next message would be graded
  // against the wrong target.
  // Counter-example: calling nextRung() before checking the leaf machine's state.
  const asked = runEscalatedTurn(null, '', CTX());            // leaf cue is out
  assert.strictEqual(asked.state.state, 'asked');
  // Now every leaf becomes chunk-ready mid-turn.
  const next = runEscalatedTurn(asked.state, 'bruised reed unbroken', CTX({ repsByLeafId: ALL_READY }));
  assert.strictEqual(next.rung.level, LEVEL.LEAF, 'the outstanding leaf ask was honored');
});

// --- the movement rung -------------------------------------------------------

test('a movement cue is ASKED on its own turn and grades nothing', () => {
  // One move per turn, the same ruling the leaf machine enforces (V-011/V-012).
  // Counter-example: cueing and grading in one step.
  const r = runEscalatedTurn({ state: 'idle' }, '', CTX({ repsByLeafId: ALL_READY }));
  assert.strictEqual(r.rung.level, LEVEL.MOVEMENT);
  assert.strictEqual(r.emissions[0].text, 'Movement One — give me the whole movement, in order.');
  assert.deepStrictEqual(r.effects, [], 'the ask banks nothing');
  assert.strictEqual(r.state.chunk.asked.level, LEVEL.MOVEMENT);
});

test('a clean movement production banks ONE rep at movement grain', () => {
  // Migration 094's whole reason: a movement recitation must not land looking like
  // a leaf rep and inflate that leaf's retention.
  // Counter-example: omitting level, or writing one rep per leaf in the movement.
  const asked = runEscalatedTurn({ state: 'idle' }, '', CTX({ repsByLeafId: ALL_READY }));
  const done = runEscalatedTurn(asked.state, 'bruised reed unbroken', CTX({ repsByLeafId: ALL_READY }));
  assert.strictEqual(done.effects.length, 1);
  assert.strictEqual(done.effects[0].level, 'movement');
  assert.strictEqual(done.effects[0].nodeId, 't1', 'points at the TRUNK, not a leaf');
  assert.strictEqual(done.effects[0].outcome, 'pass');
  assert.strictEqual(done.state.chunk.asked, null, 'the cue is cleared');
});

test('a movement miss names the weak leaf and demotes nothing', () => {
  // No demotion path exists (#345 forks 2-4). The turn must say what came apart
  // without inventing a consequence.
  // Counter-example: emitting a demotion effect the caller would then act on.
  const asked = runEscalatedTurn({ state: 'idle' }, '', CTX({ repsByLeafId: ALL_READY }));
  const done = runEscalatedTurn(asked.state, 'bruised reed', CTX({ repsByLeafId: ALL_READY }));
  assert.strictEqual(done.effects.length, 1, 'one rep, nothing else');
  assert.strictEqual(done.effects[0].outcome, 'fail');
  assert.ok(done.emissions[0].text.includes('leaf_one'));
  assert.ok(!done.effects.some((e) => e.type === 'demote'), 'no demotion is emitted');
});

test('a shrug at chunk grain banks NOTHING', () => {
  // Scott's no-penalty rider, carried up from the leaf rung.
  // Counter-example: letting the non-attempt fall through to the fail branch.
  const asked = runEscalatedTurn({ state: 'idle' }, '', CTX({ repsByLeafId: ALL_READY }));
  const done = runEscalatedTurn(asked.state, 'idk', CTX({ repsByLeafId: ALL_READY }));
  assert.deepStrictEqual(done.effects, []);
});

// --- the session rung --------------------------------------------------------

const BOTH_PRODUCED = [
  { level: 'movement', node_id: 't1', assistance_level: 'none', outcome: 'pass', created_at: '2026-01-10T10:00:00.000Z' },
  { level: 'movement', node_id: 't2', assistance_level: 'none', outcome: 'pass', created_at: '2026-01-10T10:00:00.000Z' },
];

test('a session rep is NODE-LESS and carries scope_id and the span', () => {
  // A cumulative production spans every trunk and no node represents it — the
  // reason migration 094 made node_id nullable. A row keyed on its first trunk
  // would lie about what was said.
  // Counter-example: falling back to units[0].id when nodeId is null.
  const ctx = CTX({ repsByLeafId: ALL_READY, movementReps: BOTH_PRODUCED });
  const asked = runEscalatedTurn({ state: 'idle' }, '', ctx);
  assert.strictEqual(asked.rung.level, LEVEL.SESSION);
  assert.strictEqual(asked.emissions[0].text, 'Produce all of Isaiah 42, movement by movement.');

  const done = runEscalatedTurn(asked.state, 'bruised reed unbroken isles await instruction', ctx);
  assert.strictEqual(done.effects[0].level, 'session');
  assert.strictEqual(done.effects[0].nodeId, null);
  assert.strictEqual(done.effects[0].scopeId, 'scope-1');
  assert.strictEqual(done.effects[0].spanEnd, 2);
  assert.strictEqual(done.effects[0].outcome, 'pass');
});

test('the session close uses capacity language, never a grade', () => {
  // Scott, Ruling 6: capacity language, never grades, never "permanently mastered."
  // Counter-example: emitting a score, a percentage, or "mastered".
  const ctx = CTX({ repsByLeafId: ALL_READY, movementReps: BOTH_PRODUCED });
  const asked = runEscalatedTurn({ state: 'idle' }, '', ctx);
  const done = runEscalatedTurn(asked.state, 'bruised reed unbroken isles await instruction', ctx);
  const said = done.emissions[0].text;
  assert.ok(!/master|score|\d+%|grade/i.test(said), said);
});

// --- idempotency: the half the wrapper owns ----------------------------------

test('replaying the same chunk turn reproduces the same rep, turn index included', () => {
  // #271's guarantee at chunk grain: the caller collapses a resent turn onto the
  // row it already wrote, and that only works if the turn number is reproducible
  // from the PRIOR state rather than from a counter that already moved.
  // Counter-example: stamping the rep with the advanced turn.
  const ctx = CTX({ repsByLeafId: ALL_READY });
  const asked = runEscalatedTurn({ state: 'idle' }, '', ctx);
  const first = runEscalatedTurn(asked.state, 'bruised reed unbroken', ctx);
  const replay = runEscalatedTurn(asked.state, 'bruised reed unbroken', ctx);
  assert.deepStrictEqual(first.effects, replay.effects);
  assert.strictEqual(first.effects[0].turn, replay.effects[0].turn);
});

test('the chunk turn counter advances, so two real productions get distinct keys', () => {
  // The mirror of the test above: identical keys on DIFFERENT productions would
  // silently drop the second one from the ledger.
  // Counter-example: never incrementing chunk.turn.
  const ctx = CTX({ repsByLeafId: ALL_READY });
  const a1 = runEscalatedTurn({ state: 'idle' }, '', ctx);
  const d1 = runEscalatedTurn(a1.state, 'bruised reed unbroken', ctx);
  const a2 = runEscalatedTurn(d1.state, '', ctx);
  const d2 = runEscalatedTurn(a2.state, 'bruised reed unbroken', ctx);
  assert.notStrictEqual(d1.effects[0].turn, d2.effects[0].turn);
});

test('a ladder that changed under an outstanding cue re-asks instead of grading', () => {
  // Mirrors the drill machine's own guard: never grade against a stale target.
  // Counter-example: grading against whatever units still resolve.
  const ctx = CTX({ repsByLeafId: ALL_READY });
  const asked = runEscalatedTurn({ state: 'idle' }, '', ctx);
  const shrunk = { ...ctx, ladder: buildLadder(NODES.filter((n) => !n.nodeKey.startsWith('unit_1'))) };
  const done = runEscalatedTurn(asked.state, 'bruised reed unbroken', shrunk);
  assert.deepStrictEqual(done.effects, [], 'nothing is banked against a vanished unit');
});
