// Unit tests for probe-progress.js — reading the Prober's area counter out of the
// leading tag it emits, so the learner can see how far through a probe they are.
//
// WHY THIS EXISTS. Taylor's 2026-07-31 Quick Scan on Reynolds' material: "It would
// be nice to have something to know how much progress through the probe we have
// made." Nothing in the code knows which area the Prober is on — only the Prober
// does. So the Prober is being asked (shared-todo #220) to append a counter to the
// bracketed tag it ALREADY puts at the front of every turn:
//
//     [Gap-Finder - Probe | area 3 of 6] So, looking at that tree...
//
// That tag is already stripped from the learner's view and from the persisted
// transcript, so nothing here changes what anyone reads or what the Scorer grades.
//
// SHIPS DARK. Scott's prompt edit has not landed. Until it does, every real turn
// hits the "no counter → null" path and the UI renders nothing — which is exactly
// today's behavior. These tests are what proves that.
//
// Run: node --test tests/unit/probe-progress.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { parseProbeProgress, nextProgressState } = require('../../public/probe-progress.js');

// ── The dark path: today's traffic, unchanged ────────────────────────
// Counter-example: a parser that guessed a number out of ordinary prose would
// light the bar up on every existing probe with a meaningless value.

test('a turn with no tag at all → null', () => {
  assert.equal(parseProbeProgress('So, looking at that tree, what is the total?'), null);
});

test("today's tag, with no counter in it → null", () => {
  assert.equal(parseProbeProgress('[Gap-Finder - Probe] Say more about that.'), null);
  assert.equal(parseProbeProgress('[Probe SEED — Problem] What is the marginal cost?'), null);
  assert.equal(parseProbeProgress('[Pre-Test — Probe] Show your work.'), null);
});

test('non-string / empty input → null', () => {
  assert.equal(parseProbeProgress(null), null);
  assert.equal(parseProbeProgress(undefined), null);
  assert.equal(parseProbeProgress(''), null);
  assert.equal(parseProbeProgress(42), null);
});

// ── The counter, once Scott's prompt emits it ────────────────────────

test('reads "area N of M" out of a Gap-Finder tag', () => {
  assert.deepEqual(
    parseProbeProgress('[Gap-Finder - Probe | area 3 of 6] So, looking at that tree...'),
    { current: 3, total: 6, unit: 'area' },
  );
});

test('reads "problem N of M" out of a Pre-Test tag', () => {
  assert.deepEqual(
    parseProbeProgress('[Pre-Test - Probe | problem 2 of 3] Show your work.'),
    { current: 2, total: 3, unit: 'problem' },
  );
});

// The ask gave Scott two acceptable spellings; a prompt is prose, not an API.
test('accepts the slash spelling too', () => {
  assert.deepEqual(parseProbeProgress('[Gap-Finder - Probe | area 3/6] ...'), { current: 3, total: 6, unit: 'area' });
});

// Pre-Test has no configured length. The ask says a missing total is fine and a
// WRONG total is worse — so this must parse, with total null, not be discarded.
test('a count with no total parses with total null', () => {
  assert.deepEqual(parseProbeProgress('[Pre-Test - Probe | problem 2] ...'), { current: 2, total: null, unit: 'problem' });
});

// Counter-example: an implementation that scanned the whole message would match
// a learner's own words quoted back, or "step 2 of 3" inside real teaching prose.
test('only the LEADING tag is read, never the body', () => {
  assert.equal(parseProbeProgress('Right — so on area 2 of 3 of the proof, what happens?'), null);
  assert.deepEqual(
    parseProbeProgress('[Gap-Finder - Probe | area 1 of 4] and on area 9 of 9 later in the sentence'),
    { current: 1, total: 4, unit: 'area' },
  );
});

// ── Streaming: the tag arrives a character at a time ─────────────────
// Counter-example: a parser requiring the closing ] would show nothing until the
// whole tag landed; one that parsed too eagerly would read "area 1" out of
// "area 1|2 of 6" mid-token and flash a wrong number.

test('a half-arrived tag yields nothing yet', () => {
  assert.equal(parseProbeProgress('[Gap-Finder - Probe | area'), null);
  assert.equal(parseProbeProgress('[Gap-Finder - Probe | area 3 of'), null);
});

test('parses as soon as both numbers are present, before the closing bracket', () => {
  assert.deepEqual(parseProbeProgress('[Gap-Finder - Probe | area 3 of 6'), { current: 3, total: 6, unit: 'area' });
});

// ── nextProgressState: what the UI actually shows ────────────────────
// Taylor's stated preference in the Scott ask: the number must never go backwards.
// A Prober that circles back to an earlier area would otherwise read as the
// learner LOSING progress.

test('progress advances', () => {
  assert.deepEqual(nextProgressState(null, { current: 1, total: 6, unit: 'area' }), { current: 1, total: 6, unit: 'area' });
  assert.deepEqual(nextProgressState({ current: 1, total: 6, unit: 'area' }, { current: 2, total: 6, unit: 'area' }), { current: 2, total: 6, unit: 'area' });
});

test('progress never goes backwards when the Prober circles back', () => {
  assert.deepEqual(nextProgressState({ current: 4, total: 6, unit: 'area' }, { current: 2, total: 6, unit: 'area' }), { current: 4, total: 6, unit: 'area' });
});

test('a turn with no counter holds the last known state', () => {
  assert.deepEqual(nextProgressState({ current: 4, total: 6, unit: 'area' }, null), { current: 4, total: 6, unit: 'area' });
  assert.equal(nextProgressState(null, null), null);
});

// Counter-example: without this, a prompt bug emitting "area 9 of 6" renders a bar
// past 100% — the learner sees a broken widget instead of a slightly-off one.
test('current is clamped to the total', () => {
  assert.deepEqual(nextProgressState(null, { current: 9, total: 6, unit: 'area' }), { current: 6, total: 6, unit: 'area' });
});

// A late-arriving total must not be ignored, and a total that SHRINKS below the
// count already shown must not produce a backwards-looking bar.
test('a total that appears later is adopted', () => {
  assert.deepEqual(nextProgressState({ current: 2, total: null, unit: 'problem' }, { current: 3, total: 5, unit: 'problem' }), { current: 3, total: 5, unit: 'problem' });
});

test('garbage numbers are rejected rather than rendered', () => {
  assert.equal(parseProbeProgress('[Gap-Finder - Probe | area 0 of 6] ...'), null);
  assert.equal(parseProbeProgress('[Gap-Finder - Probe | area -1 of 6] ...'), null);
});
