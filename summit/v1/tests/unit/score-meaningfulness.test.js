// CONTRACT TEST — the score has to MEAN something, not merely be well-formed (2026-09-08).
//
// THE FAILURE THIS EXISTS FOR. Agent 4 used to emit per-principle element counts AND
// separately type a 0-100 number, and the backend stored the typed one. Session
// 67eab3f1 emitted principle_scores summing to 8/18 — 44% coverage — and typed 62.
// Two other Isaiah sessions, at 67% and 71% coverage, ALSO stored 62. The number had
// come loose from the evidence and drifted to a familiar-feeling value.
//
// Scott's rule, which A4 was given and could not hold itself to: "if your score would
// come out identical across sessions of visibly different quality, the score is
// wrong." A model cannot enforce that about itself. A formula can — and this file is
// what checks the formula still does.
//
// WHY IT IS SEPARATE FROM computed-score.test.js. That file pins WELL-FORMEDNESS: the
// clamp, the null fallbacks, the malformed-entry accounting, the renormalisation. All
// necessary, and all of it would stay green if the function started returning the
// constant 62 for every input that happens to be in range. Every property here is
// about the score TRACKING THE EVIDENCE, which is the thing the number is for.
//
// These are characterization tests — the code already behaves correctly. Each carries
// the counter-example that would break it.
//
// Origin: Taylor 2026-09-08 — oracles_v1.md property S-6, the only one of the five
// scorer properties that was about meaning rather than shape, and the only one with
// nothing checking it.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { computeSessionScore } = require('../../lib/computed-score.js');

// A score input at a chosen coverage, expressed as whole principles so the ratios
// are exact and a reader can hand-recompute — which is Scott's acceptance test.
function atCoverage(k, n) {
  return { principle_scores: [{ k, n }] };
}

// CONTRACT 1 — THE ORIGINAL BUG, pinned as a regression.
// The three real Isaiah sessions all stored 62. Their coverages must now produce
// three DIFFERENT numbers, and each must track its own evidence.
// Counter-example: return a constant from computeSessionScore — red here first.
test('the three sessions that all scored 62 now score differently', () => {
  const a = computeSessionScore(atCoverage(8, 18));    // 44%
  const b = computeSessionScore(atCoverage(67, 100));  // 67%
  const c = computeSessionScore(atCoverage(71, 100));  // 71%

  assert.equal(a.score, 44);
  assert.equal(b.score, 67);
  assert.equal(c.score, 71);

  const distinct = new Set([a.score, b.score, c.score]);
  assert.equal(distinct.size, 3,
    'sessions of visibly different quality must not collapse to one number');
});

// CONTRACT 2 — MONOTONIC IN EVIDENCE. More of the same denominator scores higher.
// This is the property that makes the number an actual measurement rather than a
// label: a learner who produced strictly more cannot be scored lower.
// Counter-example: swap sumK/sumN for sumN/sumK, or subtract instead of add — red.
test('producing more, out of the same total, always scores higher', () => {
  let previous = -1;
  for (let k = 0; k <= 10; k += 1) {
    const { score } = computeSessionScore(atCoverage(k, 10));
    assert.ok(score > previous,
      `coverage ${k}/10 scored ${score}, not above the previous ${previous}`);
    previous = score;
  }
});

// CONTRACT 3 — THE ENDS ARE REAL. Nothing produced is 0; everything produced is 100.
// A formula that compressed toward the middle would still be monotonic and would
// still look reasonable on a report, while making a perfect session indistinguishable
// from a good one.
// Counter-example: rescale to `50 + 50 * coverage` — contract 2 stays green, this fails.
test('a full session scores 100 and an empty one scores 0', () => {
  assert.equal(computeSessionScore(atCoverage(10, 10)).score, 100);
  assert.equal(computeSessionScore(atCoverage(0, 10)).score, 0);
});

// CONTRACT 4 — THE TRANSFER TERM CHANGES THE ANSWER.
// Two sessions with identical coverage that differ only in how much of the closing
// problem landed must not score the same. If they do, the 0.30 weight is decorative
// and the closing problem stops counting for anything.
// Counter-example: set TRANSFER_WEIGHT to 0 — red here, and every other scorer test
// stays green, which is what makes this worth its own assertion.
test('the closing problem actually moves the score', () => {
  const base = atCoverage(6, 10);
  const landed = computeSessionScore({ ...base, application_score: { j: 4, m: 4 } });
  const missed = computeSessionScore({ ...base, application_score: { j: 0, m: 4 } });

  assert.notEqual(landed.score, missed.score,
    'the transfer term must contribute, or the closing problem measures nothing');
  assert.ok(landed.score > missed.score, 'landing the transfer must score higher');
  assert.equal(landed.transferUsed, true);
});

// CONTRACT 5 — AN ABSENT TRANSFER IS NOT A FAILED ONE, and this is where the score
// stops being a measurement if it is wrong. Scott: the closing problem is "frequently
// ABSENT (the session ends before the close is posed) — this is normal, not an error."
// Treating absent as 0/m multiplies every such score by 0.70, so a learner who simply
// ran out of time is scored below an identical learner who got a closing problem and
// blew it. Renormalising is what keeps the number about what they demonstrated.
// Counter-example: drop the renormalisation and score absent as coverage * 0.70 — red.
test('a session that ran out of time outscores one that failed the transfer', () => {
  const base = atCoverage(6, 10);
  const ranOut = computeSessionScore(base);
  const failed = computeSessionScore({ ...base, application_score: { j: 0, m: 4 } });

  assert.equal(ranOut.transferUsed, false);
  assert.equal(ranOut.score, 60, 'absent transfer renormalises to pure coverage');
  assert.ok(ranOut.score > failed.score,
    'never posing the problem must not be scored as failing it');
});

// CONTRACT 6 — NEGATIVE. Overshooting the transfer cannot buy extra credit.
// j/m is clamped at 1, so a scorer emitting j > m (which A4 has no schema guarantee
// against) cannot push a mediocre coverage past a strong one.
// Counter-example: remove the Math.min(j / m, 1) clamp — red.
test('overshooting the transfer cannot inflate past a full one', () => {
  const base = atCoverage(6, 10);
  const full = computeSessionScore({ ...base, application_score: { j: 4, m: 4 } });
  const absurd = computeSessionScore({ ...base, application_score: { j: 40, m: 4 } });

  assert.equal(absurd.score, full.score, 'j > m must clamp, not scale');
});
