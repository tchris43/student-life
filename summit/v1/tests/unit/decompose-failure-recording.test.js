// A professor's carve that fails must leave a row behind.
//
// THE GAP THIS CLOSES. `lib/generation-failures.js` + migration 083 have been wired
// into the learner-facing probe turn since 3ccbfd5 (2026-08-28) — but NOT into
// runDecomposeJob, the background carve that runs when a professor uploads. That
// path logged to console and set payload_status='failed', and console is gone by the
// time anyone asks. So the one screen a professor sees fail during the pilot —
// "decomposing…" turning into "failed" — was the one with nothing in the database.
//
// It matters more here than on a chat turn. A learner re-sends and recovers; a
// professor cannot re-send, gets no error text, and the material is terminal.
//
// THREE FAILURE POINTS, all covered:
//   1. a decompose ATTEMPT throws (one row per attempt — a slow retry loop and a
//      hang look identical from outside, and the attempt number is what separates
//      them),
//   2. all attempts are exhausted,
//   3. the carve succeeded but the PERSIST threw.
//
// SEAM: runDecomposeJob takes its collaborators through `opts.io`, defaulting to the
// real modules. Added before the recording code, per the testability rule — without
// it this behavior could only be tested by booting a server and breaking Anthropic.
//
// Run: node --test tests/unit/decompose-failure-recording.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { runDecomposeJob } = require('../../server.js');

function fakeIo({ decomposeFails = 0, persistThrows = false } = {}) {
  const rows = [];
  let calls = 0;
  return {
    rows,
    io: {
      db: {
        insertGenerationFailure: async (r) => { rows.push(r); return true; },
        markProbeMaterialFailed: async () => true,
        setProbePayload: async () => { if (persistThrows) throw new Error('persist exploded'); return true; },
        publishProbeMaterial: async () => true,
      },
      probeV2: {
        runDecomposer: async () => {
          calls += 1;
          if (calls <= decomposeFails) throw Object.assign(new Error(`carve failed ${calls}`), { status: 529 });
          return { principle_hierarchy: [], seeds: [], depth_target: 'd' };
        },
        deriveGapfinderTargetAreas: () => null,
      },
      conceptTagger: { tagAndApply: async () => 0 },
    },
  };
}

const OPTS = (io) => ({ io, decomposerDeps: { callModelWithTool: null, systemPrompt: '', validatePayload: () => true } });

test('a failed decompose attempt is written down, with its attempt number', async () => {
  const f = fakeIo({ decomposeFails: 1 });
  await runDecomposeJob('mat-1', 'user-1', 'source text', OPTS(f.io));
  assert.ok(f.rows.length >= 1, 'the failed attempt must produce a row');
  const r = f.rows[0];
  assert.equal(r.agent, 'decomposer');
  assert.equal(r.endpoint, 'probe-v2-configure');
  assert.equal(r.attempt, 1, 'the attempt number is what separates a retry loop from a hang');
  assert.equal(r.statusCode, 529, "the provider's own status survives");
  assert.ok(String(r.errorMessage).includes('carve failed 1'));
  assert.equal(r.meta && r.meta.materialId, 'mat-1', 'the row must name the material a professor can be asked about');
});

test('a carve that recovers on a retry still leaves the first failure on the record', async () => {
  const f = fakeIo({ decomposeFails: 1 });
  await runDecomposeJob('mat-2', 'user-1', 'source', OPTS(f.io));
  // Exactly one row: attempt 1 failed, attempt 2 succeeded. A recovered carve is
  // invisible today, which is why a material that took three passes and one that
  // took one look identical afterwards.
  assert.equal(f.rows.length, 1);
});

test('every exhausted attempt is written down, not just the last', async () => {
  const f = fakeIo({ decomposeFails: 99 });
  await runDecomposeJob('mat-3', 'user-1', 'source', OPTS(f.io));
  assert.ok(f.rows.length >= 3, `expected one row per attempt, got ${f.rows.length}`);
  assert.deepEqual(f.rows.map((r) => r.attempt).slice(0, 3), [1, 2, 3]);
});

test('a persist failure after a GOOD carve is recorded as a persist failure', async () => {
  const f = fakeIo({ persistThrows: true });
  await runDecomposeJob('mat-4', 'user-1', 'source', OPTS(f.io));
  assert.equal(f.rows.length, 1);
  assert.equal(f.rows[0].phase, 'persist', 'a lost carve is not the same incident as a failed one');
  assert.ok(String(f.rows[0].errorMessage).includes('persist exploded'));
});

test('a clean carve writes nothing', async () => {
  const f = fakeIo();
  await runDecomposeJob('mat-5', 'user-1', 'source', OPTS(f.io));
  assert.equal(f.rows.length, 0, 'the failure table must not fill up with successes');
});

test('recording can never break the carve', async () => {
  // The recorder runs on a path that is already failing. If it throws, one failed
  // material becomes an unhandled rejection in the web process.
  const f = fakeIo({ decomposeFails: 1 });
  f.io.db.insertGenerationFailure = async () => { throw new Error('the failure table is itself down'); };
  await assert.doesNotReject(() => runDecomposeJob('mat-6', 'user-1', 'source', OPTS(f.io)));
});
