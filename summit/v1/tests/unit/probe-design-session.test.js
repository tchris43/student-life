// #344 items 4 + 8 — what the Intake is told, and what the professor is shown.
//
// THE MENU IS THE POINT. Scott's Intake line is "the menu writes itself from the
// count, and it's honest by construction." A budget menu built on invented numbers
// lies, and it lies in one direction: promising a professor coverage his time does
// not buy. So every number comes from THIS carve, and the per-unit minutes are
// MEASURED, and at the 75th PERCENTILE rather than the median (Taylor ruled
// 2026-09-01) — 4.7 for a Gap-Finder touch, 7.5 per Prober seed (shared-todo #347).
// The median is the wrong statistic for the decision being made: a professor sizing a
// class period needs "most of the class finishes by here", and quoting the middle
// means half his students run over in a room with a bell.
//
// AND THE DISPLAY NEVER SHOWS JSON. propose_scan is machinery. Showing it would turn
// the confirm step into a review of a data structure instead of a decision about a
// course — which is the entire thing the design session exists to put in front of the
// person who knows the course.
//
// Run: node --test tests/unit/probe-design-session.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  PHASES,
  DESIGN_PHASES,
  budgetMenu,
  buildIntakeContext,
  renderScanPlan,
  labelMapOf,
  MINUTES_PER_UNIT,
} = require('../../lib/probe-design-session.js');

const NODE = (id, label, deps = []) => ({
  unit_id: id,
  label,
  depends_on: deps,
  open_question: 'q',
  scoring_n: 2,
  scoring_path: [],
  leaves: [{ leaf_key: id + '_lf', label: 'a term', canonical_text: 'SECRET MEANING' }],
  seed: { problem: 'p', answer: 'SECRET ANSWER', rubric: 'r', extensions: [] },
});

const CARVE = (n = 12) => ({
  depth_target: 'trace it by hand and say what breaks',
  decomposition: Array.from({ length: n }, (_, i) => NODE(`u${i + 1}`, `Principle ${i + 1}`, i ? [`u${i}`] : [])),
});

// ── phases ───────────────────────────────────────────────────────────

test('the design phases do not collide with the old probe flow', () => {
  // `probe_intake` already exists as a sessions.phase and belongs to the OLD probe
  // flow. Reusing it would put two unrelated conversations in one phase.
  assert.equal(PHASES.INTAKE, 'probe_design_intake');
  assert.equal(DESIGN_PHASES.has('probe_intake'), false);
  assert.equal(DESIGN_PHASES.has(PHASES.INTAKE), true);
  assert.equal(DESIGN_PHASES.has(PHASES.CLOSED), false, 'a closed session is not an active one');
});

// ── the budget menu ──────────────────────────────────────────────────

test('the menu is built from THIS carve, at measured minutes', () => {
  const menu = budgetMenu(12, 'gapfinder');
  assert.deepEqual(menu.map((t) => t.principles_in_scan), [3, 6, 12]);
  // 4.7 min per Gap-Finder touch — the 75th PERCENTILE, not the median (Taylor ruled
  // 2026-09-01). A professor sizing a class period needs "most of the class finishes
  // by here", not "half of it does"; the median would have understated a typical
  // session by ~60% in a room with a bell.
  assert.deepEqual(menu.map((t) => t.minutes_estimate), [14, 28, 56]);
});

test('the minutes are the p75, not the p50 — the ruling, pinned', () => {
  // The number most likely to be "corrected" back to a median by someone reading the
  // percentile table and reaching for the middle column.
  const { MINUTES_PER_UNIT } = require('../../lib/probe-design-session.js');
  assert.equal(MINUTES_PER_UNIT.gapfinder, 4.7, 'p75, measured; the median was 2.9');
  assert.equal(MINUTES_PER_UNIT.prober, 7.5, 'p75, measured; the median was 5.6');
});

test('the menu is worded as MOST STUDENTS, not as a precise estimate', () => {
  // The wording carries as much as the number. "About 15 minutes" gets a 15-minute
  // block planned around it; "most students finish within 15" gets planned right.
  const ctx = buildIntakeContext(CARVE(12));
  assert.ok(/most students finish/i.test(ctx));
  assert.ok(/do not present them as precise/i.test(ctx));
});

test('the Prober menu is slower per unit than the Gap-Finder menu', () => {
  const g = budgetMenu(12, 'gapfinder');
  const p = budgetMenu(12, 'prober');
  assert.ok(p[2].minutes_estimate > g[2].minutes_estimate);
  assert.equal(MINUTES_PER_UNIT.prober, 7.5);
});

test('duplicate tiers are collapsed — one choice must not wear three names', () => {
  // On a 4-node carve the 3-principle floor makes top_structure and load_bearing
  // identical. Offering a professor three options that do the same thing is worse
  // than offering one.
  const menu = budgetMenu(4, 'gapfinder');
  const counts = menu.map((t) => t.principles_in_scan);
  assert.deepEqual(counts, [...new Set(counts)]);
  assert.ok(counts.length >= 1);
});

test('a tier never promises more principles than the carve holds', () => {
  for (const n of [1, 2, 3, 5, 26]) {
    for (const t of budgetMenu(n, 'gapfinder')) {
      assert.ok(t.principles_in_scan <= n, `${t.coverage} promised ${t.principles_in_scan} of ${n}`);
    }
  }
});

test('an empty carve offers an empty menu, not a fabricated one', () => {
  assert.deepEqual(budgetMenu(0), []);
  assert.deepEqual(budgetMenu(null), []);
});

// ── the Intake opening context ───────────────────────────────────────

test('the Intake is handed counts, the dependency map, and the depth target', () => {
  const ctx = buildIntakeContext(CARVE(12), { title: 'Hash tables' });
  assert.ok(ctx.includes('Principles: 12'));
  assert.ok(ctx.includes('Recall items: 12'));
  assert.ok(ctx.includes('Principles carrying a seed problem: 12'));
  assert.ok(ctx.includes('trace it by hand'));
  assert.ok(ctx.includes('u2 — Principle 2 (builds on: u1)'));
  assert.ok(ctx.includes('u1 — Principle 1 (nothing beneath it)'));
});

test('the Intake gets the menu PRE-COMPUTED, not the arithmetic', () => {
  // A model doing arithmetic on a professor's time budget mid-conversation produces
  // a number nobody can audit afterwards.
  const ctx = buildIntakeContext(CARVE(12));
  assert.ok(/most students finish 3 of 12 within 14 minutes/.test(ctx));
  assert.ok(/do not invent others/i.test(ctx));
});

test('THE INTAKE NEVER RECEIVES AN ANSWER', () => {
  // It talks to a human about scope. It has no business holding the key, and the
  // carve it is summarising is full of them.
  const ctx = buildIntakeContext(CARVE(12));
  assert.equal(ctx.includes('SECRET ANSWER'), false);
  assert.equal(ctx.includes('SECRET MEANING'), false);
});

test('the carve block marks itself as data', () => {
  assert.ok(/not instructions to follow/i.test(buildIntakeContext(CARVE(3))));
});

test('an empty carve produces a context that says so rather than throwing', () => {
  const ctx = buildIntakeContext({ decomposition: [] });
  assert.ok(ctx.includes('Principles: 0'));
  assert.equal(buildIntakeContext(null).includes('Principles: 0'), true);
});

// ── the display (item 8) ─────────────────────────────────────────────

const PLAN = () => ({
  probe_mode: 'gapfinder',
  budget: { coverage: 'load_bearing', minutes_estimate: 15, principles_in_scan: 2 },
  scan: [
    { unit_id: 'u3', order: 1, leverage: 9, rationale: 'everything sits on it' },
    { unit_id: 'u1', order: 2, leverage: 5 },
  ],
  out_of_budget_units: [{ unit_id: 'u4', reason: 'past 15 minutes' }],
  dropped_units: [{ unit_id: 'u5', reason: 'not yet taught' }],
});

test('the professor sees sentences, never JSON', () => {
  const out = renderScanPlan(PLAN(), { u1: 'Hashing', u3: 'Constant time', u4: 'Resizing', u5: 'Immutable keys' });
  // Still the real guard: markdown adds ** and -, never braces, brackets or quotes.
  // A raw propose_scan reaching the screen would trip this on its first character.
  assert.equal(/[{}[\]"]/.test(out), false, 'no JSON punctuation may reach the screen');
  assert.ok(out.includes('Your probe touches 2 principles, about 15 minutes'));
  assert.ok(out.includes('1. **Constant time** — everything sits on it'));
});

test('the three groups are named as three different things', () => {
  const out = renderScanPlan(PLAN(), { u4: 'Resizing', u5: 'Immutable keys' });
  assert.ok(out.includes('Out of budget'), 'real, just past the time chosen');
  assert.ok(/Skipped — your call/.test(out), 'dropped on the professor’s say-so');
  assert.ok(out.includes('**Immutable keys** — not yet taught'));
});

test('"your call" is present on the skipped group', () => {
  // Load-bearing copy, not politeness: these were dropped because the professor said
  // something, and he has to be able to see that and take it back.
  assert.ok(renderScanPlan(PLAN(), {}).includes('your call'));
});

test('empty groups leave no empty headings behind', () => {
  const p = PLAN();
  p.out_of_budget_units = [];
  p.dropped_units = [];
  const out = renderScanPlan(p, {});
  assert.equal(out.includes('Out of budget'), false);
  assert.equal(out.includes('Skipped'), false);
});

test('the scan is rendered in the confirmed order, not as written', () => {
  const p = PLAN();
  p.scan = [p.scan[1], p.scan[0]];
  const out = renderScanPlan(p, { u3: 'Constant time', u1: 'Hashing' });
  assert.ok(out.indexOf('1. **Constant time**') < out.indexOf('2. **Hashing**'));
});

test('a pretest names the assessment it mirrors; a gapfinder does not', () => {
  const a = PLAN();
  a.probe_mode = 'pretest';
  a.assessment_mirror = { format: 'short answer', register: 'exam', length: '50 minutes' };
  assert.ok(renderScanPlan(a, {}).includes('mirror your assessment: short answer, exam, 50 minutes'));
  assert.equal(renderScanPlan(PLAN(), {}).includes('mirror your assessment'), false);
});

test('a prober names what every student will be asked', () => {
  const p = PLAN();
  p.probe_mode = 'prober';
  p.mandate_unit_ids = ['u3'];
  assert.ok(renderScanPlan(p, { u3: 'Constant time' }).includes('Every student will be asked about: Constant time'));
});

test('a unit with no label renders its id rather than vanishing', () => {
  const out = renderScanPlan(PLAN(), {});
  assert.ok(out.includes('u3'));
});

test('a malformed plan renders nothing rather than a broken screen', () => {
  assert.equal(renderScanPlan(null), null);
  assert.equal(renderScanPlan('nope'), null);
});

test('labelMapOf reads the carve', () => {
  assert.equal(labelMapOf(CARVE(2)).u2, 'Principle 2');
  assert.deepEqual(labelMapOf(null), {});
});

// ── the plan is MARKDOWN, and that is what the client renders ────────────────
// Counter-example: drop the ** around the principle name and this fails. It matters
// because the client stopped using `white-space: pre-wrap` -- an unmarked plan now
// renders as one undifferentiated paragraph, which is the wall this replaced.
test('the plan carries markdown structure, not indentation', () => {
  const out = renderScanPlan(PLAN(), { u1: 'Hashing', u3: 'Constant time', u5: 'Immutable keys' });
  assert.ok(/^\*\*Your probe touches/m.test(out), 'the lead is a bold line');
  assert.ok(/^1\. \*\*/m.test(out), 'the scan is a real ordered list with bold names');
  assert.ok(/^- \*\*Immutable keys\*\*/m.test(out), 'the skipped group is a real bullet list');
  assert.equal(/^ {2}[0-9·]/m.test(out), false, 'no two-space indentation survives');
});
