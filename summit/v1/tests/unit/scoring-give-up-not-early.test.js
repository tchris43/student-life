// The input that breaks the scoring give-up (ruling #176): a session with recovery
// budget LEFT that is only waiting out the five-minute spacing between attempts.
// _claimRecoverySlot refuses it too, so a fix that read "refused → scoring_failed"
// would tell a student their score is lost while a recovery is still coming.
//
// Counter-examples: in engine.js readResult, change `claimIsDead && _recoverySpent(...)`
// to `claimIsDead` and the second poll goes red; drop the `now - prior.lastAt` window
// from _recoverySpent and the poll right after recovery 2 goes red.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const engine = require('../../lib/probe/engine.js');

const SESSION = '22222222-2222-4222-8222-222222222222';

async function poll(deps) {
  let body = null;
  const res = { status() { return this; }, json(b) { body = b; return this; } };
  await engine.readResult({ user_id: 'u', params: { sessionId: SESSION } }, res, deps);
  return body;
}

test('one recovery used, inside the spacing window: still waiting, never "couldn\'t finish"', async () => {
  engine._resetRecoveryLedger();
  let t = Date.now();
  let fired = 0;
  const deps = {
    now: () => t,
    isValidSessionId: () => true,
    getProbeResult: async () => ({ userId: 'u', phase: engine.PHASES.SCORING, scoringStartedAt: null, shareMode: 'none' }),
    retriggerScoring: async () => { fired += 1; },
  };
  assert.strictEqual((await poll(deps)).status, 'results_delayed');   // recovery 1 fires
  assert.strictEqual(fired, 1);
  t += 60 * 1000;                                                       // 1 min later: spacing blocks recovery 2
  assert.strictEqual((await poll(deps)).status, 'results_delayed');
  assert.strictEqual(fired, 1);
  t += engine.STALE_SCORING_MS;                                         // spacing passed: recovery 2 fires
  assert.strictEqual((await poll(deps)).status, 'results_delayed');
  assert.strictEqual(fired, 2);
  assert.strictEqual((await poll(deps)).status, 'results_delayed');     // last attempt may still be starting
  t += engine.STALE_SCORING_MS;                                         // its window has passed
  assert.strictEqual((await poll(deps)).status, 'scoring_failed');      // only now is it spent
});

test('rescore refuses a session that is not spent', async () => {
  engine._resetRecoveryLedger();
  let code = null;
  const res = { status(c) { code = c; return this; }, json() { return this; } };
  await engine.rescore({ user_id: 'u', params: { sessionId: SESSION } }, res, {
    isValidSessionId: () => true,
    getProbeResult: async () => ({ userId: 'u', phase: engine.PHASES.SCORING, scoringStartedAt: null }),
  });
  assert.strictEqual(code, 409);
});
