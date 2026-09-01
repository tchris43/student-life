// #344 items 6 + 7, plus the routing Scott left to Taylor (his assumption A-11).
//
// THE ROUTING. Taylor ruled 2026-09-01: PROFESSORS ONLY get the design session.
// The reason that decided it is not "the prompts are professor-facing" — it is that
// a LEARNER can opt their own project into a probe, it auto-publishes because there
// is no professor to review it, and its findings feed `learner_diagnostic` into the
// Architect so the curriculum is built around what they actually do not know. That
// is the probe-first design from 2026-07-21. A four-to-six turn design conversation
// in front of it either breaks that flow or adds four turns to the free funnel.
//
// THE LEGACY KEYS. On confirm, `mode` and `gapfinder_target_areas` must be written
// beside the new plan. Every reader that exists today goes through those two, and a
// probe with no `mode` does not error anywhere — it just behaves like a different
// product. This is the assertion most likely to be dropped as redundant.
//
// Run: node --test tests/unit/probe-design-plan.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  shouldRunDesignSession,
  buildProbeConfigFromPlan,
  confirmedScanOf,
  buildScanOrderBlock,
} = require('../../lib/probe-design-plan.js');

const PLAN = () => ({
  probe_mode: 'gapfinder',
  budget: { coverage: 'load_bearing', minutes_estimate: 15, principles_in_scan: 3 },
  scan: [
    { unit_id: 'u3', order: 1, leverage: 9 },
    { unit_id: 'u1', order: 2, leverage: 6 },
    { unit_id: 'u2', order: 3, leverage: 4 },
  ],
});

// ── routing ──────────────────────────────────────────────────────────

test("a professor's material with a new carve gets the design session", () => {
  assert.equal(shouldRunDesignSession({ autoPublish: false, hasSource: true, carveIsNew: true }), true);
});

test('a LEARNER project probe never does — it keeps the instant path', () => {
  // autoPublish is already the flag meaning "there is no professor here". Keying on
  // it rather than inventing a second notion of professorhood is what stops the two
  // drifting apart.
  assert.equal(shouldRunDesignSession({ autoPublish: true, hasSource: true, carveIsNew: true }), false);
});

test('no source text means no design session — a re-carve would have nothing to carve', () => {
  assert.equal(shouldRunDesignSession({ autoPublish: false, hasSource: false, carveIsNew: true }), false);
});

test('a LEGACY flat carve gets the old publish button, not a design session', () => {
  // The session reads nodes/leaves/scoring_path. A carve that fell back to the old
  // Decomposer cannot feed it, and every material carved before the cutover is that.
  assert.equal(shouldRunDesignSession({ autoPublish: false, hasSource: true, carveIsNew: false }), false);
});

test('an empty argument decides NO, not yes', () => {
  // Fail-closed: the consequence of wrongly running the session is a professor stuck
  // in a conversation he cannot finish; of wrongly skipping it, today's behaviour.
  assert.equal(shouldRunDesignSession(), false);
  assert.equal(shouldRunDesignSession({}), false);
});

// ── item 6: what a confirmed plan is stored as ───────────────────────

test('the confirmed plan is stored whole', () => {
  const cfg = buildProbeConfigFromPlan({}, PLAN());
  assert.deepEqual(cfg.scan_plan.scan.map((e) => e.unit_id), ['u3', 'u1', 'u2']);
});

test('THE LEGACY KEYS are written beside it', () => {
  // The assertion most likely to be deleted as redundant. It is not: every reader
  // today goes through `mode` and `gapfinder_target_areas`, and a probe missing them
  // errors nowhere — it silently behaves like a different product.
  const cfg = buildProbeConfigFromPlan({}, PLAN());
  assert.equal(cfg.mode, 'gapfinder');
  assert.equal(cfg.gapfinder_target_areas, 3);
});

test('gapfinder_target_areas falls back to the scan length when the budget omits it', () => {
  const p = PLAN();
  delete p.budget.principles_in_scan;
  assert.equal(buildProbeConfigFromPlan({}, p).gapfinder_target_areas, 3);
});

test('everything the professor set at create time survives the confirm', () => {
  // Clobbering probe_config is how a material silently downgrades to a mode-less
  // carve — the failure getProbeMaterialForReview's own comment warns about.
  const existing = { assessment_format: 'short answer', class_framing: { classContext: 'CS 111' }, mode: 'pretest' };
  const cfg = buildProbeConfigFromPlan(existing, PLAN());
  assert.equal(cfg.assessment_format, 'short answer');
  assert.deepEqual(cfg.class_framing, { classContext: 'CS 111' });
  assert.equal(cfg.mode, 'gapfinder', 'the confirmed plan does win on mode');
});

test('a missing plan leaves the config untouched', () => {
  const existing = { mode: 'prober', gapfinder_target_areas: 7 };
  assert.deepEqual(buildProbeConfigFromPlan(existing, null), existing);
});

// ── item 7: <scan_order> ─────────────────────────────────────────────

test('no confirmed plan means no block — the caller keeps the computed ranking', () => {
  // Every pre-#344 material is this case, and it must keep working untouched.
  assert.equal(confirmedScanOf(null), null);
  assert.equal(confirmedScanOf({ mode: 'gapfinder' }), null);
  assert.equal(buildScanOrderBlock({ mode: 'gapfinder' }), null);
});

test('the block follows the professor CONFIRMED order, not carve order', () => {
  const cfg = buildProbeConfigFromPlan({}, PLAN());
  const block = buildScanOrderBlock(cfg, { u1: 'Hashing', u2: 'Collisions', u3: 'Constant time' });
  const lines = block.split('\n').filter((l) => /^\d\./.test(l));
  assert.deepEqual(lines, [
    '1. Constant time [u3]',
    '2. Hashing [u1]',
    '3. Collisions [u2]',
  ]);
});

test('an out-of-order plan is re-sorted by order, not trusted as written', () => {
  const p = PLAN();
  p.scan = [p.scan[2], p.scan[0], p.scan[1]];
  const block = buildScanOrderBlock(buildProbeConfigFromPlan({}, p), { u3: 'C', u1: 'H', u2: 'X' });
  assert.ok(block.includes('1. C [u3]'));
});

test('a unit with no label falls back to its id rather than dropping out', () => {
  // The model never sees the id→label map, so a missing label costs readability —
  // but dropping the line would silently shorten the professor's confirmed scan.
  const block = buildScanOrderBlock(buildProbeConfigFromPlan({}, PLAN()), { u3: 'Constant time' });
  assert.ok(block.includes('2. u1'));
  assert.equal(block.split('\n').filter((l) => /^\d\./.test(l)).length, 3);
});

test('the block is wrapped in the tag the prompt expects', () => {
  const block = buildScanOrderBlock(buildProbeConfigFromPlan({}, PLAN()), {});
  assert.ok(block.startsWith('<scan_order>'));
  assert.ok(block.trimEnd().endsWith('</scan_order>'));
});

test('an empty scan is treated as no plan at all', () => {
  const cfg = buildProbeConfigFromPlan({}, { probe_mode: 'gapfinder', scan: [] });
  assert.equal(confirmedScanOf(cfg), null);
  assert.equal(buildScanOrderBlock(cfg), null);
});

// ── item 7, wired: the confirmed scan wins inside buildProberMessages ──
// Pure functions passing is not the same as the right block reaching the model.
// These drive the real message builder and read what it produced.

const { buildProberMessages } = require('../../lib/probe-v2.js');

const PAYLOAD = {
  principle_hierarchy: [
    { id: 'u1', label: 'Hashing', kind: 'conceptual', depends_on: [] },
    { id: 'u2', label: 'Collisions', kind: 'conceptual', depends_on: ['u1'] },
    { id: 'u3', label: 'Constant time', kind: 'conceptual', depends_on: ['u2'] },
  ],
  seeds: [{ problem: 'p', answer: 'a', rubric: 'r', extensions: [] }],
  depth_target: 'exam level',
};

const scanOrderTextOf = (msgs) => (msgs[0].content
  .map((b) => b.text || '')
  .find((t) => t.includes('<scan_order>')) || '');

test('a confirmed plan replaces the computed ranking in the real message', () => {
  const cfg = buildProbeConfigFromPlan({ mode: 'gapfinder' }, PLAN());
  // signature: (payload, clientMessages, probeConfig, keepBridgeValue, stripRubric, stripSeedTail, withScanOrder)
  const msgs = buildProberMessages(PAYLOAD, [], cfg, false, false, false, true);
  const block = scanOrderTextOf(msgs);
  assert.ok(block.includes('The professor confirmed this order'), 'the confirmed block must win');
  assert.ok(block.indexOf('Constant time') < block.indexOf('Hashing'), 'and in HIS order');
});

test('with no confirmed plan the computed ranking still runs, untouched', () => {
  // Every material carved before the cutover is this case.
  const msgs = buildProberMessages(PAYLOAD, [], { mode: 'gapfinder' }, false, false, false, true);
  const block = scanOrderTextOf(msgs);
  assert.ok(block.includes('<scan_order>'));
  assert.equal(block.includes('The professor confirmed'), false);
});
