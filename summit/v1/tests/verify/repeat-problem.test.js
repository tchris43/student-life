// @covers L14
//
// BUG (Taylor, 2026-09-19): after the learner clicks Finished, the scan closes on a
// problem they were ALREADY posed during the session and already got wrong — and the
// close announces it as new ("Last thing. Here's a problem you haven't seen."
// public/probe.html:2566, prompts/agent_transfer_close.md:15).
//
// THE CAUSE, in plain words: the closing problem is picked by excluding exactly ONE
// thing — the seed the scan OPENED with — and nothing else. lib/transfer-close.js
// `pickClosingProblem(payload, openingSeedIndex, materialId)` has no idea what else
// the learner was shown, and its only caller (server.js makePoseTransfer, ~:10245)
// passes a hardcoded 0 and never looks at the transcript. Nothing anywhere records
// which seeds were posed. So a scan that worked through seed 1 mid-session can close
// on seed 1, labelled as never-seen.
//
// The contract these tests pin:
//   1. pickClosingProblem never returns a problem the learner has already seen.
//   2. seenSeedIndexes reads that history out of the transcript, so the caller has
//      something true to pass.
//   3. the poser wires 1 and 2 together — the bug survives a correct pure function
//      if the caller still hands it nothing.
//
// RED-BEFORE-GREEN: seenSeedIndexes + buildPoseTransfer currently ship as stubs
// carrying today's behaviour, so every test below fails on its ASSERTION.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  pickClosingProblem,
  seenSeedIndexes,
  buildPoseTransfer,
} = require('../../lib/transfer-close.js');

// A two-seed material. Seed 0 opens the scan; seed 1 is the one the learner was
// also posed mid-scan and answered wrong. Seed 0 carries an extension, so there IS
// a legitimate un-seen problem to close on — the fix has somewhere to go, and a
// failure here is a real wrong choice rather than "nothing was available".
const SEED_0 = 'Derive the running time of the memoised solution and say what dominates it.';
const SEED_1 = 'Explain why the cache is valid here — what property of the subproblems licenses it?';
const EXT_0 = 'Now suppose the grid is 100x100 and a third of the cells are blocked. What changes?';

function payload() {
  return {
    seeds: [
      {
        problem: SEED_0,
        answer: 'a0',
        rubric: 'r0',
        extensions: [{ condition: EXT_0, answer: 'ae', rubric: 're' }],
      },
      { problem: SEED_1, answer: 'a1', rubric: 'r1', extensions: [] },
    ],
  };
}

// The transcript of a scan that opened on seed 0 and ALSO posed seed 1, which the
// learner answered wrong. Shaped like the real message rows: oldest first.
function transcript() {
  return [
    { role: 'assistant', content: `Let's start here. ${SEED_0}` },
    { role: 'user', content: 'It is O(n) I think, because each call is constant.' },
    { role: 'assistant', content: `Close. Try this one: ${SEED_1}` },
    { role: 'user', content: 'Because recursion always works on smaller inputs.' },
    { role: 'assistant', content: 'Not quite — that is a termination argument, not a validity one.' },
  ];
}

// ── 1. The pure choice ───────────────────────────────────────────────────────

test('pickClosingProblem never closes on a problem the learner has already seen', () => {
  // COUNTER-EXAMPLE: this is the live behaviour. Today pickClosingProblem takes
  // only openingSeedIndex, so seed 1 — already posed, already answered wrong — is
  // the "different seed" it prefers, and the learner gets it back labelled as new.
  const pick = pickClosingProblem(payload(), 0, null, { seenSeedIndexes: [0, 1] });
  assert.ok(pick, 'a closing problem should still be found — seed 0 has an extension');
  assert.notEqual(pick.problem, SEED_1,
    'closed on the seed the learner already answered wrong');
  assert.equal(pick.problem, EXT_0,
    'with both seeds seen, the close should fall back to the un-seen extension');
  assert.equal(pick.source, 'extension');
});

test('pickClosingProblem still prefers an UNSEEN second seed when there is one', () => {
  // The negative case, so the fix cannot pass by always skipping to the extension.
  // COUNTER-EXAMPLE: a fix that treats every seed as seen would return EXT_0 here
  // and quietly downgrade every normal scan from a fresh problem to a variation on
  // the one it opened with.
  const pick = pickClosingProblem(payload(), 0, null, { seenSeedIndexes: [0] });
  assert.equal(pick.problem, SEED_1);
  assert.equal(pick.source, 'seed');
  assert.equal(pick.seedIndex, 1);
});

test('pickClosingProblem returns null rather than repeat itself when everything is seen', () => {
  // One seed, no extensions, and the learner has already had it. There is no
  // un-seen problem, and the honest answer is "no transfer step" — which the caller
  // already handles (server.js: `if (!pick) return null` → score as before).
  // COUNTER-EXAMPLE: a fix that falls back to "any problem" rather than null would
  // re-pose the seen one, which is the reported bug in its purest form.
  const single = { seeds: [{ problem: SEED_0, answer: 'a0', rubric: 'r0', extensions: [] }] };
  const pick = pickClosingProblem(single, 0, null, { seenSeedIndexes: [0] });
  assert.equal(pick, null);
});

// ── 2. Reading the history out of the transcript ─────────────────────────────

test('seenSeedIndexes finds every seed the transcript already posed', () => {
  // COUNTER-EXAMPLE: the stub returns [], which is what the app knows today —
  // nothing records which seeds were posed, so "already seen" is unrepresentable.
  const seen = seenSeedIndexes(payload(), transcript()).slice().sort();
  assert.deepEqual(seen, [0, 1]);
});

test('seenSeedIndexes does not claim a seed that was never posed', () => {
  // Negative case: a scan that only ever worked seed 0. COUNTER-EXAMPLE: a fix that
  // matched on a few common words would mark seed 1 seen because both seeds talk
  // about caches and subproblems, and every learner would lose the good close.
  const onlyFirst = transcript().slice(0, 2);
  assert.deepEqual(seenSeedIndexes(payload(), onlyFirst), [0]);
});

test('seenSeedIndexes treats an absent transcript as "nothing seen", not a crash', () => {
  // First-use / DB-read-failed case. Degrading to today's behaviour is the safe
  // direction; throwing here would cost the learner their close entirely.
  assert.deepEqual(seenSeedIndexes(payload(), null), []);
  assert.deepEqual(seenSeedIndexes(payload(), []), []);
});

// ── 3. The wiring — the half a correct pure function does not fix ────────────

function deps(overrides = {}) {
  const saved = {};
  return {
    saved,
    getSessionMeta: async () => ({ materialId: 'mat-1' }),
    getProbeTransfer: async () => null,
    getProbePayload: async () => ({ payload: payload() }),
    getMessages: async () => transcript(),
    setProbeTransfer: async (_sessionId, row) => { Object.assign(saved, row); return true; },
    ...overrides,
  };
}

test('the close poser reads the transcript and refuses to re-pose a seen problem', async () => {
  // THE REPORTED BUG, end to end. COUNTER-EXAMPLE: the live caller
  // (server.js makePoseTransfer, ~:10245) calls pickClosingProblem(payload, 0,
  // materialId) — a hardcoded opening index and no history at all. Fixing
  // pickClosingProblem alone leaves this failing, which is the point of the test.
  const d = deps();
  const posed = await buildPoseTransfer(d)('sess-1');
  assert.ok(posed, 'a closing problem should still be posed');
  assert.notEqual(posed.problem, SEED_1,
    're-posed the problem the learner already answered wrong, as the close');
  assert.equal(posed.problem, EXT_0);
});

test('the close poser stores what it actually chose, so the report is not lying', async () => {
  // The stored row is what the professor's report and the scorer read. If the poser
  // picks the extension but records seed_index 1, the evidence trail says the
  // learner was tested on a problem they were not. COUNTER-EXAMPLE: keeping the
  // pick's fields but hardcoding seed_index, which nothing else would catch.
  const d = deps();
  await buildPoseTransfer(d)('sess-1');
  assert.equal(d.saved.problem, EXT_0);
  assert.equal(d.saved.source, 'extension');
});

test('the close poser is still idempotent — a double-finish re-shows the SAME problem', async () => {
  // Migration 081's existing guarantee, re-pinned because the fix reaches into this
  // function. COUNTER-EXAMPLE: moving the transcript read ABOVE the existing-row
  // check would re-pick on every finish, so a reload could hand the learner a
  // second, different closing problem.
  const d = deps({ getProbeTransfer: async () => ({ problem: 'already posed', learner_answer: null }) });
  const posed = await buildPoseTransfer(d)('sess-1');
  assert.deepEqual(posed, { problem: 'already posed' });
});

test('the close poser degrades to today behaviour when the transcript cannot be read', async () => {
  // Fail-soft: a messages read that throws must cost the learner nothing. With no
  // history, "seen" is empty and the close is exactly what it is today.
  const d = deps({ getMessages: async () => { throw new Error('supabase down'); } });
  const posed = await buildPoseTransfer(d)('sess-1');
  assert.equal(posed.problem, SEED_1, 'unknown history → the ordinary second-seed close');
});

// ── THE REAL CASE, from the unit that actually produced the bug ──────────────
//
// Everything above runs on a SYNTHETIC transcript in which the agent quotes each
// seed. That fixture was assuming its own answer: quoting is the one case the first
// version of seenSeedIndexes could detect, so the tests went green while the fix was
// inert in production.
//
// This section runs the real thing — session probe-v2-82a19a16, pulled from the live
// database 2026-09-19. The learner was posed seed 1 mid-scan, got it wrong three
// times, and the scan then closed on seed 1 under "a problem you haven't seen".
//
// WHAT THE REAL DATA SHOWS that the synthetic one hid: the Gap-Finder PARAPHRASES the
// seed's prose and reproduces its CODE BLOCK character for character.
//   seed 1:     "What is the value of x after the following three lines execute…"
//   as posed:   "What's the value of `x` after all three lines…"
//   code, both: x = 10 / x = x + 5 / x = x * 2
// So prose matching cannot carry this and code matching can.

const REAL = require('../fixtures/real-gapfinder-close.json');

test('[L14] the REAL session that produced the bug: the seed it closed on was already posed', () => {
  // THE BUG, from production. COUNTER-EXAMPLE, proven by running it: revert
  // seenSeedIndexes to prose-only matching (exact substring + leading-12-words) and
  // this returns [] — no seed detected at all — while every synthetic test above
  // stays green. That is exactly the state the fix shipped in.
  const seen = seenSeedIndexes(REAL, REAL.messages);
  assert.ok(
    seen.includes(REAL.closedOnSeedIndex),
    `the scan closed on seed ${REAL.closedOnSeedIndex}, which this transcript had already posed, `
    + `but seenSeedIndexes reported [${seen.join(', ')}]`,
  );
});

test('[L14] the real session: every seed the scan actually posed is found, and no others', () => {
  // Seeds 0, 1, 2 and 3 were posed before this transcript was truncated; 4-7 were not.
  // The negative half is what stops the matcher passing by flagging everything — and
  // over-matching is the expensive direction, because it silently downgrades every
  // learner's close to an extension of the problem they opened on.
  const seen = seenSeedIndexes(REAL, REAL.messages).slice().sort((a, b) => a - b);
  assert.deepEqual(seen, [0, 1, 2, 3]);
});

test('[L14] the real session: the close now picks a seed the learner has NOT seen', () => {
  // End to end on real data. With seeds 0-3 excluded, the close should reach seed 4
  // (the `balance` loop) — a problem this learner genuinely has not been posed —
  // instead of handing back seed 1.
  const seen = seenSeedIndexes(REAL, REAL.messages);
  const pick = pickClosingProblem(REAL, 0, null, { seenSeedIndexes: seen });
  assert.ok(pick, 'there are four unposed seeds left; the close should not be null');
  assert.notEqual(pick.seedIndex, REAL.closedOnSeedIndex, 're-posed the seed the learner got wrong');
  assert.equal(pick.seedIndex, 4);
});

test('[L14] a paraphrase with NO shared code is still not claimed as seen', () => {
  // The honest boundary. Seed 7 carries no code block, so only prose matching can
  // reach it — and a transcript that merely discusses the same topic must not mark it
  // posed. COUNTER-EXAMPLE: a similarity-scored matcher tuned loose enough to catch
  // paraphrased prose would flag this and cost the learner a good close.
  const chatter = [{
    role: 'assistant',
    content: 'Let us talk about errors for a moment. What is the difference between a '
      + 'SyntaxError and a NameError, in your own words?',
  }];
  assert.equal(seenSeedIndexes(REAL, chatter).includes(7), false);
});

test('[L14] a trivial shared snippet is not enough to call a seed seen', () => {
  // The other side of MIN_CODE_CHARS. Two lines of boilerplate assignment appear in
  // any Python material, so matching on them would mark seeds posed that never were.
  // COUNTER-EXAMPLE: drop MIN_CODE_CHARS to ~10 and this goes red — and with it,
  // every learner on a material full of one-liners loses their good close.
  const trivial = {
    seeds: [{ problem: 'Trace this.\n\n```python\nx = 1\ny = 2\n```' }],
  };
  const turns = [{ role: 'assistant', content: 'Here:\n\n```python\nx = 1\ny = 2\n```\nWhat prints?' }];
  assert.deepEqual(seenSeedIndexes(trivial, turns), []);
});

test('[L14] a re-indented or re-fenced snippet still counts as the same problem', () => {
  // The agent re-renders a snippet rather than pasting it: it may add a language tag
  // it did not have, or re-indent. Those must not defeat the match, or the fix is
  // inert again for a reason nobody would think to check.
  // COUNTER-EXAMPLE: compare raw strings instead of normalizing per line.
  const seed = { seeds: [REAL.seeds[1]] };
  const reFenced = [{
    role: 'assistant',
    content: 'Try this one.\n\n```\n  x = 10\n\n  x  =  x + 5\n  x = x * 2\n```\n\nWhat is x?',
  }];
  assert.deepEqual(seenSeedIndexes(seed, reFenced), [0]);
});
