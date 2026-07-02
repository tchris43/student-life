// Unit tests for the Fluency strength module (Spec C slice 1). Pure functions —
// no DB. Tested against a FIXED TEST_CONFIG (not Scott's placeholder numbers) so
// we pin the MECHANISM; counter-examples = wrong direction / wrong unit.
//
// Run: node --test tests/unit/fluency-strength.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  computeRetention, computeAutomaticity, spacingGain, latencyScore, isFailure, UNKNOWN, DAY_MS,
} = require('../../lib/fluency-strength.js');

const TEST_CONFIG = {
  initialHalfLifeDays: 1,
  resetHalfLifeDays: 0.5,
  multiplierByAssistance: { none: 2, some: 1.5 },
  defaultMultiplier: 1,
  bjorkPeakRetrievability: 0.5, // full growth at r≤0.5, none at r=1 (massed)
  automaticity: {
    recencyHalfLifeDays: 7, fastLatencyMs: 1000, slowLatencyMs: 5000,
  },
};

const BASE = Date.UTC(2026, 0, 1); // fixed anchor (ms)
const at = (days) => BASE + days * DAY_MS;
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// ---------- computeRetention ----------

test('retention: empty reps → UNKNOWN', () => {
  assert.equal(computeRetention([], at(0), TEST_CONFIG), UNKNOWN);
});

test('retention: a single (massed) rep does NOT grow h — stays at initial', () => {
  const reps = [{ assistance_level: 'none', outcome: 'ok', created_at: at(0) }];
  // first rep is massed (elapsed 0 → spacingGain 0) → h stays at initial = 1
  close(computeRetention(reps, at(1), TEST_CONFIG), 0.5);  // 1 half-life on h=1
  close(computeRetention(reps, at(2), TEST_CONFIG), 0.25);
});

test('retention: unknown assistance label → defaultMultiplier (no growth)', () => {
  const reps = [{ assistance_level: 'mystery', outcome: 'ok', created_at: at(0) }];
  // h = 1 × defaultMultiplier(1) × 1 = 1
  close(computeRetention(reps, at(1), TEST_CONFIG), 0.5);
});

test('retention: a failed rep RESETS half_life small', () => {
  const reps = [
    { assistance_level: 'none', outcome: 'ok', created_at: at(0) },   // massed → h stays 1
    { assistance_level: 'none', outcome: 'fail', created_at: at(1) },  // fail → h = 0.5
  ];
  close(computeRetention(reps, at(1.5), TEST_CONFIG), 0.5); // 0.5 days on h=0.5 → 2^-1
});

test('retention: spacing — recalling while SPACED grows h more than massed', () => {
  const fresh = [
    { assistance_level: 'none', outcome: 'ok', created_at: at(0) },
    { assistance_level: 'none', outcome: 'ok', created_at: at(0.5) }, // recalled fresh
  ];
  const overdue = [
    { assistance_level: 'none', outcome: 'ok', created_at: at(0) },
    { assistance_level: 'none', outcome: 'ok', created_at: at(4) },   // recalled overdue
  ];
  // Compare retention 10 days after each one's LAST rep: bigger h ⇒ higher.
  const rFresh = computeRetention(fresh, at(0.5) + 10 * DAY_MS, TEST_CONFIG);
  const rOverdue = computeRetention(overdue, at(4) + 10 * DAY_MS, TEST_CONFIG);
  assert.ok(rOverdue > rFresh, `overdue ${rOverdue} should beat fresh ${rFresh}`);
});

test('retention: massed cramming does NOT inflate h (the spacing fix)', () => {
  // 5 clean reps within one minute — all massed (no waiting between them).
  const reps = [];
  for (let i = 0; i < 5; i += 1) {
    reps.push({ assistance_level: 'none', outcome: 'ok', created_at: at(0) + i * 60000 });
  }
  // each massed → spacingGain ≈ 0 → h stays ≈ initial(1). A model that multiplied
  // regardless of spacing would give h ≈ 2^5 = 32 → retention ≈ 0.978 one day later.
  const r = computeRetention(reps, at(0) + 5 * 60000 + DAY_MS, TEST_CONFIG);
  assert.ok(r < 0.6, `cramming must not inflate durability: got ${r}`);
});

test('spacingGain: full at/below peak, zero when massed, linear between', () => {
  close(spacingGain(0.5, TEST_CONFIG), 1);    // at peak → full
  close(spacingGain(0.2, TEST_CONFIG), 1);    // below peak → full
  close(spacingGain(1, TEST_CONFIG), 0);      // massed → none
  close(spacingGain(0.75, TEST_CONFIG), 0.5); // midpoint of [0.5, 1]
});

// ---------- computeAutomaticity ----------

test('automaticity: empty → UNKNOWN', () => {
  assert.equal(computeAutomaticity([], at(0), TEST_CONFIG), UNKNOWN);
});

test('automaticity: fast + correct → 1, slow + wrong → 0', () => {
  const fast = [{ correct: true, latency_ms: 500, created_at: at(0) }];
  const slow = [{ correct: false, latency_ms: 6000, created_at: at(0) }];
  close(computeAutomaticity(fast, at(0), TEST_CONFIG), 1.0);
  close(computeAutomaticity(slow, at(0), TEST_CONFIG), 0.0);
});

test('automaticity: FAST + WRONG → 0 (correct gates speed — Scott #3)', () => {
  // The counter-example for the old blend, which leaked latencyWeight·speed > 0.
  const fastWrong = [{ correct: false, latency_ms: 500, created_at: at(0) }];
  close(computeAutomaticity(fastWrong, at(0), TEST_CONFIG), 0.0);
});

test('automaticity: correct-but-slow scores low (speed still matters among correct)', () => {
  const correctSlow = [{ correct: true, latency_ms: 5000, created_at: at(0) }];
  close(computeAutomaticity(correctSlow, at(0), TEST_CONFIG), 0.0); // slowLatencyMs → 0 speed
  const correctMid = [{ correct: true, latency_ms: 3000, created_at: at(0) }];
  close(computeAutomaticity(correctMid, at(0), TEST_CONFIG), 0.5); // midpoint
});

test('automaticity: recency-weighted — recent good dominates old bad', () => {
  const items = [
    { correct: false, latency_ms: 6000, created_at: at(0) },   // old + bad
    { correct: true, latency_ms: 500, created_at: at(14) },     // recent + good
  ];
  const score = computeAutomaticity(items, at(14), TEST_CONFIG);
  assert.ok(score > 0.7, `recent-good should dominate: ${score}`);
});

test('latencyScore: clamps fast→1, slow→0, null→0, linear between', () => {
  const cfg = TEST_CONFIG.automaticity;
  close(latencyScore(500, cfg), 1);
  close(latencyScore(5000, cfg), 0);
  assert.equal(latencyScore(null, cfg), 0);
  close(latencyScore(3000, cfg), 0.5); // midpoint of [1000,5000]
});

test('isFailure: recognizes the failure outcomes', () => {
  assert.ok(isFailure('fail') && isFailure('failed') && isFailure('incorrect'));
  assert.ok(!isFailure('ok') && !isFailure('pass'));
});
