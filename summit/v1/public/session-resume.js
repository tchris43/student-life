// session-resume.js — decide which session (if any) the project page's primary
// button should RESUME. Pure function, no DOM, no fetch — testable in Node.
//
// Loaded via <script src="/session-resume.js"> in onboarding/project.html (global),
// and via require() in node:test. Dual-export pattern at the bottom handles both.
//
// WHY THIS EXISTS (2026-08-03). project.html used to resume the FIRST non-terminal
// session in the created_at-DESC list — i.e. the OLDEST unfinished one. On the
// Interview Prep project that was an abandoned `design_architect` session from
// 2026-07-31 (the runaway-narration dead-stop), so after finishing lesson 1 the
// button labelled "Resume in-progress session" dropped the learner back into master
// intake. Every project carrying a dead design attempt had a permanently wrong
// primary button, and there was no other route to the next lesson.
//
// THE RULE: a learner can only be in the middle of their MOST RECENT session.
// Anything older that never reached a terminal phase was abandoned — by definition,
// because they started something newer. So we look at exactly one session, not the
// first match in a scan.
//
// AUDIT — what narrowing the rule COSTS (corrected 2026-08-03; the first version of
// this comment claimed nothing could be stranded, which is false):
//   - TEACHING sessions are safe. Every one keeps its own row in the session list
//     below the hero, so a passed-over teaching session is still one click away.
//   - SUPERSEDED DESIGN sessions become unreachable. project.html's list filters out
//     every `design*` phase (todo #133, so the first teaching session reads as
//     "Session 1"), and the dashboard's Continue card now shows only the single most
//     recent session. So an abandoned design attempt that is no longer newest has no
//     route back from the UI at all.
// That is the accepted trade (Taylor, 2026-08-03): a design session the learner walked
// away from and then started something newer than is spent scaffolding, and letting it
// capture the primary button is the bug this module exists to fix. If those ever need
// to be reachable again, give them rows in the list — do NOT widen this rule.

// Phases a session can END in and never be resumed from.
//   closed        — a finished teaching session.
//   design_closed — the curriculum-design ("master intake") step after it builds the
//                   gameplan. NOT a teaching lesson; must not be re-entered (#133).
//   probe_v2_report — a finished diagnostic. Its report is still viewable from the
//                   session row (loadSession redirects to probe.html), but a project
//                   whose newest session is a delivered report has nothing in flight,
//                   so the button must read "start", not "resume".
// A session mid-design ('design' / 'design_architect') or mid-probe is genuinely
// resumable, so only the finished phases are listed here.
var RESUME_TERMINAL_PHASES = ['closed', 'design_closed', 'probe_v2_report'];

// sessions: the array from GET /api/projects/:id → project.sessions. Each entry is
// { sessionId, createdAt, phase, bypassProjectCurriculum, ... }.
// Returns the session to resume, or null when the project has nothing in flight.
function pickResumeTarget(sessions) {
  var list = Array.isArray(sessions) ? sessions : [];

  // Off-curriculum "additional" sessions are deliberately OUT of the primary
  // button's reach: an abandoned one-off question must not block the next lesson.
  // They keep their own column + rows on the page.
  var curriculum = list.filter(function (s) {
    return s && !s.bypassProjectCurriculum;
  });
  if (curriculum.length === 0) return null;

  // db.getProject already orders created_at DESC, but sort defensively rather than
  // inherit that ordering as an unstated contract — this function's correctness
  // depends entirely on "newest", so it establishes newest itself. Rows missing a
  // createdAt sort last and can only win if they are all that exists.
  var newest = curriculum.slice().sort(function (a, b) {
    var at = a.createdAt ? Date.parse(a.createdAt) : NaN;
    var bt = b.createdAt ? Date.parse(b.createdAt) : NaN;
    if (isNaN(at) && isNaN(bt)) return 0;
    if (isNaN(at)) return 1;
    if (isNaN(bt)) return -1;
    return bt - at;
  })[0];

  // A row with no phase at all is legacy/unknown — not something to promise a
  // resume into. Same posture as the pre-2026-08-03 code.
  if (!newest || !newest.phase) return null;
  if (RESUME_TERMINAL_PHASES.indexOf(newest.phase) !== -1) return null;
  return newest;
}

// ---------------------------------------------------------------------------
// Where the SCORE CARD goes when a finished session is reopened.
//
// Lives here rather than inline in index.html so it can be tested: an intent-check
// on the first version (2026-08-03) found it silently anchoring the card ABOVE the
// learner's transfer answer, and nothing would have caught that.
//
// Returns the index of the first message that belongs AFTER the card, or -1 for
// "leave it at the bottom" (which is the pre-2026-08-03 behavior, so -1 is always
// a safe answer).
//
// Two rules, in priority order:
//   1. AGENT LABEL. On an Agent-3-driven close the learner's transfer answer is
//      persisted as an 'agent4' exchange. The card belongs right after it.
//   2. TIMESTAMP, only when there is no capstone at all (the Finished-button close,
//      and every session scored before the capstone was persisted at all).
// Rule 1 exists because rule 2 gets this case exactly backwards: the capstone is
// written AFTER scoreSession inserts the score row, so by the clock the answer looks
// like it came after the score that graded it.
function pickScoreCardAnchorIndex(messageTimes, scoreAt, messageAgents) {
  var hasCapstone = false;
  if (Array.isArray(messageAgents)) {
    var lastCapstone = -1;
    for (var i = 0; i < messageAgents.length; i++) {
      if (messageAgents[i] === 'agent4') { lastCapstone = i; hasCapstone = true; }
    }
    if (lastCapstone !== -1) {
      // Capstone is the last thing in the transcript → the bottom is already right.
      return (lastCapstone + 1 < messageAgents.length) ? lastCapstone + 1 : -1;
    }
  }
  // A transcript WITH a capstone never falls through to timestamps — if we got here
  // with hasCapstone the label rule already answered.
  if (hasCapstone) return -1;
  if (!scoreAt || !Array.isArray(messageTimes)) return -1;
  var scoreMs = Date.parse(scoreAt);
  if (isNaN(scoreMs)) return -1;
  for (var j = 0; j < messageTimes.length; j++) {
    var t = messageTimes[j] ? Date.parse(messageTimes[j]) : NaN;
    if (!isNaN(t) && t > scoreMs) return j;
  }
  return -1;
}

// Dual-export — browser gets the global, Node gets module.exports.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { pickResumeTarget, pickScoreCardAnchorIndex, RESUME_TERMINAL_PHASES };
}
