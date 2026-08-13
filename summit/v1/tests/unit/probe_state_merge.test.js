// Tests for _mergeProbeState — the per-principle probe counter + the record of
// what the learner has already established (feedback 47 over-probing, and the
// re-asking defect surfaced on the 2026-08-12 Maze scan).
//
// WHY THIS FILE EXISTS: the counter shipped with ZERO tests and ran dead through
// two full real scans — `callModelWithTool` was never wired, `_classifyProbeTurn`
// returned null on its first line, and nothing anywhere went red. The merge logic
// was a closure inside handleProbeV2Chat and could not be reached. It is now a
// pure exported function so a silent regression has something to trip.

const test = require('node:test');
const assert = require('node:assert');
const { _mergeProbeState } = require('../../lib/probe-v2');

test('first turn on a principle: count starts at 1 and the claims are recorded', () => {
  const next = _mergeProbeState(null, 'P4', ['the dot is erased when the branch dead-ends']);
  assert.strictEqual(next.principle_id, 'P4');
  assert.strictEqual(next.probes, 1);
  assert.deepStrictEqual(next.established, ['the dot is erased when the branch dead-ends']);
  // Counter-example: a merge that seeded probes at 0 would give the model one
  // extra free question on every principle.
});

test('same principle again: the count rises and the claims accumulate', () => {
  const prev = { principle_id: 'P4', probes: 1, established: ['the dot is erased on a dead end'] };
  const next = _mergeProbeState(prev, 'P4', ['it returns true when it finds E']);
  assert.strictEqual(next.probes, 2);
  assert.deepStrictEqual(next.established, [
    'the dot is erased on a dead end',
    'it returns true when it finds E',
  ]);
  // Counter-example: a merge that REPLACED instead of appending would forget the
  // first answer, which is exactly the turn the agent then re-asks.
});

test('a NEW principle resets the count AND drops the old claims', () => {
  const prev = { principle_id: 'P4', probes: 2, established: ['the dot is erased on a dead end'] };
  const next = _mergeProbeState(prev, 'P7', ['S goes in the top-left interior cell']);
  assert.strictEqual(next.principle_id, 'P7');
  assert.strictEqual(next.probes, 1);
  assert.deepStrictEqual(next.established, ['S goes in the top-left interior cell']);
  // Counter-example: carrying P4's claims into P7 would suppress legitimate FIRST
  // questions on P7 — the fix for over-probing turning into under-probing.
});

test('classification failed (declared null) but a principle is stored: count still rises', () => {
  const prev = { principle_id: 'P4', probes: 1, established: ['a'] };
  const next = _mergeProbeState(prev, null, []);
  assert.strictEqual(next.principle_id, 'P4');
  assert.strictEqual(next.probes, 2);
  assert.deepStrictEqual(next.established, ['a']);
  // Wrong in the SAFE direction on purpose: a missing classification makes the cap
  // arrive sooner, never later.
});

test('classification failed and nothing stored: returns null, never an empty object', () => {
  assert.strictEqual(_mergeProbeState(null, null, []), null);
  assert.strictEqual(_mergeProbeState({}, null, []), null);
  // Counter-example: returning {} would be written to probe_state and then read as
  // "a fresh principle was declared", resetting the count every turn — unlimited
  // probing, made invisible. Called out in migration 076's AUDIT note.
});

test('claims are de-duplicated case-insensitively across turns', () => {
  const prev = { principle_id: 'P4', probes: 1, established: ['The dot is erased'] };
  const next = _mergeProbeState(prev, 'P4', ['the dot is erased  ', 'and it returns false']);
  assert.deepStrictEqual(next.established, ['The dot is erased', 'and it returns false']);
  // Counter-example: without dedupe the classifier re-listing a standing claim each
  // turn would fill the cap-8 window with one repeated clause and evict the rest.
});

test('the claim list is capped, dropping the oldest', () => {
  const prev = { principle_id: 'P4', probes: 1, established: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'] };
  const next = _mergeProbeState(prev, 'P4', ['c9']);
  assert.strictEqual(next.established.length, 8);
  assert.strictEqual(next.established[7], 'c9');
  assert.strictEqual(next.established[0], 'c2');
  // Counter-example: unbounded growth would inflate every subsequent turn's context
  // on a long principle and bury the rule the list exists to serve.
});

test('a malformed established field never throws and never poisons the record', () => {
  for (const bad of [undefined, null, 'a string', 42, {}]) {
    const next = _mergeProbeState(null, 'P1', bad);
    assert.deepStrictEqual(next.established, [], `failed on ${JSON.stringify(bad)}`);
  }
  const withJunk = _mergeProbeState(null, 'P1', ['  ', null, undefined, 'real claim', '']);
  assert.deepStrictEqual(withJunk.established, ['real claim']);
  // The classifier is a model; its output is untrusted input like any other.
});

test('a turn where the learner produced nothing still counts as a probe', () => {
  const prev = { principle_id: 'P4', probes: 1, established: ['a'] };
  const next = _mergeProbeState(prev, 'P4', []);
  assert.strictEqual(next.probes, 2);
  assert.deepStrictEqual(next.established, ['a']);
  // An "I don't know" is a probe spent. Not counting it would let a run of blanks
  // burn the principle without ever reaching the cap.
});

test('updated_at is always stamped', () => {
  const next = _mergeProbeState(null, 'P1', []);
  assert.ok(!Number.isNaN(Date.parse(next.updated_at)));
});
