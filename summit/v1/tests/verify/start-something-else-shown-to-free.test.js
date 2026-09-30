// @covers M7
//
// BUG (Taylor, 2026-09-29, CS111 pilot walk): a free account landing on the
// dashboard sees "Not here for a probe? Start something else". That link opens the
// paid session picker, so a pilot student is offered the product they have not
// bought and finds out by bouncing off the paywall.
//
// THE CAUSE, in plain words: the 2026-09-19 menu gate only hides entries inside the
// hamburger dropdown that carry a data-menu-id. This line sits in the page body,
// untagged, so the gate never sees it.
//
// THE CONTRACT (revised Taylor 2026-09-30): the line is REMOVED for every account.
// The 09-29 fix gated it to paying accounts; Taylor ruled during the CS111 pilot that
// the dashboard should not offer it at all.
//
// HONEST FLOOR: static check of the markup + wiring, not the pixels. A page that
// tags the line but whose CSS overrides display would still show it; the manual
// walk is the check for that.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'onboarding', 'dashboard.html'), 'utf8');

test('the dashboard no longer offers "Start something else"', () => {
  // COUNTER-EXAMPLE: the 2026-09-29 markup — the line still present, only gated.
  assert.ok(!/Not here for a probe\?/.test(html), 'the "Not here for a probe?" line is still on the page');
  assert.ok(!/id="begin-btn"/.test(html), 'the "Start something else" button is still on the page');
});

test('nothing still wires the removed button', () => {
  // COUNTER-EXAMPLE: deleting the markup but leaving
  // document.getElementById('begin-btn').addEventListener(...) — that throws on
  // null and kills every dashboard script after it.
  assert.ok(!/getElementById\('begin-btn'\)/.test(html), 'a script still reaches for #begin-btn');
  assert.ok(!/getElementById\('home-begin-line'\)/.test(html), 'a script still reaches for #home-begin-line');
});
