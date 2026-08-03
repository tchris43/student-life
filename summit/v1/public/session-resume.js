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
// AUDIT: this decides ONLY the primary button. Every session, abandoned ones
// included, stays reachable from its row in the session list below the hero, so
// narrowing the rule cannot strand a session.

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

// Dual-export — browser gets the global, Node gets module.exports.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { pickResumeTarget, RESUME_TERMINAL_PHASES };
}
