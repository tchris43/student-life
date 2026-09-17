// CONTRACT: the two screens that describe the SAME carve must describe it the same way.
//
// WHY THIS EXISTS. professor.html and decomposition-view.html both put a clock and
// an attempt count on a decomposing probe, and both carry their own copy of the
// numbers behind it — the poll cadence (3s, slowing to 10s after six minutes) and
// the typical carve duration (300000ms, "about five minutes", derived from the
// median of real professor-path carves in token_usage).
//
// They are DUPLICATED, not shared. There is no client module both pages already
// load, and on 2026-09-17 professor.html belonged to another worktree, so extracting
// a shared public/carve-wait.js was not available to the change that added the
// second copy.
//
// Duplication is survivable. SILENT duplication is not: nothing pinned the two
// equal, so the same in-flight carve could tell a professor "usually about five
// minutes" on his materials list and something different on the review screen he
// opened for it — and a re-derivation of the median (which the comments in both
// files invite, if the decomposer's model or output size changes) would leave no
// red test anywhere. That is the failure this pins.
//
// WHAT THIS IS NOT. It does not claim the numbers are RIGHT — only that the two
// files agree. Re-deriving the median is a real change and should move both.
//
// COUNTER-EXAMPLE (proven by injection, 2026-09-17): change TYPICAL_CARVE_MS in
// decomposition-view.html from 300000 to 240000 and this goes red naming both the
// constant and the two values. Same for any of the three DZ_POLL / CARVE_POLL
// fields.
//
// WHEN THE SHARED MODULE LANDS, delete this file — it exists only to cover the gap
// a shared module would close by construction.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const PUB = path.join(__dirname, '..', '..', 'public');
const prof = fs.readFileSync(path.join(PUB, 'professor.html'), 'utf8');
const view = fs.readFileSync(path.join(PUB, 'decomposition-view.html'), 'utf8');

/**
 * Pull `name = <number>` out of a page's inline script.
 *
 * Asserts the match EXISTS rather than returning null, because a renamed constant
 * would otherwise make this whole file pass vacuously — which is the one way a
 * contract test can be worse than no test.
 */
function num(src, file, name) {
  const m = src.match(new RegExp(name + '\\s*:?=?\\s*(\\d+)'));
  assert.ok(m, `${file}: expected to find the constant \`${name}\`. If it was renamed or `
    + 'moved into a shared module, update or delete this contract test — do not leave it '
    + 'matching nothing.');
  return Number(m[1]);
}

test('CONTRACT: both carve screens quote the same typical duration', () => {
  const a = num(prof, 'professor.html', 'TYPICAL_CARVE_MS');
  const b = num(view, 'decomposition-view.html', 'TYPICAL_CARVE_MS');
  assert.strictEqual(b, a,
    `TYPICAL_CARVE_MS disagrees: professor.html=${a}, decomposition-view.html=${b}. `
    + 'Both are derived from the same token_usage median; re-deriving it must move both.');
});

test('CONTRACT: both carve screens use the same words for that duration', () => {
  const words = (src) => (src.match(/TYPICAL_CARVE_WORDS\s*=\s*'([^']+)'/) || [])[1];
  const a = words(prof);
  const b = words(view);
  assert.ok(a, 'professor.html: TYPICAL_CARVE_WORDS not found');
  assert.ok(b, 'decomposition-view.html: TYPICAL_CARVE_WORDS not found');
  assert.strictEqual(b, a,
    `TYPICAL_CARVE_WORDS disagrees: professor.html="${a}", decomposition-view.html="${b}". `
    + 'The number and the words must be re-derived together or the screens contradict each other.');
});

test('CONTRACT: both carve screens poll on the same cadence', () => {
  for (const field of ['fastMs', 'slowMs', 'slowAfterMs']) {
    // DZ_POLL in professor.html, CARVE_POLL in decomposition-view.html — the field
    // names are what is shared, which is why they are matched by field rather than
    // by the object's name.
    const a = num(prof.slice(prof.indexOf('const DZ_POLL')), 'professor.html (DZ_POLL)', field);
    const b = num(view.slice(view.indexOf('const CARVE_POLL')), 'decomposition-view.html (CARVE_POLL)', field);
    assert.strictEqual(b, a,
      `poll cadence \`${field}\` disagrees: professor.html=${a}, decomposition-view.html=${b}. `
      + 'professor.html is the origin and wins; copy its value over.');
  }
});

test('CONTRACT: the long-wait threshold is not longer than the duration it explains', () => {
  // A slowAfterMs BELOW TYPICAL_CARVE_MS would announce "taking longer than usual"
  // on a carve that is still inside its usual window — the indicator crying wolf on
  // every healthy carve, which is how a professor learns to ignore it.
  const typical = num(view, 'decomposition-view.html', 'TYPICAL_CARVE_MS');
  const after = num(view.slice(view.indexOf('const CARVE_POLL')), 'decomposition-view.html (CARVE_POLL)', 'slowAfterMs');
  assert.ok(after >= typical,
    `slowAfterMs (${after}) is below TYPICAL_CARVE_MS (${typical}) — the long-wait notice `
    + 'would fire on carves that are still running normally.');
});
