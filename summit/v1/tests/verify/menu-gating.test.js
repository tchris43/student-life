// @covers M7
//
// BUG (Taylor, 2026-09-19): a free, non-paying user is shown the whole menu —
// Fluency mode, FAQ, My projects — and Settings offers everything a paying account
// gets. Clicking any of the paid surfaces gets them a 402 from the server (the
// entitlement gates in lib/fluency-drill.js:773 and friends hold), so nothing leaks,
// but the learner is handed a menu of things they cannot have and finds that out by
// bouncing off a refusal.
//
// THE CAUSE, in plain words: there is no gating to get wrong. The menu is STATIC
// MARKUP, copy-pasted per page — public/onboarding/dashboard.html:483-487 and
// public/faq.html:121-123 each hardcode the same four links, with no account state
// anywhere near them. Nothing decides; every account sees the same list.
//
// The contract: ONE pure decision (lib/menu.js decideMenu) that both the pages and
// the server read, so they cannot disagree about who sees what.
//
// RED-BEFORE-GREEN: decideMenu currently ships as a stub returning everything to
// everyone — today's markup, expressed as a function — so the free-user tests fail
// on their assertions.
//
// WHAT THIS DOES NOT COVER (honest floor): this pins the DECISION, not the pixels.
// A page that ignores decideMenu and keeps rendering its hardcoded <a> tags passes
// every test here. That gap closes with a browser spec, not with this file.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { decideMenu } = require('../../lib/menu.js');

// The two accounts. "Paying" is the entitled state however it was reached — credits,
// an active subscription, or a bypass grant; this function takes the resolved answer
// rather than re-deriving it, so there is exactly one place that decides what paying
// means.
const FREE = { isPaying: false, isInstructor: false };
const PAID = { isPaying: true, isInstructor: false };

const PAID_ONLY = ['fluency', 'projects'];

// ── The free account ─────────────────────────────────────────────────────────

test('a free user is not shown Fluency mode', () => {
  // COUNTER-EXAMPLE: the live markup. dashboard.html:484 renders
  // `<a class="menu-item" href="/fluency.html">Fluency mode</a>` unconditionally.
  assert.ok(!decideMenu(FREE).menu.includes('fluency'));
});

test('a free user is not shown My projects', () => {
  assert.ok(!decideMenu(FREE).menu.includes('projects'));
});

test('a free user is not shown the FAQ', () => {
  // Taylor's call, 2026-09-19: the FAQ is part of the paid surface for the pilot.
  // COUNTER-EXAMPLE: faq.html:122 links to itself from its own menu, so a free user
  // who reaches the page by URL is invited to stay.
  assert.ok(!decideMenu(FREE).menu.includes('faq'));
});

test('a free user’s menu is Settings and the report button, and nothing else', () => {
  // Stated as the whole list rather than three absences, so an item ADDED later is
  // caught too. COUNTER-EXAMPLE: adding a new paid entry to the markup and to
  // decideMenu's unconditional list — the three tests above would still pass.
  //
  // `feedback` joined this list on 2026-09-19 and is UNGATED on purpose: a free
  // account hitting a bug is exactly the report worth having. It is the one entry a
  // non-paying user may press that is not their own account.
  assert.deepEqual(decideMenu(FREE).menu, ['feedback', 'settings']);
});

test('a free user’s Settings offers only password change and sign out', () => {
  // COUNTER-EXAMPLE: leaving billing or research-consent controls visible to an
  // account that has never paid and never consented — a settings screen that
  // implies state the account does not have.
  assert.deepEqual(decideMenu(FREE).settings, ['password', 'signout']);
});

// ── The paying account, so the fix cannot pass by hiding everything ──────────

test('a paying user gets the full menu', () => {
  // The negative case. COUNTER-EXAMPLE: a fix that gates on the wrong side of the
  // boolean hides the product from the people who paid for it — silent, and the
  // most expensive direction to get wrong.
  const { menu } = decideMenu(PAID);
  for (const item of PAID_ONLY) {
    assert.ok(menu.includes(item), `paying user is missing "${item}"`);
  }
  assert.ok(menu.includes('faq'));
  assert.ok(menu.includes('settings'));
});

test('a paying user’s Settings keeps password and sign out as well as the paid controls', () => {
  const { settings } = decideMenu(PAID);
  assert.ok(settings.includes('password'));
  assert.ok(settings.includes('signout'));
  assert.ok(settings.includes('billing'), 'a paying account needs to reach its own billing');
});

// ── Boundary and first-use ───────────────────────────────────────────────────

test('an unknown or absent account state is treated as FREE, not as paid', () => {
  // Fail-closed. A profile read that failed, or a caller written before this
  // parameter existed, must not hand out the paid menu. COUNTER-EXAMPLE: defaulting
  // isPaying to true, which reads as "be generous" and is a revenue leak that
  // nothing would report.
  assert.deepEqual(decideMenu().menu, ['feedback', 'settings']);
  assert.deepEqual(decideMenu({}).menu, ['feedback', 'settings']);
  assert.deepEqual(decideMenu({ isPaying: undefined }).menu, ['feedback', 'settings']);
});

test('a truthy-but-not-true isPaying does not unlock the menu', () => {
  // The value arrives from a DB column and a JSON body. COUNTER-EXAMPLE: a loose
  // check means the string 'false' — which is truthy — unlocks the paid menu.
  assert.deepEqual(decideMenu({ isPaying: 'false' }).menu, ['feedback', 'settings']);
  assert.deepEqual(decideMenu({ isPaying: 0 }).menu, ['feedback', 'settings']);
});

test('an instructor is not silently granted the paid learner menu', () => {
  // is_instructor is NAVIGATIONAL ONLY (lib/landing.js AUDIT) — it decides which
  // home page you see, never what you may use. COUNTER-EXAMPLE: folding the role
  // into the entitlement check turns a free settings toggle into a paywall bypass.
  assert.deepEqual(decideMenu({ isPaying: false, isInstructor: true }).menu, ['feedback', 'settings']);
});

// ── The wiring — every page that has a menu must actually gate it ────────────
//
// Added 2026-09-19. The first version of this fix wired ONE of the three pages that
// carry the menu, and the decision tests above all passed anyway: they assert what
// decideMenu returns, and a page that ignores it entirely is invisible to them.
// This is the structural half — cheap, and it catches exactly the regression that
// already happened once.
//
// HONEST FLOOR: this proves the page LOADS the gate and TAGS its entries. It does not
// prove the entries actually disappear on screen — that needs a browser spec. It is a
// wiring check, not a rendering check.

const fs = require('node:fs');
const path = require('node:path');

const PUBLIC = path.join(__dirname, '..', '..', 'public');

// Every page carrying the account dropdown. A new page with a menu belongs here.
const PAGES_WITH_MENU = [
  'onboarding/dashboard.html',
  'faq.html',
  'professor.html',
];

for (const page of PAGES_WITH_MENU) {
  test(`${page} loads the menu gate`, () => {
    const html = fs.readFileSync(path.join(PUBLIC, page), 'utf8');
    assert.ok(html.includes('/account-menu.js'),
      `${page} renders a menu but never loads account-menu.js, so every account sees every entry`);
    assert.ok(/gateAccountMenu\s*\(/.test(html),
      `${page} loads the gate but never calls it`);
  });

  test(`${page} tags every paid entry in its menu`, () => {
    const html = fs.readFileSync(path.join(PUBLIC, page), 'utf8');
    // The gate only touches elements carrying data-menu-id. An untagged paid link is
    // therefore shown to everyone — silently, which is the failure mode here.
    const dropdown = /<div class="menu-dropdown[^>]*>([\s\S]*?)<\/div>/.exec(html);
    assert.ok(dropdown, `${page}: could not find the menu dropdown to check`);
    for (const href of ['/fluency.html', '/faq.html']) {
      if (!dropdown[1].includes(`href="${href}"`)) continue;   // page does not offer it
      const link = new RegExp(`<a[^>]*href="${href}"[^>]*>`).exec(dropdown[1]);
      assert.ok(link && link[0].includes('data-menu-id='),
        `${page}: the ${href} entry has no data-menu-id, so the gate cannot hide it`);
    }
  });
}

test('the gate never hides an entry it was not told to gate', () => {
  // Courses is the instructor's core surface and carries no data-menu-id, so the
  // gate cannot touch it. COUNTER-EXAMPLE: switching account-menu.js from an
  // allow-list of gated ids to "hide anything not returned" would black out the
  // professor's own navigation for any account the endpoint reports as free.
  const script = fs.readFileSync(path.join(PUBLIC, 'account-menu.js'), 'utf8');
  assert.ok(/GATED\s*=\s*\[/.test(script),
    'account-menu.js must gate from an explicit allow-list, not by omission');
  assert.ok(script.includes("GATED.indexOf(id) === -1"),
    'an untagged or ungated entry must be left alone');
});
