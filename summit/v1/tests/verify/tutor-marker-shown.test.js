// @covers L37
// A student saw a "⟦2/2⟧" progress marker in a tutor message (Taylor, Trees course copy
// b719a02d, 2026-11-11). A3 writes a hidden ⟦n/N⟧ marker first in every message; on a
// Bridge Forward turn it wrote TWO — "⟦1/2⟧ … ⟦2/2⟧" (prod message 24117). The page's
// stripLoopMarker removed only the first (no /g), so the second reached the screen.
//
// Runs the page's OWN function cut out of public/index.html, so test and page cannot
// disagree. Counter-example (run): drop the /g flag → the first test goes red.
//
// Run: node --test tests/verify/tutor-marker-shown.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function pageStrip() {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');
  const fn = html.match(/function stripLoopMarker\(text\) \{[\s\S]*?\n    \}/);
  assert.ok(fn, 'stripLoopMarker moved — update this test to find it');
  // eslint-disable-next-line no-new-func
  return new Function(`${fn[0]}\nreturn stripLoopMarker;`)();
}

test('given a tutor message carrying two progress markers (as on a Bridge Forward turn), when it is shown, then neither marker is visible', () => {
  const raw = '⟦1/2⟧\nThat holds. That\'s the whole first idea.\n\n⟦2/2⟧ Now the second: what does `size(t)` return for a leaf?';
  const shown = pageStrip()(raw);
  assert.ok(!/⟦/.test(shown), `marker still shown: ${JSON.stringify(shown)}`);
  assert.match(shown, /what does `size\(t\)` return for a leaf\?/);
});

test('given a tutor message with no marker, when it is shown, then nothing is removed', () => {
  const prose = 'Each branch is itself a tree: 3/4 of them here are leaves.';
  assert.equal(pageStrip()(prose), prose);
});
