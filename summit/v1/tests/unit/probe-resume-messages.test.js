// Unit tests for buildResumeMessages — the contract that a resumed probe's history
// is always a LEGAL history.
//
// WHY (2026-08-28). The 2026-08-27 walk lost a scan to this. A mid-scan refresh
// rebuilt `messages` from GET /transcript, which strips the user-role "Begin." opener
// and keeps its assistant reply — so the array started with an assistant turn, and
// server.js's message-sequence validator 400'd every send for the rest of that
// session's life. The failure was permanent because the same bad array was rebuilt on
// every reload, and it was invisible because the client printed the same generic
// "(Something went wrong. Please try again.)" it prints for every non-200.
//
// THE INVARIANT PINNED HERE, and it is exactly the validator's rule at
// server.js `/api/chat` (messages[0].role must be 'user'; no two adjacent turns share
// a role): whatever GET /transcript hands back, what leaves this function satisfies
// both halves. If a case can reach this function, it can reach the model.
//
// COUNTER-EXAMPLE (what makes each test real, not decoration):
//   - Delete the `if (turns[0].role !== 'user')` prepend  -> the walk cases go red.
//   - Change the same-role fold to a `continue` (drop)    -> the merge cases go red.
//   - Return `prior` unchanged                            -> everything but the
//     empty/garbage cases goes red.
// All three were injected and observed; see the spec header in
// tests/browser/probe-resume-send.spec.js for the end-to-end counterpart.
//
// Run: node --test tests/unit/probe-resume-messages.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildResumeMessages } = require('../../public/probe-resume-messages.js');

/** The validator in server.js /api/chat, restated. Duplicated on purpose: importing
 *  server.js would boot an app, and restating the rule is what makes this a contract
 *  test rather than a mirror of the implementation. */
function isLegalHistory(messages) {
  if (messages.length === 0) return true;
  if (messages[0].role !== 'user') return false;
  for (let i = 1; i < messages.length; i++) {
    if (messages[i].role === messages[i - 1].role) return false;
  }
  return true;
}

// The REAL transcript of the session the walk killed — probe-v2-8b79ea72, messages
// 18137-18140, with 18137 ("Begin.") stripped by getProbeTranscriptForOwner exactly
// as the endpoint strips it.
const WALK_TRANSCRIPT = [
  { role: 'assistant', content: "I'm going to scan your understanding across a few areas of this material." },
  { role: 'user', content: 'it breaks the lists into little sublists and then sorts just the two numbers' },
  { role: 'assistant', content: 'When you say it "sorts just the two numbers in the sublist" — at what point does it stop?' },
];

test('the walk case: an assistant-first transcript comes back legal', () => {
  const out = buildResumeMessages(WALK_TRANSCRIPT);
  assert.equal(isLegalHistory(out), true);
  assert.equal(out[0].role, 'user');
  assert.equal(out[0].content, 'Begin.');
});

test('the walk case: nothing the learner or the Prober said is lost', () => {
  const out = buildResumeMessages(WALK_TRANSCRIPT);
  // 3 turns in, 4 out — the prepended opener is the only addition.
  assert.equal(out.length, 4);
  assert.deepEqual(out.slice(1), WALK_TRANSCRIPT);
});

test('the reconstructed array is byte-identical to an un-refreshed tab', () => {
  // begin() pushes { role:'user', content:'Begin.' } and nothing else before the
  // first stream. This is that array, and the server strips exactly this string back
  // out — so the round trip is closed.
  const out = buildResumeMessages(WALK_TRANSCRIPT);
  assert.deepEqual(out, [{ role: 'user', content: 'Begin.' }, ...WALK_TRANSCRIPT]);
});

test('a user-first transcript is passed through untouched', () => {
  // A transcript can legitimately start with the learner — the "other door" probes
  // minted server-side never post a "Begin." at all. Nothing to repair, so nothing
  // is added: a spurious "Begin." would double the opener on those.
  const prior = [
    { role: 'user', content: 'ready' },
    { role: 'assistant', content: 'First question.' },
  ];
  assert.deepEqual(buildResumeMessages(prior), prior);
});

test('two consecutive USER turns merge instead of 400ing', () => {
  // Reachable today: loadPriorTurns drops any empty-content turn, so one legacy
  // empty-assistant row (probe-v2 refuses to write them now; older rows exist)
  // collapses two learner turns together.
  const out = buildResumeMessages([
    { role: 'user', content: 'first half' },
    { role: 'user', content: 'second half' },
    { role: 'assistant', content: 'Next question.' },
  ]);
  assert.equal(isLegalHistory(out), true);
  assert.equal(out.length, 2);
  assert.equal(out[0].content, 'first half\n\nsecond half');
});

test('merging keeps every word — it never drops a learner turn', () => {
  const out = buildResumeMessages([
    { role: 'user', content: 'alpha' },
    { role: 'user', content: 'beta' },
    { role: 'user', content: 'gamma' },
  ]);
  assert.equal(out.length, 1);
  for (const word of ['alpha', 'beta', 'gamma']) {
    assert.ok(out[0].content.includes(word), `lost ${word}`);
  }
});

test('two consecutive ASSISTANT turns merge, after the opener is restored', () => {
  const out = buildResumeMessages([
    { role: 'assistant', content: 'Scanning.' },
    { role: 'assistant', content: 'First question.' },
    { role: 'user', content: 'my answer' },
  ]);
  assert.equal(isLegalHistory(out), true);
  assert.deepEqual(out, [
    { role: 'user', content: 'Begin.' },
    { role: 'assistant', content: 'Scanning.\n\nFirst question.' },
    { role: 'user', content: 'my answer' },
  ]);
});

test('an empty transcript stays empty — it must NOT invent a Begin.', () => {
  // resume() reads [] as "the first exchange never landed" and opens the diagnostic
  // itself, pushing its own "Begin.". Returning one here would make that a duplicate.
  assert.deepEqual(buildResumeMessages([]), []);
});

test('garbage in does not produce an illegal history', () => {
  const out = buildResumeMessages([
    null,
    { role: 'system', content: 'nope' },
    { role: 'assistant', content: '   ' },
    { role: 'assistant', content: 'real question' },
    { role: 'user', content: 'real answer' },
    /** @type {any} */ ({ role: 'user', content: 42 }),   // a non-string content
  ]);
  assert.equal(isLegalHistory(out), true);
  assert.deepEqual(out, [
    { role: 'user', content: 'Begin.' },
    { role: 'assistant', content: 'real question' },
    { role: 'user', content: 'real answer' },
  ]);
});

test('a non-array is empty, not a crash', () => {
  const anyBuild = /** @type {any} */ (buildResumeMessages);
  assert.deepEqual(anyBuild(null), []);
  assert.deepEqual(anyBuild(undefined), []);
  assert.deepEqual(anyBuild('nope'), []);
});

test('the output is legal for every shape a transcript can take', () => {
  // Exhaustive over role sequences up to length 4 — the boundary cases (leading
  // assistant, trailing run, alternating) are all in here and none can 400.
  const roles = ['user', 'assistant'];
  for (let n = 1; n <= 4; n++) {
    for (let mask = 0; mask < (1 << n); mask++) {
      const prior = [];
      for (let i = 0; i < n; i++) prior.push({ role: roles[(mask >> i) & 1], content: `t${i}` });
      const out = buildResumeMessages(prior);
      assert.equal(isLegalHistory(out), true,
        `illegal for ${prior.map((t) => t.role).join(',')}`);
    }
  }
});

test('the caller never mutates the transcript it was handed', () => {
  // resume() also renders `prior` into the learner's pane. If the merge wrote through
  // to the input, the pane would show turns glued together that the learner sent
  // separately.
  const prior = [
    { role: 'user', content: 'first half' },
    { role: 'user', content: 'second half' },
  ];
  buildResumeMessages(prior);
  assert.equal(prior[0].content, 'first half');
  assert.equal(prior.length, 2);
});
