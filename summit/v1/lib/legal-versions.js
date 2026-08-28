'use strict';

// The single source of truth for WHICH version of the legal documents is current,
// and which version a user must have accepted to keep using Summit. Pure and
// dependency-free so the gate unit-tests without a server or a DB.
//
// TWO VERSIONS PER DOCUMENT, and the difference is the whole design (Taylor ruled
// 2026-08-28: only changes he marks MATERIAL force existing users to agree again).
//
//   CURRENT — what a NEW signup records. Bump on ANY edit to the document,
//             including a typo or a broken link. It must always equal the
//             `Effective:` date printed on the page (a test pins this).
//
//   MINIMUM — what an EXISTING user must already have accepted to pass the gate.
//             Bump ONLY when the change alters what people are actually agreeing
//             to. Everyone who accepted an older version is then walled at their
//             next login until they accept again.
//
// So: fixing a typo moves CURRENT alone and interrupts nobody. Rewriting the data
// clause moves both, and every returning user re-accepts once.
//
// ⚠ MINIMUM IS null TODAY, WHICH MAKES THE GATE INERT. That is deliberate, not an
// oversight. `terms_acceptances` was created 2026-08-28, so NOBODY has a row yet —
// setting MINIMUM to '2026-08-28' right now would wall every existing pilot user
// on their next login. That is arguably the correct thing to do (they agreed to
// "beta terms" on intro.html, never to these documents), but it is a mass
// re-consent event and Taylor's call to trigger, not a side effect of shipping the
// gate. Flip it when he says so.
//
// VERSION STRINGS ARE ISO DATES, compared as strings. That only works because
// 'YYYY-MM-DD' sorts lexicographically the same way it sorts chronologically.
// AUDIT: do NOT switch to a 'v2' / '1.3' scheme without replacing the comparison —
// 'v10' < 'v9' as a string, and the gate would silently stop firing.

const CURRENT = {
  terms: '2026-08-28',
  privacy: '2026-08-28',
};

// null = no floor, gate inert for that document. See the warning above.
const MINIMUM = {
  terms: null,
  privacy: null,
};

// Which documents this user is behind on, given the newest version of each they
// have ever accepted. Returns [] when they are current (or when the gate is inert).
//
// A MISSING acceptance (null/undefined) counts as behind whenever a floor is set —
// that is the every-user-predating-the-table case, and treating "no record" as
// "fine" would make the gate unable to catch the one population it exists for.
function documentsNeedingAcceptance(latest, minimum = MINIMUM) {
  const accepted = latest || {};
  const behind = [];
  for (const doc of ['terms', 'privacy']) {
    const floor = minimum ? minimum[doc] : null;
    if (!floor) continue;                     // no floor set → this document never gates
    const have = accepted[doc];
    if (!have || String(have) < String(floor)) behind.push(doc);
  }
  return behind;
}

function needsAcceptance(latest, minimum = MINIMUM) {
  return documentsNeedingAcceptance(latest, minimum).length > 0;
}

module.exports = { CURRENT, MINIMUM, documentsNeedingAcceptance, needsAcceptance };
