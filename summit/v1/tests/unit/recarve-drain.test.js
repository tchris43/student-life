// Tests for lib/recarve-drain.js — emptying the re-carve parking lot (#276 item 6).
//
// The property that matters most is that EVERY REQUEST LEAVES. A parked request
// nobody consumes is the same failure as no request at all, with extra bookkeeping —
// the session refused to repair the element set in place on the promise that
// something upstream would.
//
// The second property is that a drain can never make the carve worse. It writes the
// decomposition only when a graft actually succeeded, and scoped-recarve validates
// every graft before returning it.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { drainPendingRecarves, MAX_PER_DRAIN } = require('../../lib/recarve-drain.js');
const { MAX_ATTEMPTS, TOOL_NAME } = require('../../lib/scoped-recarve.js');

const DECOMP = [
  { unit_id: 'u1', label: 'one', depends_on: [], leaves: [] },
  { unit_id: 'u2', label: 'two', depends_on: ['u1'], leaves: [] },
];

function req(unitId, attempts = 0) {
  return { unitId, kind: 'boundary_miscut', missing: `the set for ${unitId}`, why: 'w', attempts };
}

// A db double that records what the drain decided.
function fakeDb(pending, opts = {}) {
  const state = { pending: pending.slice(), decomposition: DECOMP.slice(), links: [], writes: 0 };
  return {
    state,
    getPendingRecarveRequests: async () => state.pending,
    setPendingRecarveRequests: async (_p, kept) => { state.pending = kept; return true; },
    getProjectDecomposition: async () => (opts.noDecomp ? [] : state.decomposition),
    getProjectDecompositionLinks: async () => state.links,
    updateProjectDecomposition: async (_p, { decomposition, links }) => {
      if (opts.storeThrows) throw new Error('store down');
      state.decomposition = decomposition;
      state.links = links;
      state.writes += 1;
      return { updated: true };
    },
  };
}

const quiet = () => ({ log() {}, warn() {}, error() {} });
// AWAITS fn. The sync version used elsewhere restores the env in `finally`, which
// runs the moment fn returns its promise — fine for a function that reads the flag
// before its first await, and wrong here: the drain awaits the DB before it ever
// reaches the flag check, so the variable was already gone by then. That is what
// made seven of these fail while the code was correct.
const env = async (patch, fn) => {
  const saved = { ...process.env };
  Object.assign(process.env, patch);
  try { return await fn(); } finally {
    for (const k of Object.keys(patch)) delete process.env[k];
    Object.assign(process.env, saved);
  }
};

// Stand-in for Scott's scoped-recall addendum so the model path is reachable.
async function withPrompt(fn) {
  const p = path.join(__dirname, '..', '..', 'prompts', 'agent_master_decomposer_scoped_recall.md');
  const existed = fs.existsSync(p);
  if (!existed) fs.writeFileSync(p, '# test stand-in\n');
  try { return await fn(); } finally { if (!existed) fs.unlinkSync(p); }
}

const okUnit = (id) => ({
  content: [{
    type: 'tool_use',
    name: TOOL_NAME,
    input: {
      status: 'ok',
      unit: { unit_id: id, label: id, depends_on: ['u1'] },
    },
  }],
});

// --- every request leaves ------------------------------------------------------------

test('a met request is grafted and removed from the parking lot', async () => {
  const db = fakeDb([req('u1')]);
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db, callModelWithTool: async () => okUnit('u_new') },
    { projectId: 'p', logger: quiet() },
  )));
  assert.strictEqual(r.met, 1);
  assert.strictEqual(r.remaining, 0, 'the request left');
  assert.strictEqual(db.state.writes, 1, 'the carve was written once');
  assert.ok(db.state.decomposition.some((u) => u.unit_id === 'u_new'), 'the node landed');
});

test('an out-of-scope request is removed and NOT retried', async () => {
  // Terminal by design: the source does not teach it, and asking again cannot make
  // the material appear. Counter-example: keeping it parked, which re-asks forever.
  const db = fakeDb([req('u1')]);
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    {
      db,
      callModelWithTool: async () => ({
        content: [{ type: 'tool_use', name: TOOL_NAME, input: { status: 'out_of_scope', out_of_scope_note: 'not here' } }],
      }),
    },
    { projectId: 'p', logger: quiet() },
  )));
  assert.strictEqual(r.outOfScope, 1);
  assert.strictEqual(r.remaining, 0);
  assert.strictEqual(db.state.writes, 0, 'nothing grafted, nothing written');
});

test('an exhausted request stops being retried', async () => {
  // Counter-example: re-parking it with its attempts reset, which spends real model
  // calls forever to reach the same answer.
  const db = fakeDb([req('u1', MAX_ATTEMPTS - 1)]);
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db, callModelWithTool: async () => { throw new Error('boom'); } },
    { projectId: 'p', logger: quiet() },
  )));
  assert.strictEqual(r.unmet, 1);
  assert.strictEqual(r.remaining, 0, 'the exhausted request left');
});

test('an unmet request spends its WHOLE budget in one drain and leaves', async () => {
  // Not what this test originally asserted, and the difference is a real design fact
  // worth writing down: requestScopedRecarve retries internally up to MAX_ATTEMPTS
  // within a SINGLE call. So a fresh request goes 0 -> MAX in one drain and is
  // dropped; it is never re-parked mid-budget.
  //
  // Which makes the per-request `attempts` field vestigial ON THIS PATH. It is kept
  // because it is the only thing that would stop a FUTURE caller — one that spends
  // the budget in smaller bites — from handing out a fresh 3 attempts every time.
  // The cap surviving a process restart is the property; this path just happens to
  // consume it all at once.
  const db = fakeDb([req('u1', 0)]);
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db, callModelWithTool: async () => { throw new Error('boom'); } },
    { projectId: 'p', logger: quiet() },
  )));
  assert.strictEqual(r.unmet, 1);
  assert.strictEqual(r.remaining, 0, 'budget spent, so the request leaves');
  assert.strictEqual(db.state.pending.length, 0);
});

test('a request carried in mid-budget is honored, not reset', async () => {
  // The property the attempts field actually protects: a caller that already spent
  // some of the budget must not get a fresh one. With MAX-1 already spent, exactly
  // one more attempt is made.
  let calls = 0;
  const db = fakeDb([req('u1', MAX_ATTEMPTS - 1)]);
  await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db, callModelWithTool: async () => { calls += 1; throw new Error('boom'); } },
    { projectId: 'p', logger: quiet() },
  )));
  assert.strictEqual(calls, 1, 'only the remaining attempt was spent');
});

test('a malformed parked entry is dropped rather than retried forever', async () => {
  const db = fakeDb([{ nonsense: true }, null]);
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db, callModelWithTool: async () => okUnit('u_new') },
    { projectId: 'p', logger: quiet() },
  )));
  assert.strictEqual(r.remaining, 0);
});

// --- it never makes the carve worse -----------------------------------------------------

test('nothing is written when nothing grafted', async () => {
  // Rewriting an unchanged decomposition churns the row and could clobber a
  // concurrent write with a copy read before it.
  const db = fakeDb([req('u1')]);
  await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db, callModelWithTool: async () => { throw new Error('boom'); } },
    { projectId: 'p', logger: quiet() },
  )));
  assert.strictEqual(db.state.writes, 0);
});

test('a failed store keeps EVERY request parked', async () => {
  // The graft did not persist, so the requests must not be treated as met. Counter-
  // example: clearing them anyway — the defect would be gone and the carve unfixed.
  const db = fakeDb([req('u1')], { storeThrows: true });
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db, callModelWithTool: async () => okUnit('u_new') },
    { projectId: 'p', logger: quiet() },
  )));
  assert.strictEqual(r.reason, 'store_failed');
  assert.strictEqual(r.met, 0, 'a graft that did not persist is not met');
  assert.strictEqual(db.state.pending.length, 1, 'still parked');
});

test('with no decomposition to graft into, requests are LEFT parked', async () => {
  // The carve may simply not have finished. Discarding here would lose a real report.
  const db = fakeDb([req('u1')], { noDecomp: true });
  const r = await env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db, callModelWithTool: async () => okUnit('x') },
    { projectId: 'p', logger: quiet() },
  ));
  assert.strictEqual(r.reason, 'no_decomposition');
  assert.strictEqual(r.remaining, 1);
});

test('two grafts in one drain build on each other', async () => {
  // The second must see the first's new unit, or it could mint a colliding key.
  let n = 0;
  const db = fakeDb([req('u1'), req('u2')]);
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db, callModelWithTool: async () => { n += 1; return okUnit(`u_new${n}`); } },
    { projectId: 'p', logger: quiet() },
  )));
  assert.strictEqual(r.met, 2);
  const ids = db.state.decomposition.map((u) => u.unit_id);
  assert.ok(ids.includes('u_new1') && ids.includes('u_new2'), 'both landed');
});

// --- the per-drain cap --------------------------------------------------------------------

test('only MAX_PER_DRAIN requests are worked, the rest stay parked', async () => {
  // A project with five pending defects works through them over successive drains
  // rather than spending five scoped-recall calls on a path a learner waits behind.
  let calls = 0;
  const many = ['u1', 'u2', 'u1x', 'u2x'].map((u, i) => req(`${u}${i}`));
  const db = fakeDb(many);
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db, callModelWithTool: async () => { calls += 1; return okUnit(`n${calls}`); } },
    { projectId: 'p', logger: quiet() },
  )));
  assert.strictEqual(calls, MAX_PER_DRAIN);
  assert.strictEqual(r.remaining, many.length - MAX_PER_DRAIN);
});

// --- fail-soft ------------------------------------------------------------------------------

test('the drain never throws, whatever is wrong', async () => {
  for (const deps of [undefined, null, {}, { db: {} }, { db: { getPendingRecarveRequests: async () => { throw new Error('x'); } } }]) {
    // eslint-disable-next-line no-await-in-loop
    const r = await drainPendingRecarves(deps, { projectId: 'p', logger: quiet() });
    assert.strictEqual(r.ran, false, JSON.stringify(deps));
  }
});

test('an empty parking lot is a cheap no-op', async () => {
  const db = fakeDb([]);
  const r = await env({ SCOPED_RECARVE_ENABLED: '1' }, () => drainPendingRecarves(
    { db }, { projectId: 'p', logger: quiet() },
  ));
  assert.strictEqual(r.reason, 'nothing_pending');
  assert.strictEqual(r.ran, false);
});

test('the flag is checked BEFORE any read, not after', () => {
  // This runs on every close that reported a defect. An off feature must cost
  // nothing, not one query to discover there was work it would not do.
  // Counter-example: relying on requestScopedRecarve's own flag check, which only
  // fires after the drain has already read the pending list and the decomposition.
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', 'lib', 'recarve-drain.js'), 'utf8',
  );
  const body = src.slice(src.indexOf('async function drainPendingRecarves'));
  const flagAt = body.indexOf('isScopedRecarveEnabled()');
  const readAt = body.indexOf('getPendingRecarveRequests(projectId)');
  assert.ok(flagAt > -1 && readAt > -1, 'both present');
  assert.ok(flagAt < readAt, 'the flag gate must come first');
});

test('a missing projectId is refused before any read', async () => {
  const r = await drainPendingRecarves({ db: fakeDb([req('u1')]) }, { logger: quiet() });
  assert.strictEqual(r.reason, 'no_project');
});

// --- the writer choice ----------------------------------------------------------------------

test('the drain does NOT route through setProjectDecomposeOutput', () => {
  // That helper requires non-empty prose, because it exists for a fresh carve where
  // prose and decomposition land together or neither does. A re-carve grafts into an
  // existing carve and never touches the prose — routing through it would throw on
  // every drain, or force the drain to rewrite prose it never meant to author.
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'lib', 'recarve-drain.js'), 'utf8');
  assert.ok(!/setProjectDecomposeOutput/.test(src.replace(/^\s*\/\/.*$/gm, '')),
    'must use updateProjectDecomposition');
  assert.ok(/updateProjectDecomposition/.test(src));
});
