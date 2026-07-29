// Session-sizing guard — checkSessionSizing + buildSizingRetryMessages (2026-07-29)
//
// THE BUG THIS EXISTS FOR (verified in prod, not hypothesised): the per-session
// length target is wired end to end — the intake asks for it
// (agent_master_intake.md:67), the Architect folds it into the depth budget and
// emits it (agent_master_architect.md:94), A2 is told to size toward it
// (agent2.md:192), the schema carries it, and it persists on both the master and
// the session gameplan. A2 ignores it anyway. Taylor's Mazes project stored
// session_length_target_minutes: 25 and A2 authored EIGHT principles; across all
// six sessions that have ever carried a target, target and principle count are
// uncorrelated (25→8, 45→8, 52→6, 75→5). He experienced the session as long and
// asked to be able to skip principles — the skip is a workaround for the sizing.
//
// WHAT THIS IS NOT: a runtime cutoff. Taylor vetoed interrupting a session
// mid-struggle (2026-07-17, "target NOT enforcement"). This sizes the session at
// AUTHORING time, which is what that design said should happen. The guard nudges
// once and then accepts whatever A2 produces — see the fail-open tests.
//
// Origin: Taylor 2026-07-29, registry § Probe Mode G-ux (pacing).

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  checkSessionSizing,
  buildSizingRetryMessages,
  MIN_MINUTES_PER_PRINCIPLE,
} = require('../../lib/three-agent.js');

const gp = (target, principleCount) => ({
  session_length_target_minutes: target,
  principle_hierarchy: Array.from({ length: principleCount }, (_, i) => ({ id: 'P' + (i + 1) })),
});

// ── the threshold itself ──────────────────────────────────────────────
// Deliberately LOOSE (Taylor 2026-07-29: "start loose — only catch egregious
// cases like 8-in-25"). At 4 min/principle a 25-min target allows 6 principles,
// so of the six real target-carrying sessions ONLY Taylor's 8-in-25 trips. The
// real pedagogical ratio is Scott's to set (shared-todo #208); this is a floor
// against the egregious case, not a claim about how long a principle takes.
test('the threshold is loose on purpose — documents the shipped value', () => {
  assert.equal(MIN_MINUTES_PER_PRINCIPLE, 4,
    'if this changed, re-check the real-session table in the header comment');
});

// ── the case that motivated the guard ─────────────────────────────────
// COUNTER-EXAMPLE: drop the check and this returns ok:true — the exact prod
// behavior that produced Taylor's 8-principle 25-minute session.
test('8 principles against a 25-minute target → NOT ok (the real prod case)', () => {
  const r = checkSessionSizing(gp(25, 8));
  assert.equal(r.ok, false);
  assert.equal(r.target, 25);
  assert.equal(r.actual, 8);
  assert.equal(r.max, 6, '25 / 4 = 6 principles allowed');
});

test('the other five real target-carrying sessions all pass (no false positives)', () => {
  // Real (target, principles) pairs from prod 2026-07-29. If a threshold change
  // starts failing these, it is rejecting sessions nobody complained about.
  for (const [target, count] of [[25, 2], [45, 8], [52, 6], [75, 5], [75, 5]]) {
    assert.equal(checkSessionSizing(gp(target, count)).ok, true,
      `${count} principles at ${target} min should pass`);
  }
});

test('at the boundary: max passes, max+1 fails', () => {
  assert.equal(checkSessionSizing(gp(40, 10)).ok, true, '40/4 = 10 → 10 passes');
  assert.equal(checkSessionSizing(gp(40, 11)).ok, false, '11 is one over');
});

// ── everything that must NOT be judged ────────────────────────────────
// The guard's whole risk is over-firing: a false positive costs a real model
// call and can degrade a session that was fine. These pin the no-opinion cases.
test('no target → ok (size by dependency alone, today\'s behavior for 118 of 124 sessions)', () => {
  assert.equal(checkSessionSizing({ principle_hierarchy: [{}, {}, {}, {}, {}, {}, {}, {}] }).ok, true);
  assert.equal(checkSessionSizing(gp(null, 8)).ok, true, 'explicit null is "no preference"');
  assert.equal(checkSessionSizing(gp(undefined, 8)).ok, true);
});

test('a non-numeric or nonsensical target is not a target → ok', () => {
  assert.equal(checkSessionSizing(gp('25', 8)).ok, true, 'string → no opinion (schema owns types)');
  assert.equal(checkSessionSizing(gp(0, 8)).ok, true);
  assert.equal(checkSessionSizing(gp(-30, 8)).ok, true);
  assert.equal(checkSessionSizing(gp(NaN, 8)).ok, true);
});

// A single principle is the floor — rejecting it would ask A2 for zero
// principles, which is not a session. A 5-minute target must not make a
// 1-principle session unauthorable.
test('one principle always passes, however short the target', () => {
  assert.equal(checkSessionSizing(gp(5, 1)).ok, true);
  assert.equal(checkSessionSizing(gp(1, 1)).ok, true);
});

test('a tiny target still allows one principle, and rejects two', () => {
  const r = checkSessionSizing(gp(5, 2));
  assert.equal(r.max, 1, 'max floors at 1, never 0 — asking for zero principles is not a session');
  assert.equal(r.ok, false);
});

test('malformed / absent principle_hierarchy → ok (Ajv owns shape, not this)', () => {
  assert.equal(checkSessionSizing({ session_length_target_minutes: 25 }).ok, true);
  assert.equal(checkSessionSizing({ session_length_target_minutes: 25, principle_hierarchy: 'nope' }).ok, true);
  assert.equal(checkSessionSizing({ session_length_target_minutes: 25, principle_hierarchy: [] }).ok, true);
  assert.equal(checkSessionSizing(null).ok, true);
  assert.equal(checkSessionSizing(undefined).ok, true);
  assert.equal(checkSessionSizing('gameplan').ok, true);
});

// ── the retry nudge ───────────────────────────────────────────────────
// The pre-existing Ajv retry re-calls A2 with the SAME messages — a blind
// re-roll. For sizing that would be a coin flip, so the sizing retry states the
// problem. The hazard is message shape: Anthropic rejects two consecutive
// same-role messages, so the nudge must never append a user turn after a user
// turn.
// COUNTER-EXAMPLE: `messages.concat([{role:'user',...}])` unconditionally → the
// first test below fails with two trailing user turns (a live 400).
test('nudge after a trailing USER turn merges into it (never two user turns in a row)', () => {
  const out = buildSizingRetryMessages(
    [{ role: 'assistant', content: 'a' }, { role: 'user', content: 'the last thing I said' }],
    { target: 25, actual: 8, max: 6 },
  );
  assert.equal(out.length, 2, 'no new message appended');
  assert.equal(out[1].role, 'user');
  assert.match(out[1].content, /the last thing I said/, 'original content preserved');
  assert.match(out[1].content, /25/, 'carries the target');
  assert.match(out[1].content, /\b6\b/, 'carries the allowed count');
});

test('nudge after a trailing ASSISTANT turn appends a user turn', () => {
  const out = buildSizingRetryMessages(
    [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'ok' }],
    { target: 25, actual: 8, max: 6 },
  );
  assert.equal(out.length, 3);
  assert.equal(out[2].role, 'user');
  assert.match(out[2].content, /25/);
});

// Content can be an array of blocks, not a string. String-concatenating that
// would corrupt it into "[object Object]..." and lose the intake transcript.
test('block-array content gets a text block appended, not string concatenation', () => {
  const out = buildSizingRetryMessages(
    [{ role: 'user', content: [{ type: 'text', text: 'block form' }] }],
    { target: 25, actual: 8, max: 6 },
  );
  assert.ok(Array.isArray(out[0].content), 'still an array');
  assert.equal(out[0].content.length, 2);
  assert.equal(out[0].content[0].text, 'block form', 'original block untouched');
  assert.equal(out[0].content[1].type, 'text');
  assert.match(out[0].content[1].text, /25/);
});

test('the original messages array is never mutated', () => {
  const original = [{ role: 'user', content: 'hi' }];
  const snapshot = JSON.stringify(original);
  buildSizingRetryMessages(original, { target: 25, actual: 8, max: 6 });
  assert.equal(JSON.stringify(original), snapshot, 'caller\'s array must be untouched');
});

// The nudge lands inside what A2 reads as the intake TRANSCRIPT, and when A1's
// handoff is absent the caller passes the learner's own last turn as the tail
// (server.js:3563) — so the nudge can merge into learner speech. A2 folds intake
// wording into observed_relationship_to_material and spine.opening, and
// spine.opening is Agent 3's first visible line. So it must disown itself.
// COUNTER-EXAMPLE: drop the framing sentence and the nudge reads as the learner
// saying "resize and re-emit," which can surface to the next learner verbatim.
test('the nudge disowns itself as learner speech and forbids echoing', () => {
  const out = buildSizingRetryMessages([{ role: 'user', content: 'hi' }], { target: 25, actual: 8, max: 6 });
  const text = out[0].content;
  assert.match(text, /NOT the learner speaking/i, 'must say it is not learner input');
  assert.match(text, /do not (quote|let it appear)/i, 'must forbid echoing it into emitted fields');
});

// "Keep every other field as you intended" was the original wording and it was
// wrong: close_spec.scope is "exactly the ground this session is designed to build"
// and close_spec.rubric is what Agent 4 GRADES against, both authored against the
// larger principle set. Carrying them unchanged closes and scores the session over
// ground it never taught. Also: ids are stable project-wide (agent2.md:266) and the
// Fluency encoding record keys on them, so a resize must not re-mint them.
test('the nudge protects the close/rubric and the principle ids', () => {
  const out = buildSizingRetryMessages([{ role: 'user', content: 'hi' }], { target: 25, actual: 8, max: 6 });
  const text = out[0].content;
  assert.match(text, /ids exactly as/i, 'surviving principles must keep their ids');
  assert.match(text, /rubric/i, 'the rubric must be re-derived for the smaller session');
  assert.match(text, /scope/i, 'the close scope must be re-derived');
  assert.equal(/keep every other field/i.test(text), false,
    'must NOT tell A2 to carry principle-dependent fields unchanged');
});

test('empty / malformed message list → returns something callable, never throws', () => {
  assert.doesNotThrow(() => buildSizingRetryMessages([], { target: 25, actual: 8, max: 6 }));
  assert.doesNotThrow(() => buildSizingRetryMessages(null, { target: 25, actual: 8, max: 6 }));
});
