'use strict';

// =====================================================================
// episode-gate.js — a project session does not open without its world script
// =====================================================================
// IN ONE LINE: before a project-track session opens, check that THIS session's
// world script (projects.next_episode, written by the Architect's Mode 2) is there.
// If it is missing or left over from an earlier session, start writing it and tell
// the caller to wait.
//
// THE RULING (Scott, #308 q1, 2026-08-24): "MISSING EPISODE -> BLOCK & RETRY:
// re-invoke Mode 2 to author the missing episode; do not open Agent 3 episode-less."
// Taylor chose to build it live on 2026-12-04, knowing that until Scott publishes
// prompts/agent_master_architect_mode2.md every project session answers
// "could not prepare" (no live project had ever had a script on that date).
//
// WHAT IT HIDES from server.js: how "this session's script" is worked out (closed
// sessions + 1, the same derivation Mode 2 and buildProjectA3Context use), that only
// one write runs per project at a time, and when to stop retrying.
//
// THREE ANSWERS:
//   ready       — the script for this session is stored; open the session.
//   preparing   — a write is running (or was just started); ask again shortly.
//   unavailable — the writer cannot run (prompt not published, no master plan) or
//                 has failed MAX_RUNS times in the last FAILURE_WINDOW_MS. Saying so
//                 beats a spinner that never ends.
//
// MEMORY, NOT THE DATABASE (deliberate): the in-flight set and the failure counts
// live in this process. A restart forgets them, which costs at most one more round
// of writes — and a restart is exactly the event that loses a background write, so
// trying again after one is the right behavior, not a leak.
//
// AUDIT: never throws. A read error answers 'preparing' (the page retries) rather
// than opening a session on a guess.

const architectMode2 = require('./architect-mode2.js');

// Authoring RUNS before giving up. Each run is already up to MAX_RETRIES + 1 model
// calls inside runEpisodeAuthoring, so 3 runs is at most 9 calls for one session.
const MAX_RUNS = 3;
// Failures older than this are forgotten, so a fixed prompt (or a model outage that
// ended) gets a fresh set of tries without a restart.
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
// What the page is told to wait before asking again.
const RETRY_AFTER_MS = 6000;

const inFlight = new Map(); // projectId -> Promise
const failures = new Map(); // `${projectId}:${sessionIndex}` -> { count, at, reason }

function scriptIsFor(episode, sessionIndex) {
  return !!episode && typeof episode === 'object' && !Array.isArray(episode)
    && Number(episode.session_index) === sessionIndex;
}

function recentFailure(key, now) {
  const f = failures.get(key);
  if (!f) return null;
  if (now - f.at > FAILURE_WINDOW_MS) { failures.delete(key); return null; }
  return f;
}

// ---------------------------------------------------------------------
// checkEpisodeReady(projectId, { db, callModelWithTool, draftPrompt, now })
//   -> Promise<{ state: 'ready'|'preparing'|'unavailable', sessionIndex, reason?, retryAfterMs? }>
// ---------------------------------------------------------------------
async function checkEpisodeReady(projectId, {
  db, callModelWithTool, draftPrompt = null, now = Date.now(),
} = {}) {
  let sessionIndex = null;
  try {
    const [closedCount, episode] = await Promise.all([
      db.countClosedSessions({ projectId }),
      db.getProjectNextEpisode(projectId),
    ]);
    sessionIndex = (closedCount || 0) + 1;
    const key = `${projectId}:${sessionIndex}`;

    if (scriptIsFor(episode, sessionIndex)) {
      failures.delete(key);
      return { state: 'ready', sessionIndex };
    }

    // A write already running for this project: wait for it, never start a second.
    if (inFlight.has(projectId)) {
      return { state: 'preparing', sessionIndex, retryAfterMs: RETRY_AFTER_MS };
    }

    // No prompt, no write. Checked here rather than left to runEpisodeAuthoring so the
    // student hears "could not prepare" on the first try, not after a pointless wait.
    if (!draftPrompt && !architectMode2.loadMode2Prompt()) {
      console.error(`[episode-gate] project=${projectId} session_index=${sessionIndex}: `
        + 'script writer prompt not published — session refused');
      return { state: 'unavailable', sessionIndex, reason: 'prompt_not_published' };
    }

    const failed = recentFailure(key, now);
    if (failed && failed.count >= MAX_RUNS) {
      return { state: 'unavailable', sessionIndex, reason: failed.reason || 'authoring_failed' };
    }

    console.warn(`[episode-gate] project=${projectId} session_index=${sessionIndex}: `
      + `${episode ? `stored script is for session ${episode.session_index}` : 'no script'} — writing it now`);

    const run = Promise.resolve()
      .then(() => architectMode2.runEpisodeAuthoring(projectId, { db, callModelWithTool, draftPrompt }))
      .then(async (result) => {
        // "authored" is not enough: the stored script must be for THIS session, or the
        // next check would start another write for the same gap forever.
        const stored = result && result.authored ? await db.getProjectNextEpisode(projectId) : null;
        if (scriptIsFor(stored, sessionIndex)) {
          failures.delete(key);
          return;
        }
        const prev = recentFailure(key, Date.now());
        const reason = (result && result.reason) || 'wrong_session_index';
        // A writer that cannot run at all will not run on the next try either.
        const fatal = reason === 'prompt_not_published' || reason === 'no_master_gameplan';
        failures.set(key, {
          count: fatal ? MAX_RUNS : ((prev && prev.count) || 0) + 1,
          at: Date.now(),
          reason,
        });
        console.error(`[episode-gate] write failed project=${projectId} session_index=${sessionIndex}: ${reason}`);
      })
      .catch((err) => {
        const prev = recentFailure(key, Date.now());
        failures.set(key, { count: ((prev && prev.count) || 0) + 1, at: Date.now(), reason: 'crashed' });
        console.error(`[episode-gate] write crashed project=${projectId}:`, err && err.message);
      })
      .finally(() => inFlight.delete(projectId));
    inFlight.set(projectId, run);

    return { state: 'preparing', sessionIndex, retryAfterMs: RETRY_AFTER_MS };
  } catch (err) {
    console.error(`[episode-gate] check failed project=${projectId}:`, err && err.message);
    return { state: 'preparing', sessionIndex, retryAfterMs: RETRY_AFTER_MS };
  }
}

// Test seam: forget in-flight writes and failure counts between tests.
function __reset() {
  inFlight.clear();
  failures.clear();
}

module.exports = {
  checkEpisodeReady, scriptIsFor, MAX_RUNS, FAILURE_WINDOW_MS, RETRY_AFTER_MS, __reset,
};
