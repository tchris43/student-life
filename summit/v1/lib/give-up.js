// ==== give-up — what a student is told when a model call has stopped being retried ====
// PUBLIC API
//   studentNotice(kind) → { status, message, actions }
//     kind 'scoring_failed' — scoring AND its recovery budget are spent (ruling #176).
// USED BY: lib/probe/engine.js (readResult). The page renders `message` and one button
//   per entry in `actions`; it never writes its own give-up wording.
// TO CHANGE: a new call that must give up (project generation, the prober turn) adds a
//   kind here when its own trusted test needs it — not before.
// =====================================================================
//
// IN ONE LINE: the one place that owns the words a student sees when Summit stops
// trying, so every call gives up in the same voice and no caller improvises it.
//
// WHAT IT DOES NOT OWN: deciding WHEN to give up. That stays with each call's own
// retry bookkeeping (for scoring: engine.js MAX_RECOVERY_ATTEMPTS), because only the
// caller knows what it has already tried.
'use strict';

const NOTICES = {
  // Ruling #175: shown only once recovery has really run out, never as a timer.
  scoring_failed: { message: "We couldn't finish scoring. Try again.", actions: ['rescore'] },
};

function studentNotice(kind) {
  const notice = NOTICES[kind];
  // Loud: an unknown kind would otherwise reach the page as a blank message.
  if (!notice) throw new Error(`give-up: no student notice for "${kind}"`);
  return { status: kind, message: notice.message, actions: [...notice.actions] };
}

module.exports = { studentNotice };
