// =====================================================================
// Door flags — the two entry points that are NOT ready for the fall pilot.
// =====================================================================
// IN ONE LINE: `doorFlags()` answers "may the professor see the Pre-Test door?"
// and "may he see the deep-concept door?", both OFF unless an env var says
// otherwise, through the one reader in feature-flags.js.
//
// WHY THIS EXISTS (Taylor 2026-09-17). Both doors were suppressed by COMMENTING
// THE CODE OUT — professor.html's `<option value="pretest">` on 2026-08-17, and
// probe-design.html's `dress rehearsal` / `deep read` rows in DOORS on 2026-09-15.
// Commenting works, and it was the right call three days before a pilot. It is the
// wrong RESTING state: turning a door back on needs an edit and a deploy, the dead
// text drifts from the live path with nothing compiling it, and a reviewer cannot
// tell a deliberate suppression from an abandoned idea. A flag is the same OFF with
// an on switch.
//
// ==== WHICH DOOR IS WHICH, because the names do not line up ====
//
// PRE_TEST_DOOR_ENABLED covers BOTH surfaces of the same mode:
//   - professor.html   the "Full practice test" probe mode option
//   - probe-design.html the "A dress rehearsal" door (Scott's Intake wording for it)
// They are one product decision and must not be flippable apart, or a professor
// gets offered a dress rehearsal in the design chat for a mode he cannot create.
//
// DEEP_CONCEPT_DOOR_ENABLED covers one surface:
//   - probe-design.html the "A deep read on one thing" door
//
// ==== THE LEARNER SURFACE, NOW COVERED (Taylor 2026-09-18) ====
//
// public/onboarding/dashboard.html has its own `value="pretest"` radio ("Full practice
// test") on the LEARNER project-creation path. Until 2026-09-18 nothing gated it — the
// 2026-08-17 suppression only ever covered the PROFESSOR path, so a student could choose
// Pre-Test with PRE_TEST_DOOR_ENABLED off. Taylor closed that on 2026-09-18, the day the
// pilot froze: an unready mode should not be reachable by a student either.
//
// So PRE_TEST_DOOR_ENABLED now covers THREE surfaces, not two:
//   - professor.html        the "Full practice test" probe mode option
//   - probe-design.html     the "A dress rehearsal" door
//   - onboarding/dashboard.html  the learner's "Full practice test" radio
// All three are one product decision and must not be flippable apart.
//
// The learner page has no payload response to ride, so it reads the flags from a
// dedicated additive `GET /api/door-flags` (server.js, beside /api/health), which returns
// exactly the doorFlags() shape below. Its radio ships `hidden` in the markup and is
// revealed only on preTest === true.
//
// ==== WHAT OFF DELIBERATELY DOES NOT TOUCH ====
//
// Already-published Pre-Test material. The server's mode validation accepts
// 'pretest' unconditionally (server.js, the project and configure branches) and
// these flags do NOT narrow it. That is the 2026-08-17 ruling standing: nothing NEW
// can be created in that mode, but agent_pretest.md, the server branch and the one
// published material all keep running. Gating creation is a UI question; gating the
// runtime would break shipped material, which is the opposite of what was asked.
//
// ==== THE CLIENT SIDE OF OFF ====
//
// These pages are static HTML, so the flag reaches them as DATA in a server
// response. All three pages treat a MISSING answer as off — an old cached page, a
// failed fetch, or a server that has never heard of these flags all render exactly
// the doors that ship today. Off is the default AND the fallback, so the flag can only
// ever add a door, never silently remove the one real one.
// =====================================================================
'use strict';

const { isFlagOn } = require('./feature-flags');

const PRE_TEST_DOOR_FLAG = 'PRE_TEST_DOOR_ENABLED';
const DEEP_CONCEPT_DOOR_FLAG = 'DEEP_CONCEPT_DOOR_ENABLED';

// The shape sent to the client. Booleans only, never the raw env string — the
// client must not be re-parsing "yes" / "on" with a second set of rules.
function doorFlags(env = process.env) {
  return {
    preTest: isFlagOn(PRE_TEST_DOOR_FLAG, env),
    deepConcept: isFlagOn(DEEP_CONCEPT_DOOR_FLAG, env),
  };
}

// The probe modes these flags ADD to what a professor may create. Never includes
// 'gapfinder' or 'lecture' — server.js owns that list and this only extends it, so
// a mistake here cannot take the one real mode away.
//
// AUDIT: returns [] when the flag is off. A caller that spreads this into
// availableModes is a no-op with the flag off, which is the whole point.
function extraProbeModes(env = process.env) {
  return doorFlags(env).preTest ? ['pretest'] : [];
}

module.exports = {
  doorFlags,
  extraProbeModes,
  PRE_TEST_DOOR_FLAG,
  DEEP_CONCEPT_DOOR_FLAG,
};
