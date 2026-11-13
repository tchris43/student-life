// ==== Session Review — run one and store it (item 7, S4/S8) ====
// PUBLIC API
//   reviewAndStore({ input, sessionId }, deps?) -> review | null      NEVER throws
//     input: a reviewSession input (from probeReviewInput / projectReviewInput), or null to skip.
//     deps (tests + the operator tool only): { callModelWithTool, jevAsk, save, onDemand }
// USED BY: lib/probe/wiring.js (probe, after the reports are saved), server.js (project, after createScore),
//   tools/review-session.js (one chosen session, on demand).
// The review is an extra beside a report the learner already has, so EVERY failure here (setting off, no
// input, model or Jev error, missing column) ends in a log line and null — never in a failed session.
// Off (SESSION_REVIEW unset) → reviewSession returns null before any call, so nothing is paid or stored.
'use strict';

const { reviewSession } = require('./session-review.js');

async function reviewAndStore({ input, sessionId }, deps = {}) {
  try {
    if (!input) return null;
    const review = await reviewSession(input, deps);
    if (!review) return null;
    const save = deps.save || require('../../db.js').saveSessionReview;
    await save(sessionId, { ...review, reviewedAt: new Date().toISOString(), onDemand: !!deps.onDemand });
    return review;
  } catch (err) {
    console.error(`[session-review] failed session=${sessionId}:`, err && err.message);
    return null;
  }
}

// The project path (S8). Called by server.js scoreSession after createScore, not awaited.
// meta: the session's meta ({ projectId, phase }); transcript: the messages A4 scored (Indictment Close dropped).
// Off → returns before any read. The session's place in the plan = closed sessions created before it + 1,
// which is what the tutor used while it ran (server.js buildProjectA3Context: closedCount + 1). [ASSUMED]
// AUDIT: if meta.createdAt is missing, every closed session counts and the index runs high.
async function reviewProjectSession({ sessionId, meta, transcript }, deps = {}) {
  try {
    if (require('./session-review.js').reviewSetting() === 'off' && !deps.onDemand) return null;
    const projectId = meta && meta.projectId;
    if (!projectId) return null;
    const db = require('../../db.js');
    const getMaster = deps.getProjectMasterGameplan || db.getProjectMasterGameplan;
    const countClosed = deps.countClosedSessions || db.countClosedSessions;
    // Closed sessions created BEFORE this one → right at scoring time and on a later on-demand re-run alike.
    const [master, closedBefore] = await Promise.all([getMaster(projectId), countClosed({ projectId, before: meta.createdAt })]);
    const sessionIndex = (closedBefore || 0) + 1;
    const input = require('./session-review-project.js').projectReviewInput({ sessionId, transcript, master, sessionIndex });
    return await reviewAndStore({ input, sessionId }, deps);
  } catch (err) {
    console.error(`[session-review] project review failed session=${sessionId}:`, err && err.message);
    return null;
  }
}

module.exports = { reviewAndStore, reviewProjectSession };
