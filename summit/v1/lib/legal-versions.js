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
// ⚠ THE GATE IS ON. Taylor turned it on 2026-08-28, hours after the mechanism
// shipped inert, having been shown the real blast radius first: 46 accounts, 20
// signed in within 30 days, 21 on paywall bypass, and ZERO acceptance rows —
// because `terms_acceptances` was created that same day. So every existing user
// hits the re-accept screen once at their next login.
//
// He ruled that way because none of those 46 ever agreed to THESE documents. They
// ticked "beta terms" on intro.html before the Terms of Service and Privacy Policy
// existed (2026-08-27). One checkbox converts the whole user base from a vague
// agreement to an actual record, which is the entire point of the table.
//
// TO UNDO WITHOUT A DEPLOY: set LEGAL_REACCEPT_DISABLED=1 in Render and restart.
//
// VERSION STRINGS ARE ISO DATES, compared as strings. That only works because
// 'YYYY-MM-DD' sorts lexicographically the same way it sorts chronologically.
// AUDIT: do NOT switch to a 'v2' / '1.3' scheme without replacing the comparison —
// 'v10' < 'v9' as a string, and the gate would silently stop firing.

const CURRENT = {
  terms: '2026-09-18',
  privacy: '2026-08-28',
};

// null = no floor, gate inert for that document. See the note above for why these
// are set rather than null, and what raising them costs.
//
// ⚠ DO NOT SET THESE TO null WITHOUT ALSO CHANGING THE PROBE GATE. Since
// 2026-10-05 POST /api/probe/v2/start refuses a fresh probe for any account with NO
// terms_acceptances row (db.getProbeStartAgreements, ruling #94) and sends the
// student to /legal/accept.html. accept.html decides what to show from
// documentsNeedingAcceptance() below — with a null floor that returns [] and the
// page says "You are all set" WITHOUT recording anything, so the student goes back
// to the probe, is refused again, and loops. (Same loop if LEGAL_REACCEPT_DISABLED
// is ever wired into /api/me/legal-status.)
const MINIMUM = {
  terms: '2026-09-18',
  privacy: '2026-08-28',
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
