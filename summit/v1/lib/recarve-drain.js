// =====================================================================
// Re-carve drain — emptying the parking lot (#276 item 6, the consuming half).
// =====================================================================
// IN ONE LINE: take the element-defect re-carve requests parked on a project, ask
// the Decomposer to re-cut those element sets from the source, and clear each
// request once it is answered — one way or the other.
//
// WHY IT EXISTS SEPARATELY. Migration 085 parks a request when Agent 3 reports a
// defect at close. Until something drains it, that is a parking lot with no exit:
// the session correctly refused to repair the set in place, on the promise that
// something upstream would, and then nothing did. A parked request nobody consumes
// is the same failure as no request at all, with extra bookkeeping.
//
// ==== EVERY REQUEST LEAVES, ONE WAY OR ANOTHER ====
// A request is removed when it is met (grafted), when the source turns out not to
// teach it (out_of_scope — terminal, see lib/scoped-recarve.js), or when it has
// used up its attempts. It is never left pending indefinitely: an entry that can
// never be satisfied would be retried on every drain forever, spending real model
// calls to reach the same answer.
//
// ==== IT NEVER MAKES THE CARVE WORSE ====
// The decomposition is only written when at least one graft SUCCEEDED, and
// lib/scoped-recarve.js validates every graft before returning it (key collisions,
// dangling dependencies, bad link endpoints) and returns the ORIGINAL untouched on
// any failure. So the worst case here is that nothing changes and the attempt
// counters move.
// =====================================================================
'use strict';

// "Is the school-AI switch on?" (ruling #122) — decides whether to look up the owner.
const schoolAi = require('./school-ai.js');
const {
  requestScopedRecarve, MAX_ATTEMPTS, isEnabled: isScopedRecarveEnabled,
} = require('./scoped-recarve.js');

// How many parked requests one drain will work through. The cap is per-drain, not
// per-project: a project with five pending defects gets through them over
// successive drains rather than spending five scoped-recall calls in one go, on a
// path the learner may be waiting behind. [SCOTT-tunable]
const MAX_PER_DRAIN = 2;

// -----------------------------------------------------------------------------
// drainPendingRecarves — work the parked requests for one project.
//
// deps: { db, callModelWithTool }.
// Returns { ran, met, unmet, outOfScope, remaining, reason }.
//
// FAIL-SOFT by contract: it logs and returns rather than throwing. Callers run it
// opportunistically (at project-session start), and a re-carve that cannot happen
// must never be the reason a learner cannot start.
// -----------------------------------------------------------------------------
async function drainPendingRecarves(deps, { projectId, logger = console } = {}) {
  const idle = {
    ran: false, met: 0, unmet: 0, outOfScope: 0, remaining: 0, reason: null,
  };
  try {
    const db = deps && deps.db;
    if (!db || typeof db.getPendingRecarveRequests !== 'function') {
      return { ...idle, reason: 'no_db' };
    }
    if (!projectId) return { ...idle, reason: 'no_project' };
    // Flag FIRST, before any read. requestScopedRecarve checks it too, but only
    // after this function has already spent a query finding out there was work —
    // and this runs on every close that reported a defect, so an off feature must
    // cost nothing rather than almost nothing.
    if (!isScopedRecarveEnabled()) return { ...idle, reason: 'disabled' };

    const pending = await db.getPendingRecarveRequests(projectId);
    if (!Array.isArray(pending) || !pending.length) return { ...idle, reason: 'nothing_pending' };

    // Ruling #122: the re-carve runs on the project owner's school's AI. Looked up only
    // while the school switch is on (off = no lookup, production unchanged). A FAILED
    // lookup fails closed: nothing runs and the requests stay parked with no attempt
    // spent — guessing Summit's AI would send a school learner's material to Summit's
    // vendor.
    let ownerId = null;
    if (schoolAi.settingsEnabled() && typeof db.getProjectOwnerStrict === 'function') {
      try {
        ownerId = await db.getProjectOwnerStrict(projectId);
      } catch (_) {
        logger.error(`[recarve-drain] project=${projectId} owner lookup failed — not run (fails closed)`);
        return { ...idle, reason: 'owner_lookup_failed', remaining: pending.length };
      }
    }

    // The carve being repaired. Read ONCE and threaded through the loop, so two
    // grafts in the same drain build on each other rather than racing — the second
    // must see the first's new unit or it could mint a colliding key.
    let decomposition = await db.getProjectDecomposition(projectId);
    if (!Array.isArray(decomposition) || !decomposition.length) {
      // Nothing to graft INTO. Leave the requests parked: the carve may simply not
      // have finished yet, and discarding them here would lose a real defect report.
      return { ...idle, reason: 'no_decomposition', remaining: pending.length };
    }
    let links = await db.getProjectDecompositionLinks(projectId);
    if (!Array.isArray(links)) links = [];

    const kept = [];
    let met = 0;
    let unmet = 0;
    let outOfScope = 0;
    let worked = 0;
    let graftedAny = false;

    for (const req of pending) {
      if (!req || typeof req.unitId !== 'string') continue;   // malformed → dropped
      if (worked >= MAX_PER_DRAIN) { kept.push(req); continue; }
      worked += 1;

      const attempts = Number.isInteger(req.attempts) ? req.attempts : 0;
      // eslint-disable-next-line no-await-in-loop
      const result = await requestScopedRecarve(deps, {
        projectId,
        userId: ownerId,
        flag: { missing: req.missing, why: req.why },
        decomposition,
        links,
        attempts,
        logger,
      });

      if (result.met) {
        // Thread the grown carve into the next iteration (see the read-once note).
        decomposition = result.decomposition;
        links = result.links;
        graftedAny = true;
        met += 1;
        continue;                                   // request satisfied → not kept
      }

      if (result.status === 'out_of_scope') {
        // TERMINAL. The source does not teach it, and asking again cannot change
        // that. Dropping the request is the honest outcome; the note is logged so a
        // human can see WHY rather than watching a defect quietly disappear.
        outOfScope += 1;
        logger.warn(
          `[recarve-drain] project=${projectId} unit=${req.unitId} OUT OF SCOPE`
          + (result.note ? `: ${result.note}` : ''),
        );
        continue;
      }

      // Unmet. Carry the spent attempts forward — the cap only means anything if it
      // survives the drain that spent them.
      unmet += 1;
      const spent = Number.isInteger(result.attempts) ? result.attempts : attempts + 1;
      if (spent >= MAX_ATTEMPTS) {
        logger.error(
          `[recarve-drain] project=${projectId} unit=${req.unitId} GIVING UP after ${spent} attempts`,
        );
        continue;                                   // exhausted → stops being retried
      }
      kept.push({ ...req, attempts: spent });
    }

    // Write the carve ONLY if something actually grafted. Rewriting an unchanged
    // decomposition would churn the row and, worse, could clobber a concurrent
    // write with a copy read before it.
    if (graftedAny) {
      try {
        // NOT setProjectDecomposeOutput — that requires non-empty prose (it exists
        // for a fresh carve, where prose and decomposition land together or not at
        // all). A re-carve grafts into an existing carve and never touches the prose.
        await db.updateProjectDecomposition(projectId, { decomposition, links });
      } catch (e) {
        // The graft did not persist, so the requests must NOT be treated as met —
        // keep every one of them parked and let the next drain try again.
        logger.error(`[recarve-drain] project=${projectId} store failed: ${e.message}`);
        return {
          ran: true, met: 0, unmet, outOfScope, remaining: pending.length, reason: 'store_failed',
        };
      }
    }

    // REPLACE, not append. The drain is authoritative about what is still pending —
    // it has just decided, per request, whether that entry survives. appending here
    // would resurrect every request it deliberately dropped.
    await db.setPendingRecarveRequests(projectId, kept);

    logger.log(
      `[recarve-drain] project=${projectId} met=${met} outOfScope=${outOfScope} `
      + `unmet=${unmet} remaining=${kept.length}`,
    );
    return { ran: true, met, unmet, outOfScope, remaining: kept.length, reason: null };
  } catch (err) {
    (logger || console).error(`[recarve-drain] threw project=${projectId}: ${err && err.message}`);
    return { ...idle, reason: 'threw' };
  }
}

module.exports = { drainPendingRecarves, MAX_PER_DRAIN };
