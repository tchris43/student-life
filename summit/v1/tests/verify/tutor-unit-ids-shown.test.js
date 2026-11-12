// @covers L39
// Students on the CS 111 Linked Lists course copy saw the tutor's internal unit ids and
// agent names (Taylor, 2026-11-11): "U1 is closed. On to u2" (prod message 24191),
// "That's u3 built" (24209), and the page's own "Ask Agent 3 in the box below".
// The Linked Lists plan names its units bare "u1".."u4", and A3 has them in context.
//
// Runs the page's OWN function cut out of public/index.html, so test and page cannot
// disagree. Counter-examples (run): delete swapUnitIds from either strip chain → test 3
// goes red; restore "Ask Agent 3" in any string → test 4 goes red.
//
// Run: node --test tests/verify/tutor-unit-ids-shown.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');

function pageSwap() {
  const fn = html.match(/function swapUnitIds\(text, labels\) \{[\s\S]*?\n    \}/);
  assert.ok(fn, 'swapUnitIds missing or moved — update this test to find it');
  // eslint-disable-next-line no-new-func
  return new Function(`${fn[0]}\nreturn swapUnitIds;`)();
}

// The Linked Lists template's own ids and labels (master_gameplan.decomposition).
const LL = { u1: 'First and rest', u2: 'Walker versus list', u3: 'Answer from the rest', u4: 'Take or leave' };

test('given a tutor message naming units by id, when it is shown, then each id reads as the unit name', () => {
  const shown = pageSwap()('U1 is closed. On to u2: what does a walker change?\n\nThat\'s u3 built.', LL);
  assert.ok(!/\bu\d+\b/i.test(shown), `unit id still shown: ${JSON.stringify(shown)}`);
  assert.match(shown, /First and rest is closed\. On to Walker versus list:/);
  assert.match(shown, /That's Answer from the rest built\./);
});

test('given code that happens to use a unit-id-shaped name, when it is shown, then the code is untouched', () => {
  const raw = 'Trace this:\n```python\nu1 = Link(3)\nprint(u1.first)\n```\nand `u2.rest` too.';
  assert.equal(pageSwap()(raw, LL), raw);
});

test('given no unit list for this session, when a message is shown, then nothing changes', () => {
  const raw = 'On to u2.';
  assert.equal(pageSwap()(raw, null), raw);
  assert.equal(pageSwap()(raw, {}), raw);
});

test('both tutor render paths (streaming and final) run the unit-id swap', () => {
  const chains = html.match(/=[^=\n;]*stripCoreLoopTag\([^\n;]*stripLoopMarker\([^\n;]*/g) || [];
  assert.ok(chains.length >= 2, 'strip chains moved — update this test');
  for (const c of chains) assert.match(c, /swapUnitIds\(/, `a render path skips the swap: ${c}`);
});

test('no student-visible page string names an internal agent', () => {
  const visible = html.match(/(placeholder|textContent)\s*=[^;]*Agent \d[^;]*;|\+\s*'[^']*Agent \d[^']*'/g) || [];
  assert.deepEqual(visible, [], `agent name in page copy: ${visible.join(' | ')}`);
});
