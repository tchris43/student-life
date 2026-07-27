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
