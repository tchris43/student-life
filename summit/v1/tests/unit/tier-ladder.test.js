// Tests for lib/tier-ladder.js — Taylor's five-tier ladder.
//
// These are CHARACTERIZATION tests over brand-new code, so the "must fail first"
// rule does not apply. The substitute discipline is a counter-example per test:
// each one names the edit that turns it red. If a test below has no counter-example
// it pins nothing and should be deleted.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const L = require('../../lib/tier-ladder');
const { MECHANISM: M, INDEPENDENCE: I } = L;

// A learner who cleanly clears every gate. Tests below vary ONE field from this so
// a failure names its own cause instead of "some combination broke".
const MASTER = { mechanism: M.DERIVED, correct: true, independence: I.COLD, transfer: true };

// ── Gate 1: mechanism ─────────────────────────────────────────────────────────

test('no chain at all → Practicing', () => {
  // CE: change the first gate to `< NONE` and this returns Forming.
  assert.equal(L.fromDimensions({ ...MASTER, mechanism: M.NONE }).key, 'practicing');
});

test('almost derives it → Forming', () => {
  // CE: collapse PARTIAL into DERIVED and this becomes Mastery.
  assert.equal(L.fromDimensions({ ...MASTER, mechanism: M.PARTIAL }).key, 'forming');
});

test('mechanism gate runs BEFORE correctness — a wrong answer with no chain is still Practicing', () => {
  // The two gates must not be reordered: below DERIVED there is no chain to be
  // right about, so correctness must not be consulted.
  // CE: move the correctness gate above the mechanism gate and this returns Forming.
  assert.equal(
    L.fromDimensions({ mechanism: M.NONE, correct: false, independence: I.SCAFFOLDED }).key,
    'practicing',
  );
});

// ── Gate 2: correctness (Taylor ruled 2026-09-01) ─────────────────────────────

test('a WRONG answer caps at Forming however clean the reasoning', () => {
  // The whole point of the correctness gate: a confidently-wrong learner who
  // derived cold and transferred must NOT read as Mastery.
  // CE: delete the `if (!d.correct)` gate and this returns Mastery.
  assert.equal(L.fromDimensions({ ...MASTER, correct: false }).key, 'forming');
});

test('correctness is REQUIRED — a caller who forgets it throws rather than being promoted', () => {
  // Defaulting `correct` to true would silently promote every forgetful caller,
  // which is exactly what this gate exists to prevent.
  // CE: give `correct` a default of true and this stops throwing.
  const { correct, ...withoutCorrect } = MASTER;
  assert.throws(() => L.fromDimensions(withoutCorrect), TypeError);
  assert.throws(() => L.fromDimensions({ ...MASTER, correct: 'yes' }), TypeError);
});

// ── Separator 1: independence ─────────────────────────────────────────────────

test('derives after a nudge → Core', () => {
  // CE: treat NUDGED as COLD and this becomes Advanced.
  assert.equal(L.fromDimensions({ ...MASTER, independence: I.NUDGED }).key, 'core');
});

test('heavy scaffolding still reaches Core — the chain was produced', () => {
  // Taylor's ladder separates on cold-vs-not, not on how big the nudge was. A
  // learner who got there with substantial help has still derived it.
  // CE: add a SCAFFOLDED → Forming branch and this goes red.
  assert.equal(L.fromDimensions({ ...MASTER, independence: I.SCAFFOLDED }).key, 'core');
});

test('derives cold, no transfer → Advanced', () => {
  // CE: make transfer default to true and this becomes Mastery.
  assert.equal(L.fromDimensions({ ...MASTER, transfer: false }).key, 'advanced');
});

// ── Separator 2: transfer ─────────────────────────────────────────────────────

test('cold + transfer → Mastery', () => {
  // CE: drop the transfer branch and this returns Advanced.
  assert.equal(L.fromDimensions(MASTER).key, 'mastery');
});

test('NOT TESTED and NOT PASSED are the same outcome — no proration, no assumption', () => {
  // Taylor ruled transfer is a bonus that can only help: an untested learner must
  // not be prorated up, and must not be penalised below where they already stand.
  // CE: prorate an absent transfer from the other dimensions and these diverge.
  const untested = L.fromDimensions({ ...MASTER, transfer: undefined }).key;
  const failed = L.fromDimensions({ ...MASTER, transfer: false }).key;
  assert.equal(untested, 'advanced');
  assert.equal(untested, failed);
});

test('transfer cannot promote a learner who still needs a nudge (#348 fork B)', () => {
  // OPEN with Scott. As written, Mastery requires cold derivation AND transfer.
  // If he rules that transfer promotes, this test is the one that must change --
  // deliberately, not by accident.
  // CE: move the transfer branch above the independence branch and this returns Mastery.
  assert.equal(L.fromDimensions({ ...MASTER, independence: I.NUDGED, transfer: true }).key, 'core');
});

// ── The bar ───────────────────────────────────────────────────────────────────

test('Core is the bar; Forming and Practicing are below it', () => {
  // CE: set BAR to 'forming' and the first two assertions flip.
  assert.equal(L.meetsBar('practicing'), false);
  assert.equal(L.meetsBar('forming'), false);
  assert.equal(L.meetsBar('core'), true);
  assert.equal(L.meetsBar('advanced'), true);
  assert.equal(L.meetsBar('mastery'), true);
});

test('an unknown tier throws rather than quietly reading as below the bar', () => {
  // A typo'd key returning false would look exactly like a struggling learner.
  // CE: return `KEYS.indexOf(t) >= KEYS.indexOf(BAR)` without the -1 check.
  assert.throws(() => L.meetsBar('mastry'), RangeError);
});

// ── Ordering ──────────────────────────────────────────────────────────────────

test('compare orders weakest-first and is usable as a sort comparator', () => {
  // CE: reverse the subtraction and the sorted order inverts.
  assert.ok(L.compare('practicing', 'mastery') < 0);
  assert.ok(L.compare('mastery', 'core') > 0);
  assert.equal(L.compare('core', 'core'), 0);
  assert.deepEqual(
    ['advanced', 'practicing', 'mastery', 'core', 'forming'].sort(L.compare),
    ['practicing', 'forming', 'core', 'advanced', 'mastery'],
  );
});

// ── The bridge (placeholder cutoffs) ──────────────────────────────────────────

test('fromScore is monotonic — a higher score never yields a weaker tier', () => {
  // The one property that must hold whatever the cutoffs end up being. This test
  // survives Scott re-ruling every number in CUTOFFS, which is the point.
  // CE: swap two cutoff values so the bands overlap and this goes red.
  let prev = 'practicing';
  for (let s = 0; s <= 100; s += 1) {
    const cur = L.fromScore(s).key;
    assert.ok(L.compare(cur, prev) >= 0, `score ${s} produced ${cur} after ${prev}`);
    prev = cur;
  }
});

test('fromScore covers the whole 0-100 range', () => {
  // CE: raise the practicing floor above 0 and the endpoints stop resolving.
  assert.equal(L.fromScore(0).key, 'practicing');
  assert.equal(L.fromScore(100).key, 'mastery');
});

test('fromScore rejects a non-number rather than silently bucketing it', () => {
  // `undefined` quietly landing in Practicing would mislabel an unscored learner
  // as the weakest tier.
  // CE: coerce with Number(score) and these stop throwing.
  assert.throws(() => L.fromScore(undefined), TypeError);
  assert.throws(() => L.fromScore(null), TypeError);
  assert.throws(() => L.fromScore('72'), TypeError);
  assert.throws(() => L.fromScore(NaN), TypeError);
});

// ── Shape ─────────────────────────────────────────────────────────────────────

test('the ladder is five tiers, ordered, with stable keys and learner-facing text', () => {
  // Reynolds still confirms the NAMES; the KEYS are what gets stored, so a label
  // change must not silently become a data migration.
  // CE: rename a key without renaming it at the call sites and this goes red.
  assert.equal(L.LADDER.length, 5);
  assert.deepEqual(L.KEYS, ['practicing', 'forming', 'core', 'advanced', 'mastery']);
  for (const t of L.LADDER) {
    assert.equal(typeof t.label, 'string');
    assert.ok(t.label.length > 0);
    assert.ok(t.learner.length > 0, `${t.key} needs learner-facing text`);
  }
});

// ── The bar, pinned to the Scorer prompt ──────────────────────────────────────
// THIS IS THE CONTRACT TEST for the 2026-09-22 re-anchor. The cutoffs are data and
// Scott may re-rule them, but the ladder must never again disagree with the
// instrument that produces the number it reads. If prompts/agent_scorer.md moves
// its "ready to advance" anchor off 70, this test is the thing that has to be
// updated deliberately rather than discovered by a learner.
test('Core starts at exactly 70 — the Scorer prompt\'s "ready to advance" anchor', () => {
  // CE: restore the old cutoffs (core: 60) and both of the first two go red —
  // 69 reads as Core, which is the exact bug the re-anchor fixed.
  assert.equal(L.CUTOFFS.core, 70);
  assert.equal(L.fromScore(69).key, 'forming');
  assert.equal(L.fromScore(70).key, 'core');
  assert.equal(L.meetsBar(L.fromScore(70).key), true);
  assert.equal(L.meetsBar(L.fromScore(69).key), false);
});

test('every cutoff sits on a named anchor from the Scorer scale', () => {
  // The four anchors in agent_scorer.md "The Scale": 60 = correctness threshold,
  // 70 = ready to advance, 80 = holds-under-pressure floor, 90 = expert.
  // CE: change any cutoff to a number the prompt does not name and this goes red.
  assert.deepEqual({ ...L.CUTOFFS }, { forming: 60, core: 70, advanced: 80, mastery: 90 });
});

test('a score the Scorer calls incorrect can never reach Core', () => {
  // agent_scorer.md: "an incorrect one, 60 and below." fromDimensions Gate 2 caps a
  // wrong answer at Forming; the bridge must not contradict it.
  // CE: set CUTOFFS.core below 61 and 60 starts resolving to Core.
  for (let s = 0; s <= 60; s += 1) {
    assert.equal(L.meetsBar(L.fromScore(s).key), false, `score ${s} reached the bar`);
  }
});
