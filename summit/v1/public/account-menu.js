// ── Account menu gating (2026-09-19) ─────────────────────────────────────────
//
// THE BUG: the hamburger menu was static markup copied into each page, so a free,
// non-paying account was shown Fluency mode, My projects and the FAQ. Clicking any
// of them got a 402 from the server. Nothing leaked — the entitlement gates at each
// handler head held — but the menu offered what the product would then refuse.
//
// HOW THIS WORKS, and why it HIDES rather than re-renders: each menu entry keeps its
// existing markup and its existing click handler (`nav-projects` is a button with
// page-local JS behind it, not a link). This script only adds `hidden` to the
// entries GET /api/me/menu did not return. Re-rendering the dropdown would have
// silently detached those handlers, which is the kind of breakage that shows up as
// "the menu item does nothing" rather than as an error.
//
// AUDIT: NOT a security boundary. Every page is reachable by URL and always was.
// The real gates are server-side and stay there. This only makes the offer match the
// refusal, so never delete an entitlement check because an item is hidden here.
//
// FAIL-CLOSED: any failure — no token, network error, a non-OK response — leaves the
// paid entries HIDDEN. The failure that matters is showing a free account a menu it
// cannot use; a paying account briefly missing an entry is recoverable with a reload.

// Style note: a top-level function plus the guarded dual-export below, matching
// public/session-resume.js. The browser picks the function up as a global from the
// <script> tag; Node can require it. Deliberately NOT `window.x = ...`, which the
// repo's eslint config (node globals only for `public/*.js`) rejects.

// Entries that require a paying account. Anything not listed here is always shown,
// so adding an ordinary link to a page's markup needs no change in this file.
var GATED = ['projects', 'fluency', 'faq'];

function itemsIn(root) {
  return Array.prototype.slice.call(root.querySelectorAll('[data-menu-id]'));
}

function apply(root, allowedIds) {
  itemsIn(root).forEach(function (el) {
    var id = el.getAttribute('data-menu-id');
    if (GATED.indexOf(id) === -1) return;         // ungated — always visible
    var allowed = allowedIds.indexOf(id) !== -1;
    el.classList.toggle('hidden', !allowed);
    // Belt and braces: a page whose CSS lacks a `.hidden` rule for this element
    // would otherwise keep showing it.
    el.style.display = allowed ? '' : 'none';
  });
}

/**
 * @param {Element} root      the dropdown (or any container holding the entries)
 * @param {Function} getToken async () => access token or null
 */
async function gateAccountMenu(root, getToken) {
  if (!root) return;
  // Hide first, reveal on a positive answer. The opposite order flashes the paid
  // menu at every free user for the length of the request.
  apply(root, []);
  try {
    var token = await getToken();
    if (!token) return;
    var res = await fetch('/api/me/menu', { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) return;
    var body = await res.json();
    var ids = (body && Array.isArray(body.menu) ? body.menu : []).map(function (m) { return m.id; });
    apply(root, ids);
  } catch (err) {
    // Stay closed. Nothing to tell the user — the menu is simply shorter.
    console.warn('[account-menu] gating failed, showing free menu:', err && err.message);
  }
}

// Dual-export — browser gets the global, Node gets module.exports.
if (typeof module !== 'undefined' && module.exports) {
module.exports = { gateAccountMenu };
}
