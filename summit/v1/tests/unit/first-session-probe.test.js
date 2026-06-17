// Unit tests for lib/first-session-probe.js — the two PURE decisions behind the
// first-session-probe flow (migration 031 / plan: notes/plans/first_session_probe_plan.md):
//   - shouldRouteToProbe  : the end_intake fork gate (Mechanism A)
//   - buildProbeMemoryText: the probe-end memory payload (Mechanism B)
// Pure functions → no DB, no server. The wiring around them is exercised by the
// deploy gate's integration path.
//
// Run: node --test tests/unit/first-session-probe.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const fsp = require('../../lib/first-session-probe.js');

// ── shouldRouteToProbe ────────────────────────────────────────────────
// The fork fires ONLY when all three hold: first-session stage, a course, and a
// published material. Counter-example: dropping the material check → a course with
// no published probe would still divert intake into a probe that can't score.
test('shouldRouteToProbe: all three present → true', () => {
  assert.equal(fsp.shouldRouteToProbe({ stage: 'first_session', courseId: 'c1', material: { materialId: 'm1' } }), true);
});

test('shouldRouteToProbe: stage=normal → false (already past first session)', () => {
  assert.equal(fsp.shouldRouteToProbe({ stage: 'normal', courseId: 'c1', material: { materialId: 'm1' } }), false);
});

test('shouldRouteToProbe: missing stage → false', () => {
  assert.equal(fsp.shouldRouteToProbe({ courseId: 'c1', material: { materialId: 'm1' } }), false);
});

test('shouldRouteToProbe: no courseId → false (standalone/personal project)', () => {
  assert.equal(fsp.shouldRouteToProbe({ stage: 'first_session', courseId: null, material: { materialId: 'm1' } }), false);
});

test('shouldRouteToProbe: no published material → false (course has no probe)', () => {
  assert.equal(fsp.shouldRouteToProbe({ stage: 'first_session', courseId: 'c1', material: null }), false);
});

// ── buildProbeMemoryText ──────────────────────────────────────────────
// Whole student_report → one project-scoped memory, prefixed + capped under the
// recordMemory 4000-char limit. Counter-example: returning the raw report uncapped
// → a long report throws in recordMemory's hard cap and the stage-flip never runs.
test('buildProbeMemoryText: report → prefixed text', () => {
  const out = fsp.buildProbeMemoryText('You grasp supply but elasticity is shaky.');
  assert.ok(out.startsWith('Probe diagnostic findings:\n'));
  assert.ok(out.includes('elasticity is shaky'));
});

test('buildProbeMemoryText: truncates to <= 3990 chars (under the 4000 cap)', () => {
  const huge = 'x'.repeat(5000);
  const out = fsp.buildProbeMemoryText(huge);
  assert.ok(out.length <= 3990, `expected <=3990, got ${out.length}`);
  assert.ok(out.startsWith('Probe diagnostic findings:\n'));
});

test('buildProbeMemoryText: surrounding whitespace is trimmed from the stored text', () => {
  const out = fsp.buildProbeMemoryText('   real content here   \n');
  assert.equal(out, 'Probe diagnostic findings:\nreal content here');
});

test('buildProbeMemoryText: empty / whitespace / null / undefined → null (thin probe, no memory)', () => {
  assert.equal(fsp.buildProbeMemoryText(''), null);
  assert.equal(fsp.buildProbeMemoryText('   \n  '), null);
  assert.equal(fsp.buildProbeMemoryText(null), null);
  assert.equal(fsp.buildProbeMemoryText(undefined), null);
});

test('buildProbeMemoryText: non-string → null (defensive)', () => {
  assert.equal(fsp.buildProbeMemoryText({ student_report: 'x' }), null);
  assert.equal(fsp.buildProbeMemoryText(42), null);
});

// ── buildApplicationResponse ──────────────────────────────────────────
// No upload → typedText UNCHANGED. Counter-example: coercing/altering typedText when
// there are no files would change every normal (text-only) scoring turn.
test('buildApplicationResponse: no files → returns typedText unchanged', () => {
  assert.equal(fsp.buildApplicationResponse('my answer', null), 'my answer');
  assert.equal(fsp.buildApplicationResponse('my answer', []), 'my answer');
  assert.equal(fsp.buildApplicationResponse('my answer', [{ filename: 'a', content: '   ' }]), 'my answer'); // empty file filtered
});

test('buildApplicationResponse: file + typed → labeled file block then written response', () => {
  const out = fsp.buildApplicationResponse('see attached', [{ filename: 'pivot.xlsx', content: 'A,B\n1,2' }]);
  assert.ok(out.includes('--- UPLOADED FILE: pivot.xlsx ---'));
  assert.ok(out.includes('A,B\n1,2'));
  assert.ok(out.includes("--- LEARNER'S WRITTEN RESPONSE ---"));
  assert.ok(out.includes('see attached'));
});

test('buildApplicationResponse: file only (no typed text) → file block, no response section', () => {
  const out = fsp.buildApplicationResponse('', [{ filename: 'pivot.xlsx', content: 'A,B\n1,2' }]);
  assert.ok(out.startsWith('--- UPLOADED FILE: pivot.xlsx ---'));
  assert.ok(!out.includes("LEARNER'S WRITTEN RESPONSE"));
});

test('buildApplicationResponse: multiple files both included', () => {
  const out = fsp.buildApplicationResponse('', [
    { filename: 'a.csv', content: 'aaa' },
    { filename: 'b.csv', content: 'bbb' },
  ]);
  assert.ok(out.includes('a.csv') && out.includes('aaa'));
  assert.ok(out.includes('b.csv') && out.includes('bbb'));
});
