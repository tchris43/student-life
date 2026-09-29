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
// THE CONTRACT: the "Start something else" line is gated exactly like "My
// projects" — shown only to accounts /api/me/menu reports as paying, hidden on any
// failure (account-menu.js fails closed).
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

test('the "Start something else" line carries a gated menu id', () => {
  // COUNTER-EXAMPLE: the pre-fix markup — `<p style=...>Not here for a probe?` with
  // no data-menu-id, which account-menu.js leaves visible for every account.
  const line = /<p[^>]*>\s*Not here for a probe\?/.exec(html);
  assert.ok(line, 'could not find the "Not here for a probe?" line');
  assert.ok(line[0].includes('data-menu-id="projects"'),
    'the line is untagged, so a free account is offered the paid session picker');
});

test('the dashboard runs the gate over that line, not only the dropdown', () => {
  // COUNTER-EXAMPLE: tagging the line but only ever calling
  // gateAccountMenu(document.getElementById('menu-dropdown'), …) — the tag is
  // outside that root, so nothing hides it.
  const idMatch = /<p[^>]*?\sid="([^"]+)"[^>]*>\s*Not here for a probe\?/.exec(html);
  assert.ok(idMatch, 'the line needs an id so the gate can be pointed at it');
  const call = new RegExp(`gateAccountMenu\\(\\s*document\\.getElementById\\('${idMatch[1]}'\\)`);
  assert.ok(call.test(html), `gateAccountMenu is never run over #${idMatch[1]}`);
});
