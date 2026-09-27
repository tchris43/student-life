// Tests for lib/learner-score-display.js — the learner's 70-100 display scale.
//
// Taylor ruled the mapping 2026-09-22: floor at 70, Core at 80, Advanced at 90,
// Excellent at 100, with the raw Scorer number untouched underneath.

'use strict';

const test = require('node:test');
const assert = require('node:assert');

const D = require('../../lib/learner-score-display');
const L = require('../../lib/tier-ladder');

// ── The floor — the whole point of the feature ────────────────────────────────

test('no raw score, however low, ever displays below 70', () => {
  // THE RULING ITSELF. CE: return the raw value unchanged and 0..69 all go red.
  for (let r = 0; r <= 100; r += 1) {
    assert.ok(D.toLearnerScore(r) >= 70, `raw ${r} displayed ${D.toLearnerScore(r)}`);
  }
});

test('the four band floors land exactly where Taylor named them', () => {
  // "70 at the lowest for forming. 80 would be core, 90 advanced, 100 excellent."
  // CE: change any band's display floor and one of these goes red.
  assert.equal(D.toLearnerScore(0), 70);                 // Forming floor
  assert.equal(D.toLearnerScore(L.CUTOFFS.core), 80);    // Core floor      (raw 70)
  assert.equal(D.toLearnerScore(L.CUTOFFS.advanced), 90);// Advanced floor  (raw 80)
  assert.equal(D.toLearnerScore(L.CUTOFFS.mastery), 100);// Excellent       (raw 90)
  assert.equal(D.toLearnerScore(100), 100);
});

// ── What must NOT change ──────────────────────────────────────────────────────

test('the remap never moves a learner into a different tier', () => {
  // The load-bearing invariant: this is presentation, not re-scoring. A raw score
  // and its displayed score must name the same band.
  // CE: bump any band's raw edge without bumping its display edge — e.g. map raw
  // 69 to 80 — and the band names stop agreeing.
  for (let r = 0; r <= 100; r += 1) {
    // `name` is the canonical field on the shared table (lib/ also aliases it to
    // `label` for older server call sites) — compare on `name` so this test does
    // not silently pass by matching undefined against undefined.
    const rawBand = D.bandForRaw(r);
    const shown = D.toLearnerScore(r);
    const shownBand = D.bandForDisplay(shown);
    assert.ok(rawBand && rawBand.name, `raw ${r} produced no band`);
    assert.equal(shownBand.name, rawBand.name, `raw ${r} -> ${shown} changed band`);
  }
});

test('a value just under a tier cutoff never displays as the tier above', () => {
  // The off-by-one that would silently promote. TWO guards hold it and either
  // one alone is sufficient: Math.floor, and the Math.min(.., displaySpan - 1)
  // clamp. CE: remove BOTH (round + no clamp) and raw 69 displays 80, i.e. Core.
  // Verified 2026-09-22 — removing only one of the two leaves this green, which
  // is why the CE names both.
  assert.equal(D.toLearnerScore(L.CUTOFFS.core - 1), 79);
  assert.equal(D.toLearnerScore(L.CUTOFFS.advanced - 1), 89);
  assert.equal(D.toLearnerScore(L.CUTOFFS.mastery - 1), 99);
});

test('the display scale is monotonic — a better raw score never shows worse', () => {
  // CE: reverse the offset arithmetic inside a band and this goes red.
  let prev = -1;
  for (let r = 0; r <= 100; r += 1) {
    const cur = D.toLearnerScore(r);
    assert.ok(cur >= prev, `raw ${r} displayed ${cur} after ${prev}`);
    prev = cur;
  }
});

// ── Absence is not a low score ────────────────────────────────────────────────

test('an unscored principle stays null instead of becoming a 70', () => {
  // "not probed" and "probed and weak" are different claims. Turning null into 70
  // invents a measurement on a principle nobody asked about.
  // CE: `if (raw == null) return 70;` and all four go red.
  assert.equal(D.toLearnerScore(null), null);
  assert.equal(D.toLearnerScore(undefined), null);
  assert.equal(D.toLearnerScore(NaN), null);
  assert.equal(D.toLearnerScore('72'), null);
});

test('an out-of-range raw score is clamped, not extrapolated', () => {
  // CE: drop the clamp and a bad row displays above 100 or below 70.
  assert.equal(D.toLearnerScore(-20), 70);
  assert.equal(D.toLearnerScore(150), 100);
});

// ── Agreement with the ladder ─────────────────────────────────────────────────

test('the band table is derived from tier-ladder, not a second copy of it', () => {
  // THE DRIFT GUARD. If someone re-rules CUTOFFS and leaves this table alone, the
  // printed number and the tier name disagree. CE: hardcode 70/80/90 in BANDS
  // instead of reading CUTOFFS, then change CUTOFFS.core — this goes red.
  assert.deepEqual(
    D.BANDS.map((b) => b.raw),
    [0, L.CUTOFFS.core, L.CUTOFFS.advanced, L.CUTOFFS.mastery],
  );
});

// ── THE SYNC GUARD ────────────────────────────────────────────────────────────
// public/learner-scale.js is the ONE band table, shared by the server and by
// probe.html / index.html / demo/session.html via <script src>. Because a browser
// cannot require() lib/tier-ladder.js, its raw band floors are literals there.
// THIS TEST IS THE ONLY THING KEEPING THE TWO IN STEP — it is the sync mechanism
// Taylor asked for ("if that is easy to keep in sync that would be best"), so do
// not delete it as redundant.
test('the shared scale\'s raw band floors equal tier-ladder\'s CUTOFFS', () => {
  // CE: change RAW_CORE in public/learner-scale.js (or CUTOFFS.core in
  // tier-ladder.js) without changing the other, and this goes red.
  const shared = require('../../public/learner-scale.js');
  assert.deepEqual(shared.RAW_BAND_FLOORS, {
    core: L.CUTOFFS.core,
    advanced: L.CUTOFFS.advanced,
    mastery: L.CUTOFFS.mastery,
  });
});

test('the server module and the shared browser file are the same table', () => {
  // lib/learner-score-display.js is a thin re-export. If someone reintroduces a
  // second implementation there, these stop agreeing.
  // CE: hardcode a different BANDS array in lib/learner-score-display.js.
  const shared = require('../../public/learner-scale.js');
  assert.deepEqual(D.BANDS.map((b) => [b.raw, b.display, b.name]),
                   shared.BANDS.map((b) => [b.raw, b.display, b.name]));
  for (let r = 0; r <= 100; r += 1) {
    assert.equal(D.toLearnerScore(r), shared.toLearnerScore(r), `raw ${r} disagreed`);
  }
});

test('no browser page hand-mirrors the band cuts any more', () => {
  // The drift this whole refactor exists to kill: the demo banded Expert at 85
  // while the product used 90, because each page owned a copy of the numbers.
  // CE: paste a literal `score >= 85` band ladder back into either page.
  const fs = require('node:fs');
  const path = require('node:path');
  const pages = ['probe.html', path.join('demo', 'session.html')];
  for (const page of pages) {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', page), 'utf8');
    assert.ok(src.includes('/learner-scale.js'),
      `${page} does not load the shared scale`);
    assert.ok(!/score\s*>=\s*85\b/.test(src),
      `${page} still carries a hand-mirrored band cut (score >= 85)`);
  }
});

// ── The session score card (Taylor ruled the tier move 2026-09-22) ────────────
// The card's rendering lives inline in index.html and is DOM-bound, so what is
// pinned here is the part that can silently regress: that it reads the shared
// scale, and that the numeric delta is gone. The delta is the whole reason the
// tier move exists — below raw 70 a real +22 shrinks to +3.
test('the session score card reads the shared scale and no longer prints a numeric delta', () => {
  // CE: restore `const delta = score - starting_point;` in renderScoreCard, or
  // drop the <script src="/learner-scale.js"> tag, and this goes red.
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');
  assert.ok(src.includes('/learner-scale.js'), 'index.html does not load the shared scale');
  assert.ok(!/const\s+delta\s*=\s*score\s*-\s*starting_point/.test(src),
    'the numeric delta is back — a real +22 will print as +3');
  assert.ok(/bandForRaw\(rawStart\)/.test(src) && /bandForRaw\(rawScore\)/.test(src),
    'the tier move must be computed from the RAW scores, not the shifted ones');
});

test('two raw scores that display the same still read as a climb, not as no change', () => {
  // THE REASON DIRECTION COMES FROM RAW. Below 70 the scale is 7:1, so many raw
  // pairs collide on one display value; a display-derived delta would call real
  // progress "no change". Found rather than hardcoded, so the test survives a
  // re-ruling of the cutoffs.
  // CE: compute direction from toLearnerScore(raw) instead of from raw.
  let collision = null;
  for (let a = 0; a < 70 && !collision; a += 1) {
    for (let b = a + 1; b < 70; b += 1) {
      if (D.toLearnerScore(a) === D.toLearnerScore(b)) { collision = [a, b]; break; }
    }
  }
  assert.ok(collision, 'expected at least one raw pair to share a display value');
  const [lo, hi] = collision;
  assert.equal(D.toLearnerScore(lo), D.toLearnerScore(hi));
  assert.ok(hi > lo, 'the raw comparison is what must drive the arrow');
});

test('a climb inside one tier and a climb across tiers are distinguishable', () => {
  // The card says "↑ within Forming" for the first and "↑ Forming → Advanced" for
  // the second; both come from bandForRaw, so this pins the inputs it reads.
  // CE: make bandForRaw take a display value and both cases collapse.
  assert.equal(D.bandForRaw(42).name, D.bandForRaw(64).name);          // within
  assert.notEqual(D.bandForRaw(65).name, D.bandForRaw(82).name);       // across
});
