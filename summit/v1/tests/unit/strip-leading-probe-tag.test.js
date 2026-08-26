// Unit tests for stripLeadingProbeTag — the DB-write-boundary strip that keeps
// a probe agent's self-emitted leading phase tag out of the persisted transcript
// (and thus out of what the Scorer grades). Broadened 2026-07-25 for probe-mode
// go-live to also catch the Gap-Finder / Pre-Test mode labels.
//
// Run: node --test tests/unit/strip-leading-probe-tag.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { stripLeadingProbeTag } = require('../../lib/probe-chat.js');

// --- Base Prober (unchanged behavior) ---------------------------------------
// COUNTER-EXAMPLE: narrowing the regex back to only literal "Probe" would still
// pass these but fail the Gap-Finder / Pre-Test cases below.
test('strips the base Prober [Probe SEED — …] leading tag', () => {
  assert.equal(
    stripLeadingProbeTag('[Probe SEED — Problem] What is the marginal cost here?'),
    'What is the marginal cost here?',
  );
});

test('strips a bare [Probe — <phase>] leading tag', () => {
  assert.equal(stripLeadingProbeTag('[Probe — Close] That is everything I need.'),
    'That is everything I need.');
});

// --- New probe modes (the broadening this file pins) ------------------------
// COUNTER-EXAMPLE: reverting to /^\s*\[\s*Probe\b/ leaves these tags in the row,
// so they leak to the learner and the Scorer grades against the label.
test('strips a Gap-Finder [Gap-Finder — <phase>] leading tag', () => {
  assert.equal(
    stripLeadingProbeTag('[Gap-Finder — Probe] Say more about that.'),
    'Say more about that.',
  );
});

test('strips a Pre-Test [Pre-Test — <phase>] leading tag', () => {
  assert.equal(
    stripLeadingProbeTag('[Pre-Test — Problem] Show your work.'),
    'Show your work.',
  );
});

test('separator variants: [Gap Finder …], [GapFinder …], [Pre Test …] all strip', () => {
  assert.equal(stripLeadingProbeTag('[Gap Finder — Recall Check] okay —'), 'okay —');
  assert.equal(stripLeadingProbeTag('[GapFinder — Close] done'), 'done');
  assert.equal(stripLeadingProbeTag('[Pre Test — Probe] next'), 'next');
});

// --- Guards: don't over-strip -----------------------------------------------
// The strip is LEADING-only; a bracket later in real prose must survive, and an
// unrelated leading bracket (learner content) must not be eaten.
test('leaves a non-leading bracket in real prose alone', () => {
  const s = 'The interval [0, 1] is closed. What happens at the endpoints?';
  assert.equal(stripLeadingProbeTag(s), s);
});

test('leaves an unrelated leading bracket (not a probe/mode tag) alone', () => {
  const s = '[note] the learner pasted this themselves';
  assert.equal(stripLeadingProbeTag(s), s);
});

test('non-string input passes through untouched', () => {
  assert.equal(stripLeadingProbeTag(null), null);
  assert.equal(stripLeadingProbeTag(undefined), undefined);
});

// ─────────────────────────────────────────────────────────────────────
// THE MARK CHANNEL (agent_feedback #64, 2026-08-26)
//
// The Gap-Finder now records which principle closed in a <mark> tag, because
// forbidding the mark three separate times in the prompt did not stop it saying
// it out loud. The 08-26 pilot walk printed the Scorer's reasoning about the
// learner TO the learner five times in one session. The tag is the outlet; these
// tests are the guarantee that its contents never reach a screen or a transcript.
//
// COUNTER-EXAMPLE for every test below (verified by running it): remove the
// stripMarkTag(text) call from stripLeadingProbeTag and all five go red.
// ─────────────────────────────────────────────────────────────────────

test('a mark tag never survives into the persisted turn', () => {
  const out = stripLeadingProbeTag(
    '<probe_mark principle="P7" value="gap">has the structure, misses the three hop sizes</probe_mark>\n\n'
    + 'When you compute ways(5) naively, what gets recomputed?');
  assert.equal(out, 'When you compute ways(5) naively, what gets recomputed?');
  assert.ok(!/mark/i.test(out), 'the channel leaked into the transcript');
});

test('TWO marks in one turn are BOTH stripped, not just the leading one', () => {
  // Measured on 3 of 28 replayed turns: the agent closes two principles at once.
  // A leading-anchored strip would ship the second one to the learner.
  const out = stripLeadingProbeTag(
    '<probe_mark principle="P1" value="produced">named the base cases</probe_mark>'
    + '<probe_mark principle="P2" value="gap">no branching</probe_mark>'
    + 'What does the call tree look like?');
  assert.equal(out, 'What does the call tree look like?');
});

test('the mark strip composes with the bracket-tag strip', () => {
  const out = stripLeadingProbeTag(
    '<probe_mark principle="P3" value="unprobed">ran out of scan</probe_mark>[Gap-Finder — close]That is everything I need.');
  assert.equal(out, 'That is everything I need.');
});

test('a turn with no mark is untouched', () => {
  const plain = 'What makes you land on O(n)?';
  assert.equal(stripLeadingProbeTag(plain), plain);
});

test('the reasoning INSIDE a mark never survives, however long', () => {
  // The whole point: this text is the Scorer's judgment about the learner.
  const out = stripLeadingProbeTag(
    '<probe_mark principle="P4" value="gap">They are thinking linearly — one call per level — '
    + 'and missing the branching entirely</probe_mark>\n\nDifferent angle. What does ways(4) call?');
  assert.ok(!out.includes('thinking linearly'), 'the judgment reached the transcript');
  assert.ok(out.startsWith('Different angle.'));
});
