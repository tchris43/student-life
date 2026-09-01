// Tests for the SLOT-AND-ORDER matcher (shared-todo #325) in lib/fluency-grader.js.
//
// Scott's WRONG-case, which every test here defends against: "a whole-string match
// fails the entire movement over one dropped article and cannot say which leaf
// broke." The load-bearing property is PER-SLOT SIGNAL — the queue has to learn
// exactly which leaf is weak, not just that the movement went badly.
//
// Two grains, two functions:
//   gradeSlots    — one movement. Leaves match as an UNORDERED SET (#325: no
//                   intra-movement order is stored in v1).
//   gradeSequence — a cumulative session. Movement-to-movement order is STRICT.
//
// Every test names the counter-example it defends: the code change that turns it red.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { gradeSlots, gradeSequence } = require('../../lib/fluency-grader.js');

// A movement's leaves, in authored order. Shaped like the real carve on scope
// baee2201 (trunk `unit_1_servant_presented`, three leaves under it).
const UNIT_1 = [
  { nodeKey: 'bruised_reed_smoking_flax', canonicalText: 'A bruised reed he will not break' },
  { nodeKey: 'mishpat_three_uses', canonicalText: 'Mishpat carries three distinct uses' },
  { nodeKey: 'servant_credentials', canonicalText: 'The servant credentials are named upfront' },
];

const bySlot = (verdict, nodeKey) => verdict.slots.find((s) => s.nodeKey === nodeKey);

// --- the generous half: the wrapper still comes off, per slot -----------------

test('a dropped article marks nothing — that slot passes and so does the movement', () => {
  // Scott's RIGHT-case for #325, at slot grain. The learner drops "A" from leaf 1.
  // Counter-example: whole-string matching, or per-slot matching that compares raw
  // strings instead of routing through contentWords().
  const v = gradeSlots(
    'bruised reed he will not break. Mishpat carries three distinct uses. '
    + 'The servant credentials are named upfront.',
    UNIT_1,
  );
  assert.strictEqual(bySlot(v, 'bruised_reed_smoking_flax').pass, true);
  assert.strictEqual(v.pass, true);
});

test('leaves may be produced in any order within a movement', () => {
  // #325's Scott-raised edge: within-movement leaves carry NO stored order, so v1
  // must not enforce sequence inside a movement.
  // Counter-example: zipping the produced text against the slots positionally.
  const v = gradeSlots(
    'The servant credentials are named upfront. Mishpat carries three distinct uses. '
    + 'A bruised reed he will not break.',
    UNIT_1,
  );
  assert.strictEqual(v.pass, true);
});

// --- the strict half: per-slot signal ----------------------------------------

test('a dropped content word fails ONE slot and names it, leaving the others clean', () => {
  // Scott's WRONG-case, inverted: the matcher must be able to say WHICH leaf broke.
  // "distinct" is dropped from leaf 2 only.
  // Counter-example: returning a single movement-wide boolean with no per-slot rows.
  const v = gradeSlots(
    'A bruised reed he will not break. Mishpat carries three uses. '
    + 'The servant credentials are named upfront.',
    UNIT_1,
  );
  assert.strictEqual(v.pass, false);
  assert.strictEqual(bySlot(v, 'mishpat_three_uses').pass, false);
  assert.ok(bySlot(v, 'mishpat_three_uses').missing.includes('distinct'));
  assert.strictEqual(bySlot(v, 'bruised_reed_smoking_flax').pass, true);
  assert.strictEqual(bySlot(v, 'servant_credentials').pass, true);
  // The failing slots are the demotion list the queue acts on.
  assert.deepStrictEqual(v.slots.filter((s) => !s.pass).map((s) => s.nodeKey), ['mishpat_three_uses']);
});

test('an empty production fails every slot rather than vacuously passing', () => {
  // Counter-example: treating an empty produced-word pool as "nothing missing".
  const v = gradeSlots('', UNIT_1);
  assert.strictEqual(v.pass, false);
  assert.strictEqual(v.slots.filter((s) => s.pass).length, 0);
});

// --- the shared spent-word pool (spec fork 5, [ASSUMED] pending Scott) --------

const SHARED_WORD = [
  { nodeKey: 'servant_presented', canonicalText: 'servant presented' },
  { nodeKey: 'servant_commissioned', canonicalText: 'servant commissioned' },
];

test('one produced word cannot satisfy two slots', () => {
  // The learner says "servant" ONCE but names both predicates. Exactly one slot may
  // claim it; the other is genuinely missing a content word.
  // Counter-example: grading each slot independently against the full text — both
  // slots would then pass, and the queue would learn nothing was weak.
  const v = gradeSlots('servant presented commissioned', SHARED_WORD);
  assert.strictEqual(v.slots.filter((s) => s.pass).length, 1);
  assert.strictEqual(v.pass, false);
});

const LENGTH_ORDER = [
  { nodeKey: 'covenant_short', canonicalText: 'covenant' },
  { nodeKey: 'covenant_of_people', canonicalText: 'covenant of the people given as light' },
];

test('the LONGEST canonical consumes first, so the most specific leaf keeps its own words', () => {
  // The learner produces the long leaf verbatim and never produces the short one.
  // Longest-first: the long slot claims "covenant" and passes; the short slot is
  // correctly marked missing. Shortest-first would invert this — the one-word leaf
  // would steal "covenant" and the five-word leaf would fail, blaming the wrong leaf.
  // Counter-example: sorting the slots by ascending expected-word count, or leaving
  // them in authored order.
  const v = gradeSlots('covenant of the people given as light', LENGTH_ORDER);
  assert.strictEqual(bySlot(v, 'covenant_of_people').pass, true);
  assert.strictEqual(bySlot(v, 'covenant_short').pass, false);
});

test('a slot whose canonical has no content words is ungradable, not a free pass', () => {
  // Mirrors gradeAnswer's guard. The canonical-gate (#267) should keep such a leaf
  // out of the queue entirely, so this is a guard rather than a path.
  // Counter-example: `missing.length === 0` alone as the pass test.
  const v = gradeSlots('anything at all', [{ nodeKey: 'blank', canonicalText: '   ' }]);
  assert.strictEqual(bySlot(v, 'blank').pass, false);
  assert.strictEqual(bySlot(v, 'blank').ungradable, true);
  assert.strictEqual(v.pass, false);
});

// --- fork 3: order is NOT judgeable at movement grain in v1 -------------------

test('a movement never reports an order failure — v1 has no intra-movement order', () => {
  // The spec's [SCOTT] fork 3, pinned as a test so the day someone adds a leaf
  // order_index, this goes red and forces the decision to be made deliberately.
  // Counter-example: adding a positional check inside gradeSlots.
  const v = gradeSlots(
    'The servant credentials are named upfront. Mishpat carries three distinct uses. '
    + 'A bruised reed he will not break.',
    UNIT_1,
  );
  assert.strictEqual(v.failureMode, null);
});

// --- gradeSequence: movement-to-movement order IS strict ---------------------

const SESSION = [
  {
    nodeKey: 'unit_1_servant_presented',
    label: 'The Servant Presented',
    leaves: [{ nodeKey: 'bruised_reed', canonicalText: 'bruised reed unbroken' }],
  },
  {
    nodeKey: 'unit_2_servant_commissioned',
    label: 'The Servant Commissioned',
    leaves: [{ nodeKey: 'isles_await', canonicalText: 'isles await instruction' }],
  },
  {
    nodeKey: 'unit_3_new_song',
    label: 'The New Song',
    leaves: [{ nodeKey: 'kedar', canonicalText: 'kedar villages lift voices' }],
  },
];

test('movements produced in order pass, with the sequence explicitly OK', () => {
  const v = gradeSequence(
    'bruised reed unbroken. isles await instruction. kedar villages lift voices.',
    SESSION,
  );
  assert.strictEqual(v.pass, true);
  assert.strictEqual(v.sequenceOk, true);
  assert.strictEqual(v.failureMode, null);
});

test('movements produced 1, 3, 2 fail on SEQUENCE while every leaf still passes', () => {
  // Spec AC7. This is the ONLY grain where Scott's order/association failure mode
  // is detectable in v1 — the whole reason fork 3 matters.
  // Counter-example: dropping the monotonicity check, or grading the session as one
  // flat unordered set like a movement.
  const v = gradeSequence(
    'bruised reed unbroken. kedar villages lift voices. isles await instruction.',
    SESSION,
  );
  assert.strictEqual(v.sequenceOk, false);
  assert.strictEqual(v.pass, false);
  assert.strictEqual(v.failureMode, 'order');
  // Every leaf is individually fine — that is what makes it an ASSOCIATION failure
  // and routes the demotion to the movement rung rather than to any leaf.
  assert.strictEqual(v.slots.filter((s) => s.pass).length, 3);
});

test('when content AND order both break, the failure is CONTENT', () => {
  // [ASSUMED] — a missing leaf makes the sequence unjudgeable, so content takes
  // precedence and only the weak leaf is demoted. Not sourced from Scott.
  // Counter-example: checking sequence before content, which would re-drill the
  // movement association while leaving the genuinely-missing leaf strong.
  const v = gradeSequence(
    'bruised reed unbroken. kedar villages lift. isles await instruction.',
    SESSION,
  );
  assert.strictEqual(v.failureMode, 'content');
  assert.strictEqual(bySlot(v, 'kedar').pass, false);
});

test('a movement the learner never produced at all is a content failure, not an order one', () => {
  // Counter-example: computing the order check over movements with no matched words,
  // which would read a missing movement as a scrambled one.
  const v = gradeSequence('bruised reed unbroken. isles await instruction.', SESSION);
  assert.strictEqual(v.failureMode, 'content');
  assert.strictEqual(bySlot(v, 'kedar').pass, false);
});

test('gradeSequence reports per-movement rows as well as per-slot rows', () => {
  // The escalation engine demotes at two different grains off one verdict, so both
  // groupings have to leave the matcher.
  // Counter-example: returning only the flat slot list and making the caller regroup.
  const v = gradeSequence(
    'bruised reed unbroken. isles await instruction. kedar villages lift voices.',
    SESSION,
  );
  assert.strictEqual(v.units.length, 3);
  assert.strictEqual(v.units[0].nodeKey, 'unit_1_servant_presented');
  assert.strictEqual(v.units[0].pass, true);
});

// =============================================================================
// INTENT-CHECK FINDINGS on 921dc49 — six verified defects, Taylor ruled 2026-09-01.
// Each of these was RED against 921dc49 and names the wrong behavior it replaces.
// =============================================================================

// --- finding 1: a recurring word must not invert the sequence check ----------

const RECURRING = [
  { nodeKey: 'unit_1', label: 'Servant Presented', leaves: [{ nodeKey: 'a', canonicalText: 'servant' }] },
  { nodeKey: 'unit_2', label: 'Isles', leaves: [{ nodeKey: 'b', canonicalText: 'isles await instruction' }] },
  { nodeKey: 'unit_3', label: 'New Song', leaves: [{ nodeKey: 'c', canonicalText: 'great servant song sung loudly' }] },
];

test('a word that recurs across movements does not invert the order check', () => {
  // THE BUG 921dc49 SHIPPED: "servant" appears in movements 1 and 3 — the shape of
  // the real baee2201 carve (Servant Presented / Servant Commissioned). Longest-first
  // pooling served movement 3 first, it claimed the FIRST "servant" at index 0, and a
  // perfectly-ordered recitation graded as failureMode 'order' — which under Scott's
  // rule re-drills the movement association on a learner who did it right.
  // Counter-example: deriving the order check from the content pool's consumption
  // indices (min OR median) instead of from its own left-to-right pass.
  const v = gradeSequence(
    'servant. isles await instruction. great servant song sung loudly.',
    RECURRING,
  );
  assert.strictEqual(v.pass, true);
  assert.strictEqual(v.sequenceOk, true);
  assert.strictEqual(v.failureMode, null);
});

test('the order check still catches a scramble when words recur', () => {
  // The positive above must not have been bought by disabling the check.
  // Counter-example: making sequenceOk unconditionally true.
  const v = gradeSequence(
    'great servant song sung loudly. isles await instruction. servant.',
    RECURRING,
  );
  assert.strictEqual(v.sequenceOk, false);
  assert.strictEqual(v.failureMode, 'order');
});

// --- finding 2: a fuzzy match must not steal another leaf's word -------------

test('an exact match outranks another slot\'s fuzzy claim on the same word', () => {
  // THE BUG: "prophecy" is within one edit of "prophesy", so the longer slot served
  // first claimed the learner's "prophesy" and passed, while the leaf they ACTUALLY
  // produced was marked weak. Both verdicts inverted, and the queue demoted the
  // wrong leaf. Impossible in gradeAnswer — only pooling creates it.
  // Counter-example: a single consumption round that accepts a fuzzy hit before
  // every slot has had its exact claims.
  const v = gradeSlots('prophesy spoken', [
    { nodeKey: 'A', canonicalText: 'prophecy spoken' },
    { nodeKey: 'B', canonicalText: 'prophesy' },
  ]);
  assert.strictEqual(bySlot(v, 'B').pass, true);
  assert.strictEqual(bySlot(v, 'A').pass, false);
});

test('a genuine typo is still forgiven when no other slot wants the word', () => {
  // The exact-first rounds must not have turned the typo budget off.
  // Counter-example: dropping the fuzzy round entirely.
  const v = gradeSlots('coastlnds peoples', [{ nodeKey: 'x', canonicalText: 'coastlands peoples' }]);
  assert.strictEqual(bySlot(v, 'x').pass, true);
});

// --- finding 3: a shrug is not a movement-wide failure -----------------------

test('a non-attempt at movement grain is flagged, not scored as a wipeout', () => {
  // Scott's no-penalty rider: a shrug must never damage the ledger. The leaf rung
  // guards this (fluency-drill-machine isNonAttempt); nothing carried it up, so
  // gradeSlots('idk') failed every leaf in the movement.
  // Counter-example: removing the nonAttempt flag and letting the caller infer it.
  const v = gradeSlots('idk', UNIT_1);
  assert.strictEqual(v.nonAttempt, true);
  assert.strictEqual(v.pass, false);
  assert.strictEqual(v.failureMode, null, 'a shrug demotes nothing');
});

test('a real attempt is never flagged as a non-attempt', () => {
  // Counter-example: an over-broad non-attempt regex.
  assert.strictEqual(gradeSlots('A bruised reed he will not break', UNIT_1).nonAttempt, false);
});

// --- findings 4 and 5: ungradable is its own answer --------------------------

test('an empty slot list is ungradable, not a content failure', () => {
  // The one input where pass and failureMode disagreed: 'content' asserts a claim
  // about the learner's production that no slot supports, and a caller demoting
  // "every failing slot" demotes nothing.
  // Counter-example: failureMode: pass ? null : 'content'.
  const v = gradeSlots('anything', []);
  assert.strictEqual(v.pass, false);
  assert.strictEqual(v.failureMode, 'ungradable');
});

test('a movement with no leaves is ungradable rather than failed', () => {
  // 921dc49 reported units[1].pass === false while the session reported pass === true
  // — the two grains contradicting each other on one verdict. Whichever the engine
  // read decided if that movement was demoted forever on a clean session.
  // Counter-example: pass: mine.length > 0 && mine.every(...).
  const v = gradeSequence('servant', [
    { nodeKey: 'u1', leaves: [{ nodeKey: 'a', canonicalText: 'servant' }] },
    { nodeKey: 'u2', leaves: [] },
  ]);
  assert.strictEqual(v.units[1].pass, null);
  assert.strictEqual(v.units[1].ungradable, true);
  assert.strictEqual(v.pass, true, 'an empty movement does not fail the session');
});

// --- finding 6: sequenceOk must not outlive the content-precedence rule ------

test('sequenceOk is null when content already failed', () => {
  // The content-beats-order precedence lived only in failureMode, so a caller
  // reading sequenceOk directly double-demoted: the weak leaf AND the association.
  // Counter-example: returning the computed boolean regardless of contentOk.
  const v = gradeSequence('bruised reed unbroken. kedar villages lift. isles await instruction.', SESSION);
  assert.strictEqual(v.failureMode, 'content');
  assert.strictEqual(v.sequenceOk, null);
});
