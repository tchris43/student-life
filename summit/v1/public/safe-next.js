// ==== safe-next — the ONE ?next= return-path check (rulings #97, #105, #124) ====
// PUBLIC API
//   summitSafeNext(search, origin) → a same-site "path?query#hash", or null
// USED BY: legal/accept.html, onboarding/signin.html, onboarding/signup.html
// TO CHANGE: never loosen it here without a ruling — it is an open-redirect guard.
// ====
//
// WHY ONE COPY. accept.html had this check inline (ruling #97, then #105). Ruling
// #124 sent signed-out probe-takers through sign-in and sign-up with ?next= too; a
// second and third hand-written copy is how the tab-character bypass came back.
//
// THE RULE. Parse ?next= exactly the way the browser will resolve it, against this
// origin, and honour it only if the resulting ORIGIN is ours. A same-origin parse
// can still normalise to a pathname starting "//" ("/.//evil.example") which the
// browser then reads as protocol-relative — refused. What is returned is the parsed
// pathname+search+hash, never the raw string. Anything else → null, and the page's
// normal destination decides.
(function (root) {
  'use strict';
  function summitSafeNext(search, origin) {
    try {
      const n = new URLSearchParams(search || '').get('next');
      if (!n) return null;
      const u = new URL(n, origin);
      if (u.origin !== origin) return null;
      if (u.pathname.startsWith('//')) return null;
      return u.pathname + u.search + u.hash;
    } catch (e) { return null; }
  }
  root.summitSafeNext = summitSafeNext;
  if (typeof module !== 'undefined' && module.exports) module.exports = { summitSafeNext };
})(typeof window !== 'undefined' ? window : globalThis);
