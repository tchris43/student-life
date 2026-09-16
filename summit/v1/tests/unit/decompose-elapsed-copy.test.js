// THE WAIT THE PROFESSOR IS PROMISED MUST MATCH THE WAIT HE IS SHOWN.
//
// WHY THIS EXISTS (2026-09-16). A single carve attempt genuinely takes 4-5
// minutes -- median 304s over the real professor-path carves in token_usage --
// and until now the professor saw a rotating spinner and nothing else for all of
// it. The fix is an up-front "usually about five minutes" plus a live elapsed
// clock. Those are two separate strings in professor.html, and the failure mode
// is that one of them gets edited and the other does not: the note promises five
// minutes while the clock says "longer than the usual four", which reads as the
// page contradicting itself and is worse than either alone.
//
// WHAT IT PINS:
//   1. fmtElapsed is a real m:ss clock at the boundaries that bite -- zero, the
//      single-digit-seconds zero pad, the minute rollover, and a negative input
//      from a skewed client clock (which must read 0:00, never '-1:59').
//   2. The typical-duration constant, the words used for it, and the note copy
//      all agree with each other.
//   3. No percentage is rendered in the decomposing box. The carve is one
//      one-shot model call with no intermediate signal, so any percentage would
//      be invented -- the explicit instruction on this work was "do NOT fake
//      progress".
//
// COUNTER-EXAMPLES (each run, see the per-test notes):
//   - Change TYPICAL_CARVE_MS to 240000 without touching the note -> test 2 red.
//   - Drop the zero pad in fmtElapsed -> test 1 red.
//   - Add a '%' readout to the box -> test 3 red.
//
// Run: node --test tests/unit/decompose-elapsed-copy.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'professor.html'),
  'utf8',
);

/**
 * Lift a standalone function declaration out of the page's inline script and
 * make it callable. Deliberately crude: it only works on a self-contained
 * function, which is why fmtElapsed is written as one. If this throws, the
 * function moved or grew a dependency and the extraction -- not the product --
 * is what needs fixing.
 */
function lift(name) {
  const re = new RegExp('function ' + name + '\\s*\\([\\s\\S]*?\\n    \\}', 'm');
  const src = HTML.match(re);
  assert.ok(src, 'could not find function ' + name + ' in professor.html');
  // eslint-disable-next-line no-new-func
  return new Function(src[0] + '; return ' + name + ';')();
}

function readConst(name) {
  const m = HTML.match(new RegExp('const ' + name + " = ([^;]+);"));
  assert.ok(m, 'could not find const ' + name + ' in professor.html');
  // eslint-disable-next-line no-eval
  return eval(m[1]);
}

test('fmtElapsed is a real clock at the boundaries', () => {
  const fmtElapsed = lift('fmtElapsed');

  assert.equal(fmtElapsed(0), '0:00');            // first paint, before a second has passed
  // COUNTER-EXAMPLE: drop the `(secs < 10 ? '0' : '')` pad and this reads '0:9'.
  assert.equal(fmtElapsed(9_000), '0:09');
  assert.equal(fmtElapsed(59_999), '0:59');       // floors, never rounds up into a minute that has not happened
  assert.equal(fmtElapsed(60_000), '1:00');
  assert.equal(fmtElapsed(304_000), '5:04');      // the measured median carve
  assert.equal(fmtElapsed(661_000), '11:01');     // the slowest real carve on record
  // A browser clock behind the server's would otherwise render '-1:59'. Clamped.
  // COUNTER-EXAMPLE: remove the Math.max(0, ...) and this goes red.
  assert.equal(fmtElapsed(-5_000), '0:00');
});

test('the promised duration and the words describing it agree', () => {
  const ms = readConst('TYPICAL_CARVE_MS');
  const words = readConst('TYPICAL_CARVE_WORDS');

  // The number is derived from token_usage, not chosen; see the comment above the
  // constant. This asserts only that it stays a whole number of minutes with a
  // spelled-out name that matches -- editing one without the other is the defect.
  const minutes = ms / 60000;
  assert.ok(Number.isInteger(minutes), 'TYPICAL_CARVE_MS should be whole minutes, got ' + ms);
  const NAMES = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  assert.equal(words, 'about ' + NAMES[minutes - 1] + ' minutes');

  // ...and the up-front note in the markup says the same thing, because that is
  // the sentence that sets the expectation at second zero.
  // COUNTER-EXAMPLE: change TYPICAL_CARVE_MS to 240000 and leave the note alone.
  const note = HTML.match(/<div class="dz-note">([\s\S]*?)<\/div>/);
  assert.ok(note, 'the decomposing box lost its dz-note');
  assert.ok(
    note[1].includes(words),
    'the up-front note must promise the same duration the clock measures against; note was: ' + note[1],
  );
});

test('every sentence that promises a duration promises the same one', () => {
  // THREE strings on this page tell a professor how long a carve takes: the
  // first-run explainer he reads before uploading, the lead line while it is
  // building, and the note under the spinner. Two of them said "a couple of
  // minutes" -- written when the carve was faster -- so the page contradicted its
  // own clock, which said "longer than the usual about five minutes". A professor
  // who was promised two minutes and is looking at 5:30 has been told the page is
  // broken, by the page.
  // COUNTER-EXAMPLE: put either 'a couple of minutes' string back and this goes red.
  assert.ok(
    !/couple of minutes/i.test(HTML),
    'professor.html still promises "a couple of minutes" somewhere -- it must match TYPICAL_CARVE_WORDS',
  );
  // ...and all three still SAY something, rather than having quietly dropped the
  // promise: the first-run explainer, the lead line shown while a probe builds,
  // and the note under the spinner.
  const spelled = readConst('TYPICAL_CARVE_WORDS').replace(/^about /, '');   // 'five minutes'
  const SITES = [
    [/Building the first probe takes[\s\S]{0,40}?minutes\./, 'the first-run explainer'],
    [/'This usually takes about [a-z]+ minutes\. It will appear below/, 'the building lead line'],
    [/<div class="dz-note">([\s\S]*?)<\/div>/, 'the note under the spinner'],
  ];
  for (const [re, where] of SITES) {
    const hit = HTML.match(re);
    assert.ok(hit, where + ' is gone from professor.html');
    assert.ok(
      hit[0].includes(spelled),
      where + ' must promise "' + spelled + '"; it says: ' + hit[0].replace(/\s+/g, ' ').slice(0, 120),
    );
  }
});

test('the decomposing box never shows a percentage', () => {
  // The carve is ONE model call. A bar that crawls to 90% and sits there is a
  // worse lie than a spinner, so the box may show elapsed time and an attempt
  // number and nothing that looks like completion.
  // COUNTER-EXAMPLE: add `line += ' - ' + pct + '%'` to renderDzElapsed.
  const fn = HTML.match(/function renderDzElapsed\(\)[\s\S]*?\n    \}/);
  assert.ok(fn, 'renderDzElapsed is gone -- the elapsed readout is the whole feature');
  assert.ok(!/%/.test(fn[0]), 'renderDzElapsed must not render a percentage');

  const box = HTML.match(/<div id="decomposing">[\s\S]*?\n          <\/div>/);
  assert.ok(box, 'could not find the #decomposing box');
  assert.ok(!/%/.test(box[0]), 'the decomposing markup must not render a percentage');
});
