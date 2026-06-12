// Unit tests for the Probe v2 scoring trigger — the idempotent end_probe → Scorer
// core (plan §2.4). Pure dependency-injected logic: no DB, no Anthropic.
//
// Maps to spec acceptance criteria (Session / Scorer / Failure):
//   - any combination of end_probe/finish → Scorer runs EXACTLY ONCE (idempotent)
//   - >5 exchanges → Scorer runs; ≤5 → incomplete, no Scorer
//   - firewall: student_report + prof_report persisted to SEPARATE fields
//   - Scorer fails after 2 retries → results_delayed (never a dead error)
//
// Run: node --test tests/unit/probe-v2-scoring.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { runScoringTrigger } = require('../../lib/probe-v2.js');

// Build a deps object of mock fns that record what was called. Each test
// overrides only what it cares about (default = happy path: claimed, 8
// exchanges, Scorer returns two reports).
function makeDeps(overrides = {}) {
  const calls = { runScorer: 0, persistReports: [], setIncomplete: 0, markResultsDelayed: 0, beginScoringArgs: [] };
  const deps = Object.assign(
    {
      beginScoring: async () => true,
      countExchanges: async () => 8,
      getTranscript: async () => [{ role: 'user', content: 'a' }],
      getPayload: async () => ({ seeds: [] }),
      runScorer: async () => ({ student_report: { s: 1 }, prof_report: { p: 1 } }),
      persistReports: async (sessionId, reports) => { calls.persistReports.push({ sessionId, reports }); },
      setIncomplete: async () => { calls.setIncomplete += 1; },
      markResultsDelayed: async () => { calls.markResultsDelayed += 1; },
    },
    overrides,
  );
  // Wrap beginScoring to capture its args (assert userId is threaded through).
  const innerBegin = deps.beginScoring;
  deps.beginScoring = async (...a) => { calls.beginScoringArgs.push(a); return innerBegin(...a); };
  // Wrap runScorer so every test counts invocations (incl. overridden ones).
  const inner = deps.runScorer;
  deps.runScorer = async (...a) => { calls.runScorer += 1; return inner(...a); };
  return { deps, calls };
}

const ARGS = { sessionId: 's1', userId: 'u1', endId: 'e1' };

test('idempotent: already scoring → Scorer NOT called', async () => {
  const { deps, calls } = makeDeps({ beginScoring: async () => false });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(calls.runScorer, 0);
  assert.equal(r.scored, false);
  assert.equal(r.reason, 'already_scoring');
});

test('>5 exchanges → Scorer runs exactly once, reports persisted to SEPARATE fields', async () => {
  const { deps, calls } = makeDeps({ countExchanges: async () => 6 });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(r.scored, true);
  assert.equal(calls.runScorer, 1);
  assert.equal(calls.persistReports.length, 1);
  const { reports } = calls.persistReports[0];
  // FIREWALL: two distinct keys, each carrying only its audience's report.
  assert.deepEqual(reports.student, { s: 1 });
  assert.deepEqual(reports.prof, { p: 1 });
});

test('≤5 exchanges → incomplete, Scorer NOT called, NO claim taken', async () => {
  const { deps, calls } = makeDeps({ countExchanges: async () => 5 });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(calls.runScorer, 0);
  assert.equal(calls.setIncomplete, 1);
  assert.equal(r.scored, false);
  assert.equal(r.reason, 'incomplete');
  // Count-before-claim: a thin session never claims scoring.
  assert.equal(calls.beginScoringArgs.length, 0);
});

test('count fails → no claim taken, Scorer not called (session stays active for retry)', async () => {
  const { deps, calls } = makeDeps({ countExchanges: async () => { throw new Error('db down'); } });
  await assert.rejects(() => runScoringTrigger(deps, ARGS), /db down/);
  assert.equal(calls.beginScoringArgs.length, 0); // never claimed → session stays active
  assert.equal(calls.runScorer, 0);
});

test('no payload (decomp error / unpublished) → no claim, no Scorer, stays active', async () => {
  // A missing payload is a STRUCTURAL error (material unpublished/deleted), not
  // transient — so payload is fetched BEFORE the claim. No claim, no Scorer (no
  // ungrounded judgment), session left active to retry once the config is fixed.
  const { deps, calls } = makeDeps({ getPayload: async () => null });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(r.scored, false);
  assert.equal(r.reason, 'no_payload');
  assert.equal(calls.beginScoringArgs.length, 0); // never claimed
  assert.equal(calls.runScorer, 0); // never scored against a null ground truth
});

test('Scorer fails after 2 retries → results_delayed (3 attempts, no dead error)', async () => {
  const { deps, calls } = makeDeps({
    runScorer: async () => { throw new Error('overloaded'); },
  });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(r.scored, false);
  assert.equal(r.reason, 'results_delayed');
  assert.equal(calls.markResultsDelayed, 1);
  assert.equal(calls.runScorer, 3); // initial + 2 retries
  assert.equal(calls.persistReports.length, 0); // never persisted on failure
});

test('Scorer fails once then succeeds → scored (retry recovers)', async () => {
  let n = 0;
  const { deps, calls } = makeDeps({
    runScorer: async () => {
      n += 1;
      if (n === 1) throw new Error('transient');
      return { student_report: { s: 1 }, prof_report: { p: 1 } };
    },
  });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(r.scored, true);
  assert.equal(calls.runScorer, 2);
  assert.equal(calls.persistReports.length, 1);
});

test('ownership: userId is threaded into the claim; non-owner → Scorer NOT called', async () => {
  // The claim is scoped by userId — the user-scoped atomic_begin_scoring RPC
  // enforces ownership at the data layer (defense-in-depth behind the 404).
  const { deps: ownerDeps, calls: ownerCalls } = makeDeps();
  await runScoringTrigger(ownerDeps, ARGS);
  assert.deepEqual(ownerCalls.beginScoringArgs[0], ['s1', 'u1', 'e1']);

  // A non-owner's claim flips zero rows → claimed=false → nothing scored.
  const { deps, calls } = makeDeps({ beginScoring: async () => false });
  const r = await runScoringTrigger(deps, { sessionId: 's1', userId: 'attacker', endId: 'e1' });
  assert.equal(calls.runScorer, 0);
  assert.equal(r.scored, false);
});
