// @covers L37
// Every tutor turn showed students an internal header line, e.g.
// "[Agent 3 — August 31 — Core Loop — Open — 5/5 — Apply]" (Taylor, CS 111 walk
// 2026-11-11). agent3.md / agent3_project.md tell A3 to open every message with it; the
// page's display strip (stripCoreLoopTag in public/index.html) existed but was switched
// off on 2026-08-10 so Taylor could watch the loop live.
//
// This runs the page's OWN function, cut out of index.html, so the test and the page
// cannot disagree. Both the live-stream path and the resume/replay path call it
// (index.html: assistantBubble.textContent = stripCoreLoopTag(…) and addMessage).
//
// Counter-example (run): set STRIP_CORE_LOOP_TAG back to false → red.
//
// Run: node --test tests/verify/tutor-header-shown.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function pageStrip() {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');
  const flag = html.match(/const STRIP_CORE_LOOP_TAG = (true|false);/);
  const fn = html.match(/function stripCoreLoopTag\(text\) \{[\s\S]*?\n    \}/);
  assert.ok(flag && fn, 'stripCoreLoopTag or its flag moved — update this test to find them');
  // eslint-disable-next-line no-new-func
  return new Function(`${flag[0]}\n${fn[0]}\nreturn stripCoreLoopTag;`)();
}

test('given a tutor message that opens with the internal Core Loop header, when it is shown to the student, then the header line is gone and the question remains', () => {
  const strip = pageStrip();
  const raw = '[Agent 3 — August 31 — Core Loop — Open — 5/5 — Apply]\n\nYou have a tree `t`. What does `[f(b) for b in t.branches]` give you?';
  const shown = strip(raw);
  assert.ok(!/Agent 3|Core Loop/.test(shown), `header still shown: ${shown.slice(0, 80)}`);
  assert.match(shown, /^You have a tree `t`\./);
});

test('given a tutor message with no header but a bracket in its prose, when it is shown, then nothing is removed', () => {
  const strip = pageStrip();
  const prose = 'Look at [f(b) for b in t.branches] — what does each f(b) return?';
  assert.equal(strip(prose), prose);
});
