// Contract test: a master_decomposer run takes the DIFF path, not the case path.
//
// WHY THIS EXISTS: replay-worker's executeRun is built around cases — it fetches
// replay_cases, resolves a cut point, and scores pass/fail. A decompose-diff run has
// no cases at all, so if the branch at the top of executeRun is ever removed or
// reordered, the run does not crash in an obvious place: it falls through to the case
// fetch and dies with `no active cases for agent "master_decomposer"` — a message that
// sends whoever reads it looking for a missing fixture instead of a missing branch.
// Pinning the routing is cheaper than debugging that once.

const { test } = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');

// Stub the diff module BEFORE replay-worker requires it, so the test never touches
// the network, the database or db.js's Supabase client.
let called = null;
const realResolve = Module._resolveFilename;
const realLoad = Module._load;
Module._load = function patched(request, parent, isMain) {
  if (request === './replay-decompose-diff.js') {
    return {
      executeDecomposeDiffRun: async (run) => {
        called = run;
        return { rows: 3, passed: 0, scored: 0, spent: 0.15, report: 'REPORT TEXT' };
      },
    };
  }
  return realLoad.call(this, request, parent, isMain);
};
const worker = require('../../lib/replay-worker.js');
Module._load = realLoad;
Module._resolveFilename = realResolve;

test('agent=master_decomposer routes to the decompose-diff path', async () => {
  const run = { id: 1, agent: 'master_decomposer', target: { project_id: 'p1' } };
  const out = await worker.executeRun(run, { todos: null, summit: null, anthropic: null });
  assert.ok(called, 'the diff path must have been called');
  assert.strictEqual(called.id, 1);
  assert.strictEqual(out.report, 'REPORT TEXT');
  assert.strictEqual(out.scored, 0);   // nothing here is pass/fail — see the module header
});

test('the branch fires BEFORE any case lookup — deps.todos is never touched', async () => {
  // deps.todos is null above. If the branch were moved below the case fetch this
  // would throw on `todos.from(...)` instead of returning a report.
  const run = { id: 2, agent: 'master_decomposer' };
  const out = await worker.executeRun(run, { todos: null, summit: null, anthropic: null });
  assert.strictEqual(out.report, 'REPORT TEXT');
});

test('any other agent does NOT take the diff path', async () => {
  called = null;
  const run = { id: 3, agent: 'gapfinder', case_keys: null };
  // No todos client, so this throws — the point is only that it got past the branch
  // and tried the case machinery, i.e. the branch is agent-specific and not a catch-all.
  await assert.rejects(() => worker.executeRun(run, { todos: null, summit: null, anthropic: null }));
  assert.strictEqual(called, null, 'the diff path must not have been called');
});
