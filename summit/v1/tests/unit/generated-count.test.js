// =====================================================================
// generated-count.test.js — #328, the elements-generated token
// =====================================================================
// WHAT THIS PINS. A within-principle progress signal that only ever climbs, and
// that is READ FROM THE RIGHT NUMBER. The failure this whole feature exists to
// prevent is silent and looks fine: a bar driven off Agent 3's posture slot
// renders nearly EMPTY at the moment the learner has nearly finished the arc,
// because posture falls as A3 descends. Scott's Isaiah 45 run is the case —
// generated 4/5, posture 2/5, same turn (session 67eab3f1, msg 17559).
//
// The counter-example for the whole file: parse `<k/n>` out of the identifier
// tag instead of the dedicated marker. Every test below still compiles, several
// still pass, and the product ships a bar that runs backwards.

const test = require('node:test');
const assert = require('node:assert');
const {
  parseGeneratedCount,
  stripGeneratedMarker,
  reconcileGeneratedCount,
} = require('../../lib/generated-count');

// A realistic A3 turn head: principle marker, then the generation marker, then
// the identifier tag carrying the POSTURE slot — which must never be mistaken
// for the generation count.
function turn(generated, posture, body = 'So what holds those two together?') {
  return `⟦2/6⟧⟨${generated}⟩[Agent 3 — August 20 — Core Loop — Build — ${posture} — Apply]\n\n${body}`;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

test('reads the generation marker, not the posture slot', () => {
  // The load-bearing assertion in this file. Scott's exact numbers.
  assert.deepStrictEqual(parseGeneratedCount(turn('4/5', '2/5')), { g: 4, n: 5 });
});

test('an absent marker is null, never an error', () => {
  // Every prompt older than #328, and every salvaged turn. Same posture the
  // ⟦n/N⟧ marker already takes when it is missing.
  assert.strictEqual(parseGeneratedCount('⟦2/6⟧[Agent 3 — Core Loop]\n\nWhy?'), null);
  assert.strictEqual(parseGeneratedCount(''), null);
  assert.strictEqual(parseGeneratedCount(undefined), null);
});

test('a zero denominator is refused', () => {
  // n = 0 makes every downstream ratio meaningless rather than merely wrong, and
  // a 0/0 bar has no honest rendering. Better to have no signal than a fake one.
  assert.strictEqual(parseGeneratedCount('⟨0/0⟩ hello'), null);
});

test('a marker buried in body prose is ignored', () => {
  // COUNTER-EXAMPLE: drop the HEAD_CHARS bound and scan the whole message. A
  // learner quoting "⟨9/9⟩" — or A3 discussing a fraction — silently completes
  // the progress bar.
  const buried = `⟦1/6⟧[Agent 3 — Core Loop]\n\n${'x'.repeat(300)} ⟨9/9⟩ more prose`;
  assert.strictEqual(parseGeneratedCount(buried), null);
});

test('0 generated is a real reading, not an absent one', () => {
  // The first turn of every principle. It must be distinguishable from "A3 said
  // nothing", because 0 means the bar should sit at empty and null means it
  // should not move at all.
  assert.deepStrictEqual(parseGeneratedCount(turn('0/5', '5/5')), { g: 0, n: 5 });
});

// ---------------------------------------------------------------------------
// Stripping
// ---------------------------------------------------------------------------

test('the marker never reaches the learner', () => {
  assert.strictEqual(stripGeneratedMarker('⟨3/5⟩Hello there'), 'Hello there');
});

test('stripping leaves a marker that is not at the head alone', () => {
  const s = 'Real prose ⟨3/5⟩ still prose';
  assert.strictEqual(stripGeneratedMarker(s), s);
});

// ---------------------------------------------------------------------------
// Reconciliation — the honesty rules
// ---------------------------------------------------------------------------

test('a normal climb is accepted untouched', () => {
  const r = reconcileGeneratedCount({ prev: 2, parsed: { g: 4, n: 5 } });
  assert.deepStrictEqual(r, { g: 4, n: 5, adjusted: false, reason: 'none' });
});

test('a FALLING count is clamped forward and flagged', () => {
  // Scott: the number only climbs. A bar running backward is the exact failure
  // #328 kills. The clamp is a floor, not a cure — `reason` is what tells us his
  // prompt needs the real fix.
  const r = reconcileGeneratedCount({ prev: 4, parsed: { g: 2, n: 5 } });
  assert.strictEqual(r.g, 4);
  assert.strictEqual(r.adjusted, true);
  assert.strictEqual(r.reason, 'monotonic');
});

test('a count past the denominator is capped at n', () => {
  const r = reconcileGeneratedCount({ prev: 0, parsed: { g: 9, n: 5 } });
  assert.strictEqual(r.g, 5);
  assert.strictEqual(r.reason, 'ceiling');
});

test('Bridge Forward resets the floor to 0', () => {
  // COUNTER-EXAMPLE, and the subtle one: reset on the count DROPPING rather than
  // on the principle marker advancing. A legitimate reset then reads as a
  // monotonic violation and gets clamped to the previous principle's total —
  // pinning the new principle's bar at full for the rest of the session.
  const r = reconcileGeneratedCount({ prev: 5, parsed: { g: 0, n: 4 }, principleAdvanced: true });
  assert.strictEqual(r.g, 0);
  assert.strictEqual(r.reason, 'none');
});

test('without Bridge Forward the same drop IS clamped', () => {
  // The positive/negative pair for the test above — a reset and a violation look
  // identical from inside the function, so only the marker tells them apart.
  //
  // This case ALSO pins the clamp order, which is why the denominator shrank
  // here. Flooring to prev=5 against n=4 would render a 125% bar, so the ceiling
  // runs last and the bar lands full at 4/4. COUNTER-EXAMPLE: swap the two
  // clamps in reconcileGeneratedCount and this returns g=5, n=4.
  const r = reconcileGeneratedCount({ prev: 5, parsed: { g: 0, n: 4 }, principleAdvanced: false });
  assert.strictEqual(r.g, 4);
  assert.strictEqual(r.reason, 'monotonic+ceiling');
});

test('nothing parsed means nothing recorded', () => {
  assert.strictEqual(reconcileGeneratedCount({ prev: 3, parsed: null }), null);
  assert.strictEqual(reconcileGeneratedCount(), null);
});

test('the whole chain holds on Scott\'s Isaiah turn', () => {
  // End to end on the real case: posture 2/5 in the tag, generated 4/5 in the
  // marker, bar reads 4/5.
  const text = turn('4/5', '2/5');
  const r = reconcileGeneratedCount({ prev: 3, parsed: parseGeneratedCount(text) });
  assert.deepStrictEqual(r, { g: 4, n: 5, adjusted: false, reason: 'none' });
});
