// @covers L8 (seeded from risk_register.md — claim not yet confirmed by a human)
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

const { pickResumeTarget, pickScoreCardAnchorIndex } = require('../../public/session-resume.js');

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

// ---------------------------------------------------------------------------
// pickScoreCardAnchorIndex — where the score card goes on a reopened session.
//
// Origin: 2026-08-03 intent-check on commit 93ee0b7. The first version anchored on
// the score's timestamp alone, which put the card ABOVE the learner's transfer
// answer on every Agent-3-driven close — the capstone is persisted AFTER the score
// row, so by the clock the answer looks later than the score that graded it.

// Real shape: A3 poses the problem, the capstone pair lands post-score, then review.
const CAPSTONE_TRANSCRIPT = {
  agents: ['agent3', 'agent3', 'agent4', 'agent4', 'agent3', 'agent3'],
  //        problem   (pair)   answer    ack       review Q   review A
  times: [
    '2026-08-03T19:58:00Z', '2026-08-03T19:58:00Z',
    '2026-08-03T20:03:10Z', '2026-08-03T20:03:10Z',   // written AFTER the score row
    '2026-08-03T20:04:52Z', '2026-08-03T20:04:52Z',
  ],
  scoreAt: '2026-08-03T20:03:09Z',
};

test('THE REGRESSION: the card lands AFTER the capstone, not above the answer', () => {
  const i = pickScoreCardAnchorIndex(
    CAPSTONE_TRANSCRIPT.times, CAPSTONE_TRANSCRIPT.scoreAt, CAPSTONE_TRANSCRIPT.agents,
  );
  assert.strictEqual(i, 4); // before the first review turn — i.e. after the agent4 pair
  // COUNTER-EXAMPLE: drop the agent-label rule and fall back to timestamps, and this
  // returns 2 — the card renders above the learner's transfer answer, which is the
  // bug the intent-check caught.
});

test('capstone with no review chat after it → leave the card at the bottom', () => {
  const i = pickScoreCardAnchorIndex(
    ['2026-08-03T19:58:00Z', '2026-08-03T20:03:10Z'],
    '2026-08-03T20:03:09Z',
    ['agent3', 'agent4'],
  );
  assert.strictEqual(i, -1);
  // COUNTER-EXAMPLE: return lastCapstone+1 without the bounds check and the caller
  // reads lastRenderedBubbles[2] — undefined — on the most common shape of all
  // (a session nobody asked follow-ups on).
});

test('no capstone (Finished-button close) → timestamp rule still works', () => {
  const i = pickScoreCardAnchorIndex(
    ['2026-08-03T19:58:00Z', '2026-08-03T20:04:52Z'],
    '2026-08-03T20:03:09Z',
    ['agent3', 'agent3'],
  );
  assert.strictEqual(i, 1);
  // COUNTER-EXAMPLE: delete the timestamp fallback and every session scored before
  // the capstone existed (all of them, pre-2026-08-03) regresses to card-at-bottom.
});

test('a capstone NEVER falls through to the timestamp rule', () => {
  // Pathological: capstone is last, but an earlier turn is stamped after the score.
  // The timestamp rule would answer 1; the label rule must win and say "bottom".
  const i = pickScoreCardAnchorIndex(
    ['2026-08-03T19:58:00Z', '2026-08-03T20:05:00Z', '2026-08-03T20:03:10Z'],
    '2026-08-03T20:03:09Z',
    ['agent3', 'agent3', 'agent4'],
  );
  assert.strictEqual(i, -1);
  // COUNTER-EXAMPLE: make the fallback fire whenever the label rule returns -1 and
  // the card jumps into the middle of the transcript on a clock skew.
});

test('nothing after the score → bottom (no move)', () => {
  const i = pickScoreCardAnchorIndex(
    ['2026-08-03T19:58:00Z'], '2026-08-03T20:03:09Z', ['agent3'],
  );
  assert.strictEqual(i, -1);
});

test('missing/garbage inputs all answer "leave it at the bottom"', () => {
  assert.strictEqual(pickScoreCardAnchorIndex(null, null, null), -1);
  assert.strictEqual(pickScoreCardAnchorIndex([], '2026-08-03T20:03:09Z', []), -1);
  assert.strictEqual(pickScoreCardAnchorIndex(['nonsense'], '2026-08-03T20:03:09Z', [null]), -1);
  assert.strictEqual(pickScoreCardAnchorIndex(['2026-08-03T20:04:00Z'], 'nonsense', [null]), -1);
  // COUNTER-EXAMPLE: return 0 or throw on any of these and reopening an old session
  // either moves the card to the very top or breaks the render entirely. -1 is
  // always the safe answer — it is exactly the pre-fix behavior.
});
