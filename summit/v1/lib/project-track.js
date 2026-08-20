'use strict';

// =====================================================================
// project-track.js — the ONE answer to "is this a project session?"
// =====================================================================
// WHY THIS MODULE EXISTS (#305, spec at notes/specs/project_mode_a1a2_cut_spec.md).
// Scott's project-mode cut makes one question load-bearing in four new places:
//
//   1. session start   — skip Agent 1 and Agent 2 entirely?
//   2. A4 scoring      — emit judgment only, or also the memory fields?
//   3. A5 writing      — write memory + world_state, or just the encoding record?
//   4. after the close — fire the Architect's Mode 2 episode authoring?
//
// Those four MUST agree. The failure mode if they don't is silent and expensive:
// a session where Agent 1 was skipped but A4 still wrote memory, so A5 never
// wrote it either and the learner's continuity memory is simply missing, with no
// error anywhere. So the test lives in exactly one function.
//
// THE TEST ITSELF IS NOT NEW. server.js has decided "project or not" this way
// since 2026-05-27, to choose agent1 vs agent1_returning — the master gameplan's
// existence, not a closed-session count. Scott's #305 names the same test
// ("master gameplan present -> project track"). This module extracts it so the
// four new call sites reuse the decision rather than each re-deriving it.
//
// AUDIT: every non-project answer here is also the SAFE answer — false routes to
// the untouched standalone path (A1 -> A2 -> A3, A4 writes memory). So a DB
// error, a missing session, or an unexpected shape degrades into today's working
// behavior rather than into a half-cut session.

// ---------------------------------------------------------------------
// isProjectTrackSession(sessionMeta, deps) -> Promise<boolean>
// ---------------------------------------------------------------------
// true  = project track: solo Agent 3 reading the gameplan, A4 judges only,
//         A5 writes everything, Architect Mode 2 runs after the close.
// false = standalone track: entirely unchanged from today.
//
// deps: { db } — injected so this unit-tests without a database.
async function isProjectTrackSession(sessionMeta, deps = {}) {
  const db = deps.db;

  // --- the four ways a session is standalone before we ever look at a project ---

  // A free-taste or public-demo session has no project by construction. Checked
  // FIRST, mirroring selectAgent1Prompt: these variants must never be read as
  // project sessions even if a projectId were somehow attached.
  if (sessionMeta?.tasteVariant === 'demo') return false;
  if (sessionMeta?.tasteVariant === 'why_summit') return false;

  // No session, or no project: standalone.
  if (!sessionMeta || !sessionMeta.projectId) return false;

  // No database: we cannot know whether a master gameplan exists, and guessing
  // "project" would cut Agent 1 out of a session we cannot assemble a gameplan
  // for. Guess standalone.
  if (!db || !db.isEnabled || !db.isEnabled()) return false;

  // STANDALONE-IN-PROJECT — the subtle one, and the reason this is not a
  // one-line `!!master` check. A learner inside a project can declare a topic
  // OUTSIDE that project's curriculum; server.js flags it bypassProjectCurriculum
  // and deliberately runs the FULL standalone intake, because today's topic is not
  // the project's topic. Such a session has a master gameplan and must still NOT
  // take the project track: its curriculum[session_index] and its authored episode
  // are about material the learner explicitly stepped away from. Routing it to
  // solo Agent 3 would open an authored world for the wrong subject.
  if (sessionMeta.bypassProjectCurriculum) return false;

  // --- the actual discriminator ---
  try {
    const master = await db.getProjectMasterGameplan(sessionMeta.projectId);
    return !!master;
  } catch (err) {
    // AUDIT: degrade to standalone, never to project. See the header note.
    console.error(
      `[isProjectTrackSession] failed project=${sessionMeta.projectId}:`,
      err.message,
    );
    return false;
  }
}

module.exports = { isProjectTrackSession };
