// session-resume.test.js — the project page's primary-button resume rule.
//
// Origin: 2026-08-03. After finishing lesson 1 of the Interview Prep project, the
// "Resume in-progress session" button dropped Taylor into master intake. The old
// rule scanned a created_at-DESC list for the FIRST non-terminal phase, which is the
// OLDEST unfinished session — an abandoned design attempt from three days earlier.
//
// Each test names the counter-example: the code change that turns it red.

const test = require('node:test');
const assert = require('node:assert');

const { pickResumeTarget } = require('../../public/session-resume.js');

// Newest-first, exactly as db.getProject returns it.
function s(sessionId, phase, createdAt, extra) {
  return Object.assign({ sessionId, phase, createdAt, bypassProjectCurriculum: false }, extra || {});
}

test('THE BUG: an older abandoned design session never beats a newer finished lesson', () => {
  // The real Interview Prep shape (project d18c272c).
  const sessions = [
    s('lesson-1', 'closed', '2026-08-03T18:10:18Z'),
    s('design-done', 'design_closed', '2026-08-03T17:35:45Z'),
    s('abandoned-architect', 'design_architect', '2026-07-31T22:55:16Z'),
    s('abandoned-architect-2', 'design_architect', '2026-07-31T22:47:33Z'),
    s('probe', 'probe_v2_report', '2026-07-31T22:12:46Z'),
  ];
  // Newest is closed → nothing in flight → the page shows "Start next session".
  assert.strictEqual(pickResumeTarget(sessions), null);
  // COUNTER-EXAMPLE: revert to `sessions.find(x => !TERMINAL.has(x.phase))` and this
  // returns the 2026-07-31 'abandoned-architect' session — the live bug.
});

test('a genuinely in-progress teaching session IS resumed', () => {
  const sessions = [
    s('live', 'loop', '2026-08-03T18:10:00Z'),
    s('lesson-1', 'closed', '2026-08-02T18:10:00Z'),
  ];
  assert.strictEqual(pickResumeTarget(sessions).sessionId, 'live');
  // COUNTER-EXAMPLE: add 'loop' to RESUME_TERMINAL_PHASES, or return null
  // unconditionally, and a learner mid-lesson loses their way back in.
});

test('a mid-design session is still resumable when it is the newest', () => {
  const sessions = [s('designing', 'design_architect', '2026-08-03T18:10:00Z')];
  assert.strictEqual(pickResumeTarget(sessions).sessionId, 'designing');
  // COUNTER-EXAMPLE: treat every design* phase as terminal (the tempting
  // over-correction for the bug above) and a half-built curriculum is unreachable.
});

test('a delivered probe report does not read as in-flight', () => {
  const sessions = [s('probe', 'probe_v2_report', '2026-08-03T18:10:00Z')];
  assert.strictEqual(pickResumeTarget(sessions), null);
  // COUNTER-EXAMPLE: drop 'probe_v2_report' from RESUME_TERMINAL_PHASES and a
  // project whose probe just finished offers "Resume" instead of "Start session 1".
});

test('an in-progress probe IS resumable', () => {
  const sessions = [s('probe', 'probe_v2_diagnostic', '2026-08-03T18:10:00Z')];
  assert.strictEqual(pickResumeTarget(sessions).sessionId, 'probe');
  // COUNTER-EXAMPLE: terminate on a `phase.startsWith('probe_v2')` prefix instead of
  // the exact report phase, and a learner mid-diagnostic cannot get back to it.
});

test('an abandoned off-curriculum session does not block the next lesson', () => {
  const sessions = [
    s('one-off', 'loop', '2026-08-03T18:10:00Z', { bypassProjectCurriculum: true }),
    s('lesson-1', 'closed', '2026-08-02T18:10:00Z'),
  ];
  assert.strictEqual(pickResumeTarget(sessions), null);
  // COUNTER-EXAMPLE: drop the bypassProjectCurriculum filter and a stale "Have a
  // specific question?" session hijacks the primary button forever. (The session
  // itself stays reachable from the Additional-sessions column.)
});

test('newest wins even when the input array is not sorted', () => {
  const sessions = [
    s('old-abandoned', 'design_architect', '2026-07-31T22:55:00Z'),
    s('lesson-1', 'closed', '2026-08-03T18:10:00Z'),
  ];
  assert.strictEqual(pickResumeTarget(sessions), null);
  // COUNTER-EXAMPLE: read sessions[0] directly instead of sorting, and the rule
  // silently inherits db.getProject's ordering as an unstated contract — one
  // `.order('created_at', {ascending: true})` change downstream reopens the bug.
});

test('a phase-less legacy row is not offered as a resume', () => {
  assert.strictEqual(pickResumeTarget([s('legacy', null, '2026-08-03T18:10:00Z')]), null);
  // COUNTER-EXAMPLE: drop the `!newest.phase` guard and the button promises a resume
  // into a session whose state is unknown.
});

test('no sessions / bad input → nothing to resume', () => {
  assert.strictEqual(pickResumeTarget([]), null);
  assert.strictEqual(pickResumeTarget(null), null);
  assert.strictEqual(pickResumeTarget(undefined), null);
  // COUNTER-EXAMPLE: index into the array without the guards and a brand-new
  // project throws on render instead of showing "Start session 1".
});
