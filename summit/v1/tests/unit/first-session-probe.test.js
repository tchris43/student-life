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

// ── buildProbeMemoryText — gap classes (#195 item 7a) ─────────────────

// term/polish gaps → a tagged routing section, label-first with the id in
// brackets. CE: printing the bare id ("- p3 (term)") leaves the Architect
// unable to map the gap to a concept → word-gaps silently fall back to the arc.
test('buildProbeMemoryText: term/polish gaps append the routing section, label-first', () => {
  const out = fsp.buildProbeMemoryText('Solid on supply.', [
    { principle_id: 'p3', class: 'term', label: 'inverse operations' },
    { principle_id: 'p5', class: 'polish', label: 'elasticity' },
  ]);
  assert.ok(out.includes(fsp.PROBE_FLUENCY_GAP_PREFIX.trim().slice(0, 20)));
  assert.ok(out.includes('- inverse operations (term) [p3]'));
  assert.ok(out.includes('- elasticity (polish) [p5]'));
});

// concept-classed gaps stay in the arc — they never enter the routing section,
// and a concept-only list leaves the memory byte-identical to today's.
// CE: including concept gaps would route teaching material to the drill queue.
test('buildProbeMemoryText: concept gaps are omitted; concept-only → prose-only memory', () => {
  const out = fsp.buildProbeMemoryText('Solid on supply.', [
    { principle_id: 'p1', class: 'concept', label: 'supply' },
  ]);
  assert.equal(out, fsp.buildProbeMemoryText('Solid on supply.'));
});

// no label → fall back to the bare id (better a slug than a dropped gap).
test('buildProbeMemoryText: missing label falls back to the id', () => {
  const out = fsp.buildProbeMemoryText('r.', [{ principle_id: 'p9', class: 'term' }]);
  assert.ok(out.includes('- p9 (term)'));
  assert.ok(!out.includes('[p9]'), 'no bracket suffix when the id IS the line');
});

// absent/null/malformed gapClasses → dormant, byte-identical to the 1-arg call.
// CE: a throw or altered text here would break every pre-7a probe memory.
test('buildProbeMemoryText: null / absent / malformed gapClasses → identical to today', () => {
  const base = fsp.buildProbeMemoryText('r.');
  assert.equal(fsp.buildProbeMemoryText('r.', null), base);
  assert.equal(fsp.buildProbeMemoryText('r.', []), base);
  assert.equal(fsp.buildProbeMemoryText('r.', 'not-an-array'), base);
  assert.equal(fsp.buildProbeMemoryText('r.', [{ class: 'term' }]), base); // no principle_id
});

// a long report can't truncate the routing section away — the section survives
// whole, the prose absorbs the cut. CE: naive concat + cap drops the signal.
test('buildProbeMemoryText: routing section survives a long report (reserved from the cap)', () => {
  const huge = 'x'.repeat(5000);
  const out = fsp.buildProbeMemoryText(huge, [
    { principle_id: 'p3', class: 'term', label: 'inverse operations' },
  ]);
  assert.ok(out.length <= fsp.PROBE_MEMORY_MAX);
  assert.ok(out.includes('- inverse operations (term) [p3]'), 'section must survive truncation');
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

// ── resolveFirstSessionProbeRoute ─────────────────────────────────────
// PROBE-FIRST routing (2026-07-21): a first-turn open of a pre-curriculum
// (master IS NULL) project decides probe vs. designer vs. block. The probe runs
// BEFORE the Curriculum Designer so the arc is designed informed by the gaps.
//   own published + first_session → probe   |  after probe (stage normal) → none
//   own still decomposing/ready → preparing (409, don't design underneath it)
//   own failed → not gating, not published → falls back to course / none
const route = (a) => fsp.resolveFirstSessionProbeRoute(a);

test('resolve: own published probe + first_session → probe (carries material + disclosedMode)', () => {
  const r = route({ stage: 'first_session', ownProbe: { materialId: 'm1', reportMode: 'named_gaps', status: 'published' }, courseProbe: null });
  assert.equal(r.kind, 'probe');
  assert.equal(r.materialId, 'm1');
  assert.equal(r.disclosedMode, 'named_gaps');
});

test('resolve: own published probe but stage=normal → none (already probed; designer runs next)', () => {
  // Counter-example: returning 'probe' here would re-probe on every reopen after
  // the diagnostic already ran (onScored flips stage → normal) — an infinite probe loop.
  const r = route({ stage: 'normal', ownProbe: { materialId: 'm1', reportMode: 'none', status: 'published' }, courseProbe: null });
  assert.equal(r.kind, 'none');
});

test('resolve: own probe still decomposing → preparing (block, do not design underneath)', () => {
  const r = route({ stage: 'first_session', ownProbe: { materialId: 'm1', reportMode: 'none', status: 'decomposing' }, courseProbe: null });
  assert.equal(r.kind, 'preparing');
});

test('resolve: own probe ready (awaiting publish) → preparing', () => {
  const r = route({ stage: 'first_session', ownProbe: { materialId: 'm1', reportMode: 'none', status: 'ready' }, courseProbe: null });
  assert.equal(r.kind, 'preparing');
});

test('resolve: own probe failed + first_session → none (failed does not gate, not published)', () => {
  const r = route({ stage: 'first_session', ownProbe: { materialId: 'm1', reportMode: 'none', status: 'failed' }, courseProbe: null });
  assert.equal(r.kind, 'none');
});

test('resolve: no own probe, legacy course-wide published → probe (fallback)', () => {
  const r = route({ stage: 'first_session', ownProbe: null, courseProbe: { materialId: 'course-m', reportMode: 'completion' } });
  assert.equal(r.kind, 'probe');
  assert.equal(r.materialId, 'course-m');
  assert.equal(r.disclosedMode, 'completion');
});

test('resolve: own failed but course-wide published exists → probe via course fallback', () => {
  const r = route({ stage: 'first_session', ownProbe: { materialId: 'm1', reportMode: 'none', status: 'failed' }, courseProbe: { materialId: 'course-m', reportMode: 'none' } });
  assert.equal(r.kind, 'probe');
  assert.equal(r.materialId, 'course-m');
});

test('resolve: no probe anywhere → none (falls through to designer/normal)', () => {
  const r = route({ stage: 'first_session', ownProbe: null, courseProbe: null });
  assert.equal(r.kind, 'none');
});

test('resolve: missing disclosedMode/reportMode defaults to none', () => {
  const r = route({ stage: 'first_session', ownProbe: { materialId: 'm1', status: 'published' }, courseProbe: null });
  assert.equal(r.kind, 'probe');
  assert.equal(r.disclosedMode, 'none');
});

// ── extractProbeFindings ──────────────────────────────────────────────
// The Architect (Curriculum Designer) reads the probe's diagnostic memory so the
// arc is designed informed by the gaps (Taylor 2026-07-21). Pulls ONLY the probe
// findings memory out of the project's memories; intake elicitation is untouched.
// SHAPE (2026-07-29): fixtures MUST use `memoryText` — that is what the real
// caller (db.listProjectMemories, db.js:2313-2320) produces. These fixtures were
// snake_case until 2026-07-29, which is why the field-name bug shipped silently
// on 2026-07-21 and lived in prod for 8 days: the test pinned a contract the
// real caller never produces. See projects-db.test.js D13f for the seam contract.
test('extractProbeFindings: pulls the probe-findings memory text', () => {
  const out = fsp.extractProbeFindings([
    { memoryText: 'Some other note about the learner.' },
    { memoryText: 'Probe diagnostic findings:\nElasticity is shaky; supply is solid.' },
  ]);
  assert.ok(out.includes('Elasticity is shaky'));
});

test('extractProbeFindings: no probe memory → null', () => {
  assert.equal(fsp.extractProbeFindings([{ memoryText: 'unrelated' }]), null);
});

// Back-compat: a RAW learner_memories row (snake_case, straight off Supabase)
// still resolves — so a future caller that skips the db.js mapper doesn't
// silently re-open this bug. camelCase remains the primary contract.
test('extractProbeFindings: accepts a raw snake_case row too (back-compat)', () => {
  const out = fsp.extractProbeFindings([
    { memory_text: 'Probe diagnostic findings:\nraw row.' },
  ]);
  assert.ok(out.includes('raw row.'));
});

// PREFIX MATCH (2026-07-29): buildProbeMemoryText always writes the marker at
// position 0, so the match is anchored. A substring match would promote any A4
// session note that merely QUOTES the phrase into the Architect's gap map —
// a session note read as probe evidence.
// COUNTER-EXAMPLE: switch the filter back to `.includes(...)` and this goes red.
test('extractProbeFindings: a memory that only QUOTES the marker mid-text is not probe evidence', () => {
  assert.equal(
    fsp.extractProbeFindings([
      { memoryText: 'The learner asked what "Probe diagnostic findings:" meant during the session.' },
    ]),
    null,
  );
});

test('extractProbeFindings: null / empty / non-array → null', () => {
  assert.equal(fsp.extractProbeFindings(null), null);
  assert.equal(fsp.extractProbeFindings([]), null);
  assert.equal(fsp.extractProbeFindings('nope'), null);
});

test('extractProbeFindings: multiple probe memories joined', () => {
  const out = fsp.extractProbeFindings([
    { memoryText: 'Probe diagnostic findings:\nfirst.' },
    { memoryText: 'Probe diagnostic findings:\nsecond.' },
  ]);
  assert.ok(out.includes('first.') && out.includes('second.'));
});
