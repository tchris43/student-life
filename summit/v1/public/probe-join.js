// probe-join.js — turn whatever a student pastes into a probe target.
// Pure function, no DOM, no fetch — testable in Node.
//
// Loaded via <script src="/probe-join.js"> in student.html (global), and via
// require() in node:test. Dual-export pattern at the bottom handles both, same
// as probe-report-rows.js.
//
// WHY THIS EXISTS (2026-08-20). The join-a-probe code field now has TWO
// consumers: the modal behind the Begin funnel, and the new field on the
// student home screen (Taylor ruled it the primary action for the fall pilot —
// a student's job is "log in, join with a code"). Both have to agree on what
// counts as a valid code, and both have to fail the same way. Copying the regex
// into the second call site is how they silently diverge — one accepts a pasted
// full URL and the other doesn't, and the student who pasted a link is told
// their code is invalid.
//
// WHAT STUDENTS ACTUALLY PASTE. A professor shares a link; students variously
// paste the whole URL, the URL with surrounding whitespace, the query fragment,
// or just the id out of an LMS announcement. All four resolve to the same probe.
//
// AUDIT: the id is model/professor-authored and goes straight into a URL. The
// caller MUST encodeURIComponent it (both do). This function deliberately does
// NOT encode — returning a pre-encoded id would double-encode at the call site.

// Anything that is not a plausible id is rejected rather than passed through to
// a URL that will 404 with no explanation. Deliberately permissive on CHARSET
// (ids are uuids today, but a course-scoped slug is a live possibility) and
// strict on SHAPE: no whitespace, no path separators, no protocol.
var PROBE_ID_SHAPE = /^[A-Za-z0-9_-]{6,128}$/;

// Pull the id out of a shared link. Accepts materialId (the probe link a
// professor publishes) and sessionId (a student re-opening their own run) —
// they route to different query params, so which one matched has to survive.
var LINK_PARAMS = ['materialId', 'sessionId'];

// resolveProbeTarget('https://…/probe.html?materialId=abc-123')
//   -> { param: 'materialId', id: 'abc-123' }
// resolveProbeTarget('abc-123')  -> { param: 'materialId', id: 'abc-123' }
// resolveProbeTarget('  ')       -> null
//
// Returns null for anything unusable. The caller shows the error; this does not
// know what the UI's copy should say.
function resolveProbeTarget(input) {
  var raw = String(input == null ? '' : input).trim();
  if (!raw) return null;

  for (var i = 0; i < LINK_PARAMS.length; i++) {
    var param = LINK_PARAMS[i];
    // Not a URL parser: students paste fragments that are not valid URLs
    // ("?materialId=x", "probe.html?materialId=x"), and `new URL()` throws on
    // every one of them. Matching the parameter directly accepts all of them.
    var m = raw.match(new RegExp(param + '=([^&#\\s]+)'));
    if (m) {
      var fromLink = m[1];
      // A pasted link is already percent-encoded; the caller re-encodes, so it
      // has to be decoded exactly once here.
      try { fromLink = decodeURIComponent(fromLink); } catch (e) { /* leave as-is */ }
      return PROBE_ID_SHAPE.test(fromLink) ? { param: param, id: fromLink } : null;
    }
  }

  // A bare id. Nothing to extract — but it still has to LOOK like one, or a
  // student who pasted a sentence gets sent to a 404 instead of an error.
  if (PROBE_ID_SHAPE.test(raw)) return { param: 'materialId', id: raw };
  return null;
}

// The URL to send the student to. Kept beside the parser so the encode happens
// in exactly one place — see the AUDIT note above.
function probeTargetUrl(target) {
  if (!target || !target.id) return null;
  return '/probe.html?' + target.param + '=' + encodeURIComponent(target.id);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { resolveProbeTarget, probeTargetUrl, PROBE_ID_SHAPE };
}
