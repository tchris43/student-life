// @covers X7
//
// SYMPTOM: while a school's own AI is down, every attempt to carve a learner's project
// fails — and each failure spends one of the project's lifetime attempts
// (MAX_TOTAL_ATTEMPTS). Enough outage retries and the project reads
// 'failed_exhausted' forever: the learner is locked out by an outage that was never
// about their material (ruling #33: a failure the retry ladder wasn't designed for
// gets its own cap; ruling #122).
//
// WHAT THIS PINS:
//   1. a school-AI outage on the carve fails with reason 'school_ai_unavailable'
//      (not the generic 'model_failed'), is NOT auto-retried, lands a failed status,
//      and gives its attempt back (refundAttempt)
//   2. deriveDecomposeState: a 'school_ai_unavailable' failure is always retryable,
//      even past MAX_TOTAL_ATTEMPTS — never 'failed_exhausted'
//   3. db.setProjectDecomposeStatus honors refundAttempt (attempts - 1, never below 0)
//
// COUNTER-EXAMPLE: classify the outage as 'model_failed' (it would count and exhaust),
// or drop the refund.
//
// Run: node --test tests/verify/school-outage-locks-project.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  runProjectDecomposeWithRetry, deriveDecomposeState, MAX_TOTAL_ATTEMPTS,
} = require('../../lib/decompose-runner.js');
const masterSchema = require('../../lib/master-gameplan-schema.js');
const { SchoolAiUnavailableError } = require('../../lib/school-ai.js');
const db = require('../../db.js');

const silent = { log() {}, error() {}, warn() {} };

function makeDeps() {
  const writes = [];
  let calls = 0;
  const deps = {
    decomposeSplitEnabled: true,
    DECOMPOSE_SOURCE_TOOL_SCHEMA: { type: 'object', properties: {} },
    validateDecomposePayload: masterSchema.validateDecomposePayload,
    db: {
      async getProjectDecomposedSource() { return null; },
      async getProjectDecomposition() { return null; },
      async getProjectSourceText() { return 'SOURCE TEXT'; },
      async getProject() { return { scopeDescription: 'a scope' }; },
      async listProjectSourceFiles() { return [{ filename: 'source.md' }]; },
      async listProjectMemories() { return null; },
      async setProjectDecomposeOutput() { return { updated: true }; },
      async setProjectDecomposeStatus(projectId, payload) { writes.push(payload); return { updated: true }; },
    },
    async callModelWithTool() {
      calls += 1;
      throw new SchoolAiUnavailableError({ schoolId: 's', vendor: 'anthropic', reason: 'vendor_error', vendorStatus: 529 });
    },
  };
  return { deps, writes, calls: () => calls };
}

test('1. a school-AI outage fails once, by its own reason, and refunds its attempt', async () => {
  const { deps, writes, calls } = makeDeps();
  const r = await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: silent, maxAttempts: 3, sleep: async () => {},
  });
  assert.equal(r.reason, 'school_ai_unavailable');
  assert.equal(calls(), 1, 'no auto-retry against a school that is down');
  const failed = writes.filter((w) => w.status === 'failed');
  assert.equal(failed.length, 1);
  assert.equal(failed[0].reason, 'school_ai_unavailable');
  assert.equal(failed[0].refundAttempt, true, 'the outage gives its attempt back');
});

test('2. a school-AI outage is always retryable — never exhausted', () => {
  const s = deriveDecomposeState(
    { status: 'failed', reason: 'school_ai_unavailable', attempts: MAX_TOTAL_ATTEMPTS + 3 },
    { hasSource: true, hasMasterGameplan: false },
  );
  assert.equal(s.state, 'failed_retryable');
  assert.equal(s.canRetry, true);
});

test('3. setProjectDecomposeStatus refundAttempt takes one attempt back, never below zero', async () => {
  const updates = [];
  let current = 4;
  const chain = {
    select: () => chain, eq: () => chain,
    maybeSingle: async () => ({ data: { decompose_attempts: current }, error: null }),
    update: (fields) => { updates.push(fields); return { eq: () => Promise.resolve({ error: null }) }; },
  };
  db.__setMockClient({ from: () => chain });
  try {
    await db.setProjectDecomposeStatus('p1', { status: 'failed', reason: 'school_ai_unavailable', refundAttempt: true });
    current = 0;
    await db.setProjectDecomposeStatus('p1', { status: 'failed', reason: 'school_ai_unavailable', refundAttempt: true });
  } finally { db.__setMockClient(null); }
  assert.equal(updates[0].decompose_attempts, 3);
  assert.equal(updates[1].decompose_attempts, 0);
});
