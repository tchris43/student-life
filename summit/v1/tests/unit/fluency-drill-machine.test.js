// Tests for lib/fluency-drill-machine.js — the deterministic drill loop (#283).
//
// The organizing claim of #283 is that moving the loop out of the model DESIGNS
// OUT violations V-010..V-016. Each of those gets a test here that would fail if
// the property were lost, plus one per Scott ruling that has observable behavior.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  step, hydrate, initialState, pickNext, STATE, REQUEUE_GAP,
} = require('../../lib/fluency-drill-machine.js');

// Two nodes with deliberately CONFUSABLE canonicals — the isles/Kedar pair from
// V-010, so a cross-wire would show up as a wrong verdict rather than a crash.
const ISLES = {
  id: 'n-isles', nodeKey: 'lf_isles', label: 'the isles',
  canonicalText: 'coastlands, sea-rim peoples', kind: 'recall',
};
const KEDAR = {
  id: 'n-kedar', nodeKey: 'lf_kedar', label: 'Kedar',
  canonicalText: 'Ishmaelite desert tent-tribes', kind: 'recall',
};
const THIRD = {
  id: 'n-third', nodeKey: 'lf_third', label: 'Nisroch',
  canonicalText: 'the Assyrian deity Sennacherib worshipped', kind: 'recall',
};
const QUEUE = [ISLES, KEDAR, THIRD];

const says = (r) => r.emissions.filter((e) => e.kind === 'say').map((e) => e.text);
const reveals = (r) => r.emissions.filter((e) => e.kind === 'reveal');

// --- opening -----------------------------------------------------------------

test('opens by asking, pinned to the first queue node', () => {
  const r = step(null, '', QUEUE);
  assert.strictEqual(r.state.state, STATE.ASKED);
  assert.strictEqual(r.state.pinned, ISLES.id);
  assert.strictEqual(r.effects.length, 0, 'the opening ask logs no rep');
});

test('the cue never contains the answer (V-016)', () => {
  // Counter-example: rendering canonicalText into the cue "for context".
  const r = step(null, '', QUEUE);
  const text = says(r).join(' ');
  assert.ok(text.includes('the isles'), 'the authored cue is used');
  assert.ok(!text.toLowerCase().includes('coastlands'), 'the canonical must not leak into the cue');
});

test('the cue is the authored label VERBATIM, identical every rep', () => {
  // Scott's pedagogy page (wiki: deterministic-drill-pedagogy): "cue wording stays
  // fixed (automaticity wants a consistent cue) rather than varied for
  // encoding-flexibility — flexibility is the session's job, not the drill's."
  // Counter-example: the rotating CUE_FRAMES this originally shipped with, which
  // restyled the wrapper each rep and made the drill worse at its one job while
  // looking like a nicety.
  assert.strictEqual(says(step(null, '', QUEUE))[0], ISLES.label);
  // Same node, several turns apart -> byte-identical cue.
  let s = step(null, '', QUEUE).state;
  s = step(s, 'wrong', QUEUE).state;      // reveal
  s = step(s, 'compared', QUEUE).state;   // moves on
  const seen = [];
  for (let i = 0; i < 6; i += 1) {
    const r = step(s, 'wrong again', QUEUE);
    if (r.state.pinned === ISLES.id && r.state.state === STATE.ASKED) seen.push(says(r).pop());
    s = r.state;
    if (s.state === STATE.REVEALED) s = step(s, 'ok', QUEUE).state;
  }
  for (const cue of seen) assert.strictEqual(cue, ISLES.label, 'every rep shows the same cue');
});

// --- ruling 6: a first-try win banks immediately -------------------------------

test('a clean first try banks immediately with assistance none (ruling 6)', () => {
  const asked = step(null, '', QUEUE).state;
  const r = step(asked, 'coastlands and sea-rim peoples', QUEUE);
  // `turn` joined the rep contract in #271 as the idempotency key — asserted
  // against `asked.turn` rather than hardcoded, so this stays a check on the
  // ruling (assistance 'none' on a first try) and not on the counter.
  assert.deepStrictEqual(r.effects, [{
    type: 'rep', nodeId: ISLES.id, outcome: 'pass', assistanceLevel: 'none', turn: asked.turn,
  }]);
  assert.ok(r.state.banked.includes(ISLES.id));
  assert.deepStrictEqual(r.state.pending, {}, 'a first-try win books NO delayed pull');
});

test('a banked node is not re-asked, so the drill advances', () => {
  const asked = step(null, '', QUEUE).state;
  const r = step(asked, 'coastlands and sea-rim peoples', QUEUE);
  assert.strictEqual(r.state.pinned, KEDAR.id);
});

// --- the reveal (ruling 4, V-012, V-015) ---------------------------------------

test('a miss reveals as a SEPARATE emission and does not ask in the same turn (V-012)', () => {
  const asked = step(null, '', QUEUE).state;
  const r = step(asked, 'some far away place', QUEUE);
  assert.strictEqual(reveals(r).length, 1, 'the reveal is its own emission, not inlined');
  assert.strictEqual(reveals(r)[0].text, ISLES.canonicalText);
  assert.strictEqual(r.state.state, STATE.REVEALED);
  // Counter-example: emitting the next cue alongside the reveal.
  assert.ok(!says(r).some((t) => t.includes('Kedar')), 'no next cue rides along with the reveal');
});

test('the reveal books the delayed pull in the same operation (V-015)', () => {
  // Show and Pull cannot be decoupled: there is one code path that does both.
  const asked = step(null, '', QUEUE).state;
  const r = step(asked, 'some far away place', QUEUE);
  assert.ok(r.state.pending[ISLES.id], 'the missed node is queued for a scoring pull');
  assert.strictEqual(r.state.pending[ISLES.id].missCount, 1);
});

test('the post-reveal turn is NOT scored (ruling 4, V-013)', () => {
  // The learner compares their answer to the banked one. Whatever they say, no rep.
  // Counter-example: grading the compare turn — an echo of the revealed answer
  // would then bank as a win, which is exactly V-013's over-crediting.
  const asked = step(null, '', QUEUE).state;
  const revealed = step(asked, 'some far away place', QUEUE).state;
  const r = step(revealed, 'coastlands, sea-rim peoples', QUEUE); // a perfect echo
  assert.strictEqual(r.effects.length, 0, 'the compare turn logs no rep in either direction');
  assert.ok(!r.state.banked.includes(ISLES.id), 'an echo does not bank the node');
});

test('the node just revealed is never the next node asked (ruling 5)', () => {
  const asked = step(null, '', QUEUE).state;
  const revealed = step(asked, 'some far away place', QUEUE).state;
  const r = step(revealed, 'i see the difference', QUEUE);
  assert.notStrictEqual(r.state.pinned, ISLES.id, 'no immediate read-back');
  assert.strictEqual(r.state.state, STATE.ASKED);
});

// --- ruling 5 + 7: delayed, interleaved, discounted -----------------------------

test('the missed node returns only after the gap, and banks WEAKER (rulings 5 + 7)', () => {
  let s = step(null, '', QUEUE).state;                       // ask isles
  s = step(s, 'some far away place', QUEUE).state;           // miss -> reveal
  s = step(s, 'i see it now', QUEUE).state;                  // compare -> ask something else

  const seen = [];
  // Walk forward, missing nothing else, until isles comes back around.
  for (let i = 0; i < 6 && s.pinned !== ISLES.id; i += 1) {
    seen.push(s.pinned);
    s = step(s, 'deliberately wrong so nothing else banks fast', QUEUE).state;
    if (s.state === STATE.REVEALED) s = step(s, 'ok', QUEUE).state;
  }
  assert.strictEqual(s.pinned, ISLES.id, 'the missed node does come back');
  assert.ok(seen.length >= 1, 'at least one other node stood between reveal and pull (interleaved)');

  const turnBefore = s.turn;   // #271 — the rep carries the ENTRY turn, not the advanced one
  const r = step(s, 'coastlands, sea-rim peoples', QUEUE);
  assert.deepStrictEqual(r.effects, [{
    type: 'rep', nodeId: ISLES.id, outcome: 'pass', assistanceLevel: 'operational', turn: turnBefore,
  }], 'a RECOVERED win banks weaker than a first-try win');
  // Only THIS node's debt clears — the other nodes deliberately missed along the
  // way stay owed, which is V-014's guarantee.
  assert.strictEqual(r.state.pending[ISLES.id], undefined, 'the pull clears its own debt');
});

test('the requeue gap is at least one intervening turn', () => {
  const asked = step(null, '', QUEUE).state;
  const revealed = step(asked, 'wrong', QUEUE).state;
  assert.ok(
    revealed.pending[ISLES.id].requeueAt > revealed.turn + 1,
    'the pull cannot land on the turn right after the compare',
  );
  assert.strictEqual(REQUEUE_GAP >= 1, true);
});

// --- no penalty (Scott's rider) --------------------------------------------------

test('a non-attempt costs nothing in the ledger', () => {
  // Counter-example: routing "idk" through gradeAnswer, which would write a fail
  // rep and shorten the node's half-life for a shrug.
  const asked = step(null, '', QUEUE).state;
  const r = step(asked, 'idk', QUEUE);
  assert.strictEqual(r.effects.length, 0, 'no rep is written for a not-yet');
  assert.strictEqual(reveals(r).length, 1, 'but the answer is still shown');
  assert.ok(r.state.pending[ISLES.id], 'and the pull is still booked');
});

test('a genuine wrong answer DOES log the miss', () => {
  const asked = step(null, '', QUEUE).state;
  const r = step(asked, 'a totally different thing', QUEUE);
  assert.strictEqual(r.effects[0].outcome, 'fail');
});

// --- V-010: the cross-wire is unrepresentable -------------------------------------

test('grading always reads the PINNED node\'s canonical (V-010)', () => {
  // The learner gives the isles answer while Kedar is pinned. A cross-wire would
  // pass it; the pin makes that impossible. This is the exact V-010 transcript.
  let s = step(null, '', QUEUE).state;                 // isles pinned
  s = step(s, 'coastlands, sea-rim peoples', QUEUE).state;  // banked -> kedar pinned
  assert.strictEqual(s.pinned, KEDAR.id);

  const r = step(s, 'coastlands, sea-rim peoples', QUEUE);  // isles answer, kedar cue
  assert.strictEqual(r.effects[0].outcome, 'fail', 'graded against Kedar, not isles');
  assert.strictEqual(reveals(r)[0].text, KEDAR.canonicalText, 'and reveals Kedar');
});

test('the reverse direction is also correct — the real V-010 learner was right', () => {
  // "far away places" against the isles canonical is a miss on VERBATIM scope
  // (ruling 1), but it must be graded against isles, never against Kedar.
  const asked = step(null, '', QUEUE).state;
  const r = step(asked, 'far away places', QUEUE);
  assert.strictEqual(reveals(r)[0].nodeKey, 'lf_isles');
});

// --- V-011: exactly one move per turn ------------------------------------------

test('every turn makes exactly one move (V-011)', () => {
  // A move is: an ask, a reveal, or a close. Never two.
  let s = null;
  const inputs = ['', 'wrong', 'compare', 'coastlands sea-rim peoples', 'wrong again', 'ok'];
  for (const input of inputs) {
    const r = step(s, input, QUEUE);
    const revealCount = reveals(r).length;
    const asked = r.state.state === STATE.ASKED;
    const closed = r.state.state === STATE.DONE;
    assert.ok(revealCount <= 1, 'at most one reveal per turn');
    assert.ok(
      (revealCount === 1) !== (asked || closed),
      'a turn either reveals OR asks/closes — never both, never neither',
    );
    s = r.state;
  }
});

test('the turn counter advances exactly once per turn', () => {
  const a = step(null, '', QUEUE).state;
  const b = step(a, 'wrong', QUEUE).state;
  const c = step(b, 'compare', QUEUE).state;
  assert.strictEqual(a.turn, 1);
  assert.strictEqual(b.turn, 2);
  assert.strictEqual(c.turn, 3);
});

// --- V-014: nothing is dropped ---------------------------------------------------

test('a missed node is never abandoned even after the queue is exhausted (V-014)', () => {
  // Miss the only node, then run past the end of the queue. It must still come back.
  const one = [ISLES];
  let s = step(null, '', one).state;
  s = step(s, 'wrong', one).state;      // reveal
  s = step(s, 'compare', one).state;    // nothing else to ask -> may hold or close
  // Whatever it did, the debt is still on the books.
  assert.ok(s.pending[ISLES.id] || s.pinned === ISLES.id, 'the missed node is still owed');
});

test('closes cleanly when everything is banked', () => {
  let s = step(null, '', QUEUE).state;
  for (const n of QUEUE) {
    assert.strictEqual(s.pinned, n.id);
    s = step(s, n.canonicalText, QUEUE).state;
  }
  assert.strictEqual(s.state, STATE.DONE);
  assert.strictEqual(s.banked.length, 3);
});

// --- state hydration -------------------------------------------------------------

test('hydrate repairs a corrupt or absent blob into a fresh session', () => {
  assert.deepStrictEqual(hydrate(null), initialState());
  assert.deepStrictEqual(hydrate('garbage'), initialState());
  assert.strictEqual(hydrate({ state: 'not-a-state', turn: 'x' }).state, STATE.IDLE);
});

test('hydrate preserves a well-formed blob', () => {
  const s = { turn: 4, state: STATE.ASKED, pinned: 'n-isles', pending: {}, banked: ['a'], served: ['a'] };
  assert.deepStrictEqual(hydrate(s), s);
});

test('a pinned node that vanished from the queue re-asks instead of grading stale', () => {
  // Counter-example: grading against a canonical the caller no longer supplied —
  // the mid-session equivalent of the cross-wire.
  const s = { turn: 3, state: STATE.ASKED, pinned: 'n-gone', pending: {}, banked: [], served: [] };
  const r = step(s, 'anything', QUEUE);
  assert.strictEqual(r.effects.length, 0, 'no rep written against a node we cannot see');
  assert.strictEqual(r.state.state, STATE.ASKED);
});

// --- pickNext directly -------------------------------------------------------------

test('pickNext prefers a due pending node over fresh ground (ruling 5)', () => {
  const s = {
    ...initialState(), turn: 9, served: [ISLES.id], pending: { [ISLES.id]: { requeueAt: 5, missCount: 1 } },
  };
  assert.strictEqual(pickNext(s, QUEUE).id, ISLES.id);
});

test('pickNext skips a pending node that is not due yet', () => {
  const s = {
    ...initialState(), turn: 2, served: [ISLES.id], pending: { [ISLES.id]: { requeueAt: 99, missCount: 1 } },
  };
  assert.strictEqual(pickNext(s, QUEUE).id, KEDAR.id, 'goes to fresh ground while the delay runs');
});

test('pickNext honors the exclusion of the just-revealed node', () => {
  const s = { ...initialState(), turn: 9, served: [], pending: { [ISLES.id]: { requeueAt: 1, missCount: 1 } } };
  assert.notStrictEqual(pickNext(s, QUEUE, ISLES.id).id, ISLES.id);
});
