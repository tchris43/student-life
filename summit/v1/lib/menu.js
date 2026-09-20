'use strict';

// ── What belongs in the account menu, per entitlement ────────────────────────
//
// THE BUG (Taylor, 2026-09-19): a free, non-paying user is shown the whole menu —
// Fluency mode, FAQ, My projects — and Settings offers everything a paying account
// gets. Clicking any paid surface gets them a 402 from the server (the entitlement
// gates in lib/fluency-drill.js:773 and friends hold, so nothing leaks), but the
// learner is handed a menu of things they cannot have and finds out by bouncing off
// a refusal.
//
// THE CAUSE: there was no gating to get wrong. The menu is STATIC MARKUP, copied per
// page — public/onboarding/dashboard.html:483-487 and public/faq.html:121-123 each
// hardcode the same four links with no account state anywhere near them.
//
// AUDIT — THIS IS NOT A SECURITY BOUNDARY. Hiding a link hides nothing: the pages are
// reachable by URL and always were. The real gates are the server-side 402s at each
// handler head, and they must stay there. This decides what a learner is OFFERED, so
// that the offer matches what the server will actually allow. Never delete an
// entitlement check on the strength of an item being absent from this list.

const MENU_ITEMS = {
  projects: { id: 'projects', label: 'My projects', href: '/onboarding/dashboard.html#projects' },
  fluency: { id: 'fluency', label: 'Fluency mode', href: '/fluency.html' },
  faq: { id: 'faq', label: 'FAQ', href: '/faq.html' },
  settings: { id: 'settings', label: 'Settings', href: '/settings.html' },
  // Ungated on purpose (2026-09-19): a free account hitting a bug is exactly the
  // report worth having, and public/account-menu.js only hides ids listed in its
  // GATED array — so this one is always visible. It opens a dialog rather than
  // navigating, which is why it carries no href.
  feedback: { id: 'feedback', label: 'Report a bug or idea' },
};

const SETTINGS_ITEMS = {
  password: { id: 'password', label: 'Change password' },
  signout: { id: 'signout', label: 'Sign out' },
  billing: { id: 'billing', label: 'Billing' },
  consent: { id: 'consent', label: 'Research consent' },
  deleteAccount: { id: 'deleteAccount', label: 'Delete account' },
};

// What a free account gets. Settings, because everybody needs a way back out of
// their own account, and nothing else.
const FREE_MENU = ['feedback', 'settings'];
const FREE_SETTINGS = ['password', 'signout'];

const PAID_MENU = ['projects', 'fluency', 'faq', 'feedback', 'settings'];
const PAID_SETTINGS = ['password', 'signout', 'billing', 'consent', 'deleteAccount'];

/**
 * `access` is the resolved entitlement snapshot: { isPaying, isInstructor }.
 *
 * `isPaying` is the entitled state however it was reached — credits, an active
 * subscription, or a bypass grant. It arrives already resolved rather than being
 * re-derived here, so exactly one place in the codebase decides what paying means.
 *
 * Returns { menu: [id], settings: [id] } — ids only, so no caller can end up
 * depending on label wording.
 *
 * AUDIT: strict `=== true`, and absent reads as FREE. The value arrives from a DB
 * column and from JSON bodies, where the string 'false' is truthy; a loose check
 * would hand the paid menu to every free account and nothing would report it.
 * is_instructor is deliberately NOT consulted — it is navigational only
 * (lib/landing.js), and folding a role into an entitlement check turns a free
 * settings toggle into a paywall bypass.
 */
function decideMenu(access = {}) {
  const isPaying = access && access.isPaying === true;
  return isPaying
    ? { menu: [...PAID_MENU], settings: [...PAID_SETTINGS] }
    : { menu: [...FREE_MENU], settings: [...FREE_SETTINGS] };
}

module.exports = { decideMenu, MENU_ITEMS, SETTINGS_ITEMS };
