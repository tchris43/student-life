// Characterization tests for db.js projects + learner-memory helpers
// (migrations 012/013, shipped 2026-05-27/28). These pin LOAD-BEARING
// behavior of the projects feature:
//   - ownership filters (.eq('user_id', ...)) — the cross-user data boundary
//   - updateProject field whitelist — protects A2's master_gameplan
//   - recordMemory 4000-char cap + project/global scoping + consent coercion
//   - getMostRecentScoreGaps normalization (array / string / null)
//   - listProjectMemories scope logic (global / project / all)
//
// These are CHARACTERIZATION tests: the code already shipped and works, so
// there's no red-first phase. Each test documents the counter-example — the
// exact code change that would make it fail. If a test pins nothing
// (no plausible counter-example), it doesn't belong here.
//
// Strategy mirrors db-paywall.test.js: a fake Supabase client recording every
// chained call, injected via db.__setMockClient. The fake builder is a
// thenable so `await query` works (db.js awaits several query builders
// directly, e.g. listProjectMemories / getProjectSourceText / countClosedSessions).
//
// Origin: Taylor 2026-05-28 — retroactive coverage for the projects sprint.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// ---------------------------------------------------------------
// Fake Supabase client.
//
// Every chained method (eq/is/or/in/order/limit) records into ctx.filters /
// ctx.orders so tests can assert WHICH filters a helper applied — that's how
// the ownership-filter specs (D1-D6) and scope specs (D13) verify the load-
// bearing .eq('user_id', ...) / .is / .or calls actually happened.
//
// Terminal resolution is configurable per `${table}.${op}` key. The builder
// resolves via .single() / .maybeSingle() AND via .then() (await query),
// covering both call shapes db.js uses. Each resolved call is pushed to
// `calls` for post-hoc assertions.
// ---------------------------------------------------------------
function makeClient(handlers = {}) {
  const calls = []; // each: { table, op, args, fields, selectOpts, filters, orders, limitN }

  function from(table) {
    const ctx = {
      table,
      op: 'select',
      mutated: false,
      args: null,
      fields: null,
      selectOpts: null,
      filters: [], // [['eq','user_id','u1'], ['is','project_id',null], ['or','...'], ['in','session_id',[...]]]
      orders: [],
      limitN: null,
    };

    function resolve() {
      calls.push(ctx);
      const key = `${table}.${ctx.op}`;
      const handler = handlers[key];
      if (handler) return handler(ctx);
      return { data: null, error: null, count: 0 };
    }

    const builder = {
      _ctx: ctx,
      select(fields, opts) {
        if (!ctx.mutated) ctx.op = 'select';
        ctx.fields = fields;
        if (opts) ctx.selectOpts = opts;
        return builder;
      },
      insert(args) { ctx.op = 'insert'; ctx.mutated = true; ctx.args = args; return builder; },
      update(args) { ctx.op = 'update'; ctx.mutated = true; ctx.args = args; return builder; },
      delete() { ctx.op = 'delete'; ctx.mutated = true; return builder; },
      eq(col, val) { ctx.filters.push(['eq', col, val]); return builder; },
      is(col, val) { ctx.filters.push(['is', col, val]); return builder; },
      or(expr) { ctx.filters.push(['or', expr]); return builder; },
      in(col, vals) { ctx.filters.push(['in', col, vals]); return builder; },
      order(col, opts) { ctx.orders.push([col, opts]); return builder; },
      limit(n) { ctx.limitN = n; return builder; },
      single() { return Promise.resolve(resolve()); },
      maybeSingle() { return Promise.resolve(resolve()); },
      // Thenable: `await query` resolves here (used by listProjectMemories,
      // getProjectSourceText, countClosedSessions, listProjects sub-query).
      then(onFulfilled, onRejected) {
        return Promise.resolve(resolve()).then(onFulfilled, onRejected);
      },
    };
    return builder;
  }

  return { client: { from, async rpc() { return { data: null, error: null }; } }, calls };
}

// Finds the recorded call for a given table+op. Asserts exactly one match
// unless `which` index given — keeps the filter assertions unambiguous.
function findCall(calls, table, op) {
  return calls.find((c) => c.table === table && c.op === op);
}
function hasFilter(ctx, kind, col, val) {
  return ctx.filters.some(
    (f) => f[0] === kind && f[1] === col && (val === undefined || f[2] === val),
  );
}

test.afterEach(() => {
  db.__setMockClient(null);
});

// Silence expected console noise from helpers that log-and-return on error.
function muteConsole(fn) {
  const origErr = console.error;
  const origWarn = console.warn;
  console.error = () => {};
  console.warn = () => {};
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      console.error = origErr;
      console.warn = origWarn;
    });
}

// =================================================================
// TIER 1 — ownership filters (silent regression = cross-user leak)
// =================================================================

// D1: getProject scopes the projects query by .eq('user_id', userId).
// CE: drop .eq('user_id', userId) → returns another user's project.
test('D1: getProject filters the projects query by user_id', async () => {
  const { client, calls } = makeClient({
    'projects.select': (ctx) => {
      // Only resolve the top-level project lookup with a row; sub-queries
      // (files/sessions) resolve via their own handlers (default = null).
      assert.ok(hasFilter(ctx, 'eq', 'id', 'p1'), 'must filter by id');
      return { data: { id: 'p1', name: 'P', scope_description: null, master_gameplan: null, created_at: 't' }, error: null };
    },
    'project_source_files.select': () => ({ data: [], error: null }),
    'sessions.select': () => ({ data: [], error: null }),
  });
  db.__setMockClient(client);

  await db.getProject('u1', 'p1');

  const projSelect = findCall(calls, 'projects', 'select');
  assert.ok(projSelect, 'projects table must be queried');
  assert.ok(
    hasFilter(projSelect, 'eq', 'user_id', 'u1'),
    'getProject MUST apply .eq("user_id", userId) — the ownership boundary',
  );
});

// D2: getProject returns null when the project row is null (unowned/missing)
// and does NOT fall through to query source files / sessions.
// CE: returning a partial object or throwing on null → leaks/errors.
test('D2: getProject returns null on no row, short-circuits sub-queries', async () => {
  const { client, calls } = makeClient({
    'projects.select': () => ({ data: null, error: null }),
  });
  db.__setMockClient(client);

  const result = await db.getProject('u1', 'p-missing');

  assert.equal(result, null);
  assert.equal(findCall(calls, 'project_source_files', 'select'), undefined,
    'must NOT query source files when project not found/owned');
  assert.equal(findCall(calls, 'sessions', 'select'), undefined,
    'must NOT query sessions when project not found/owned');
});

// D3: updateProject scopes the UPDATE by .eq('user_id', userId).
// CE: drop it → a user could edit another user's project.
test('D3: updateProject filters the UPDATE by user_id', async () => {
  const { client, calls } = makeClient({
    'projects.update': () => ({ data: { id: 'p1' }, error: null }),
  });
  db.__setMockClient(client);

  await db.updateProject({ userId: 'u1', projectId: 'p1', fields: { name: 'New' } });

  const upd = findCall(calls, 'projects', 'update');
  assert.ok(upd, 'projects UPDATE must fire');
  assert.ok(hasFilter(upd, 'eq', 'user_id', 'u1'),
    'updateProject MUST apply .eq("user_id", userId)');
  assert.ok(hasFilter(upd, 'eq', 'id', 'p1'), 'and scope to the project id');
});

// D4: deleteProject scopes the DELETE by .eq('user_id', userId).
// CE: drop it → a user could delete another user's project.
test('D4: deleteProject filters the DELETE by user_id', async () => {
  const { client, calls } = makeClient({
    'projects.delete': () => ({ data: { id: 'p1' }, error: null }),
  });
  db.__setMockClient(client);

  await db.deleteProject({ userId: 'u1', projectId: 'p1' });

  const del = findCall(calls, 'projects', 'delete');
  assert.ok(del, 'projects DELETE must fire');
  assert.ok(hasFilter(del, 'eq', 'user_id', 'u1'),
    'deleteProject MUST apply .eq("user_id", userId)');
  assert.ok(hasFilter(del, 'eq', 'id', 'p1'), 'and scope to the project id');
});

// D5: listProjects filters by .eq('user_id', userId).
// CE: drop it → lists every user's projects.
test('D5: listProjects filters the projects query by user_id', async () => {
  const { client, calls } = makeClient({
    'projects.select': () => ({ data: [{ id: 'p1', name: 'P', scope_description: null, master_gameplan: null, created_at: 't' }], error: null }),
    'sessions.select': () => ({ data: [], error: null }),
  });
  db.__setMockClient(client);

  await db.listProjects('u1');

  const projSelect = findCall(calls, 'projects', 'select');
  assert.ok(projSelect);
  assert.ok(hasFilter(projSelect, 'eq', 'user_id', 'u1'),
    'listProjects MUST apply .eq("user_id", userId)');
});

// D6: listProjectMemories filters by .eq('user_id', userId).
// CE: drop it → returns other users' memories into this user's context.
test('D6: listProjectMemories filters by user_id', async () => {
  const { client, calls } = makeClient({
    'learner_memories.select': () => ({ data: [], error: null }),
  });
  db.__setMockClient(client);

  await db.listProjectMemories({ userId: 'u1', scope: 'global' });

  const sel = findCall(calls, 'learner_memories', 'select');
  assert.ok(sel);
  assert.ok(hasFilter(sel, 'eq', 'user_id', 'u1'),
    'listProjectMemories MUST apply .eq("user_id", userId)');
});

// =================================================================
// TIER 1 — correctness (whitelist / caps / normalization)
// =================================================================

// D7: updateProject whitelist. Even when the caller passes master_gameplan /
// user_id / created_at in `fields`, the UPDATE args contain ONLY name +
// scope_description. master_gameplan is owned by Agent 2 (setProjectMasterGameplan).
// CE: whitelist removed → a user overwrites A2's gameplan via PATCH. HIGH-IMPACT.
test('D7: updateProject never writes master_gameplan/user_id/created_at', async () => {
  const { client, calls } = makeClient({
    'projects.update': () => ({ data: { id: 'p1' }, error: null }),
  });
  db.__setMockClient(client);

  await db.updateProject({
    userId: 'u1',
    projectId: 'p1',
    fields: {
      name: 'New name',
      scopeDescription: 'New scope',
      master_gameplan: { hacked: true }, // must be dropped
      user_id: 'someone-else',           // must be dropped
      created_at: '1999-01-01',          // must be dropped
    },
  });

  const upd = findCall(calls, 'projects', 'update');
  assert.deepEqual(
    Object.keys(upd.args).sort(),
    ['name', 'scope_description'],
    'UPDATE args must be exactly {name, scope_description} — no gameplan/user_id/created_at',
  );
  assert.equal(upd.args.name, 'New name');
  assert.equal(upd.args.scope_description, 'New scope');
});

// D8: updateProject returns {updated:false, reason:'no_mutable_fields'} when no
// allowed fields present, and issues NO update.
// CE: issuing an empty UPDATE, or returning updated:true on a no-op.
test('D8: updateProject no-ops when no mutable fields', async () => {
  const { client, calls } = makeClient({
    'projects.update': () => ({ data: { id: 'p1' }, error: null }),
  });
  db.__setMockClient(client);

  const result = await db.updateProject({
    userId: 'u1',
    projectId: 'p1',
    fields: { master_gameplan: { hacked: true } }, // not whitelisted
  });

  assert.deepEqual(result, { updated: false, reason: 'no_mutable_fields' });
  assert.equal(findCall(calls, 'projects', 'update'), undefined,
    'must NOT issue an UPDATE when there are no mutable fields');
});

// D9: recordMemory throws when memory_text exceeds the 4000-char hard cap,
// BEFORE any insert. Defense-in-depth against A4 dumping transcript junk.
// CE: remove the cap → persists multi-KB junk into learner_memories.
test('D9: recordMemory rejects >4000-char text before insert', async () => {
  const { client, calls } = makeClient({
    'learner_memories.insert': () => ({ data: { id: 'm1', created_at: 't' }, error: null }),
  });
  db.__setMockClient(client);

  await assert.rejects(
    () => db.recordMemory({
      userId: 'u1',
      projectId: 'p1',
      sessionId: 's1',
      memoryText: 'x'.repeat(4001),
      consent: true,
    }),
    /4000-char hard cap/,
  );
  assert.equal(findCall(calls, 'learner_memories', 'insert'), undefined,
    'must reject before any insert');
});

// D10: recordMemory writes project_id=null for a global memory (projectId
// falsy) and the projectId when set. The null vs id determines memory SCOPE.
// CE: wrong default → a project memory leaks into global scope (read by every
// future session) or vice-versa.
test('D10: recordMemory scopes project_id (null=global vs set=project)', async () => {
  const seen = [];
  const { client } = makeClient({
    'learner_memories.insert': (ctx) => {
      seen.push(ctx.args);
      return { data: { id: 'm1', created_at: 't' }, error: null };
    },
  });
  db.__setMockClient(client);

  await db.recordMemory({ userId: 'u1', projectId: null, sessionId: 's1', memoryText: 'global', consent: true });
  await db.recordMemory({ userId: 'u1', projectId: 'p9', sessionId: 's1', memoryText: 'scoped', consent: true });

  assert.equal(seen[0].project_id, null, 'falsy projectId → project_id NULL (global)');
  assert.equal(seen[1].project_id, 'p9', 'set projectId → project_id = that id (project-scoped)');
});

// D11: recordMemory coerces consent to a boolean (consent: !!consent), not a
// hardcoded true. The consent flag is the downstream research-read signal.
// CE: hardcoding true → mislabels a non-consenting memory as shareable.
test('D11: recordMemory records consent as coerced boolean, not hardcoded', async () => {
  const seen = [];
  const { client } = makeClient({
    'learner_memories.insert': (ctx) => {
      seen.push(ctx.args);
      return { data: { id: 'm1', created_at: 't' }, error: null };
    },
  });
  db.__setMockClient(client);

  await db.recordMemory({ userId: 'u1', projectId: 'p1', sessionId: 's1', memoryText: 'a', consent: false });
  await db.recordMemory({ userId: 'u1', projectId: 'p1', sessionId: 's1', memoryText: 'b', consent: undefined });
  await db.recordMemory({ userId: 'u1', projectId: 'p1', sessionId: 's1', memoryText: 'c', consent: 1 });

  assert.equal(seen[0].consent, false, 'consent:false → false');
  assert.equal(seen[1].consent, false, 'consent:undefined → false (not hardcoded true)');
  assert.equal(seen[2].consent, true, 'consent:1 → coerced true');
});

// D12: getMostRecentScoreGaps normalizes the gaps field into an array.
// A4's score.gaps is a single string per SCORING_TOOL_SCHEMA, but the gameplan
// schema's gaps_from_previous expects string[]. Three cases:
//   array → passthrough · non-empty string → [string] · null/empty → []
// CE: returning a raw string where A2 expects an array breaks gaps_from_previous.
test('D12: getMostRecentScoreGaps normalizes gaps (array/string/empty)', async () => {
  async function gapsFor(scoreGapsValue) {
    const { client } = makeClient({
      'sessions.select': () => ({ data: [{ session_id: 's1' }], error: null }),
      'scores.select': () => ({ data: { score: { gaps: scoreGapsValue } }, error: null }),
    });
    db.__setMockClient(client);
    const out = await db.getMostRecentScoreGaps('p1');
    db.__setMockClient(null);
    return out;
  }

  assert.deepEqual(await gapsFor(['a', 'b']), ['a', 'b'], 'array → passthrough');
  assert.deepEqual(await gapsFor('one gap'), ['one gap'], 'non-empty string → [string]');
  assert.deepEqual(await gapsFor('   '), [], 'whitespace-only string → []');
  assert.deepEqual(await gapsFor(null), [], 'null → []');
  assert.deepEqual(await gapsFor(undefined), [], 'undefined → []');
});

// D13: listProjectMemories scope logic. The scope arg decides which project_id
// filter is applied — load-bearing because the wrong filter leaks another
// project's memories into this session's context.
//   global               → .is('project_id', null)
//   project (+projectId) → .eq('project_id', projectId)
//   all (+projectId)     → .or('project_id.eq.<id>,project_id.is.null')
//   all (no projectId)   → globals only (.is('project_id', null))
//   project (no projectId) → returns [] WITHOUT querying (+ warns)
test('D13a: scope=global → .is(project_id, null)', async () => {
  const { client, calls } = makeClient({ 'learner_memories.select': () => ({ data: [], error: null }) });
  db.__setMockClient(client);
  await db.listProjectMemories({ userId: 'u1', scope: 'global' });
  const sel = findCall(calls, 'learner_memories', 'select');
  assert.ok(hasFilter(sel, 'is', 'project_id', null), 'global scope must filter project_id IS NULL');
});

test('D13b: scope=project with projectId → .eq(project_id, id)', async () => {
  const { client, calls } = makeClient({ 'learner_memories.select': () => ({ data: [], error: null }) });
  db.__setMockClient(client);
  await db.listProjectMemories({ userId: 'u1', projectId: 'p7', scope: 'project' });
  const sel = findCall(calls, 'learner_memories', 'select');
  assert.ok(hasFilter(sel, 'eq', 'project_id', 'p7'), 'project scope must filter project_id = id');
});

test('D13c: scope=all with projectId → .or(eq id OR is null)', async () => {
  const { client, calls } = makeClient({ 'learner_memories.select': () => ({ data: [], error: null }) });
  db.__setMockClient(client);
  await db.listProjectMemories({ userId: 'u1', projectId: 'p7', scope: 'all' });
  const sel = findCall(calls, 'learner_memories', 'select');
  const orFilter = sel.filters.find((f) => f[0] === 'or');
  assert.ok(orFilter, 'all+projectId must use .or(...)');
  assert.equal(orFilter[1], 'project_id.eq.p7,project_id.is.null',
    'must union THIS project AND globals — not all projects');
});

test('D13d: scope=all without projectId → globals only', async () => {
  const { client, calls } = makeClient({ 'learner_memories.select': () => ({ data: [], error: null }) });
  db.__setMockClient(client);
  await db.listProjectMemories({ userId: 'u1', scope: 'all' });
  const sel = findCall(calls, 'learner_memories', 'select');
  assert.ok(hasFilter(sel, 'is', 'project_id', null),
    'all without projectId falls back to globals only');
  assert.equal(sel.filters.some((f) => f[0] === 'or'), false, 'must NOT use .or fallback');
});

test('D13e: scope=project without projectId → [] without querying', async () => {
  const { client, calls } = await muteConsole(async () => {
    const c = makeClient({ 'learner_memories.select': () => ({ data: [{ id: 'leak' }], error: null }) });
    db.__setMockClient(c.client);
    const out = await db.listProjectMemories({ userId: 'u1', scope: 'project' });
    assert.deepEqual(out, [], 'project scope with no projectId must return [] (not query all rows)');
    return c;
  });
  assert.equal(findCall(calls, 'learner_memories', 'select'), undefined,
    'must NOT issue a query when project scope has no projectId');
});

// D13f — CONTRACT TEST on the listProjectMemories → consumer seam (2026-07-29).
// listProjectMemories maps raw snake_case rows to camelCase; EVERY consumer reads
// `memoryText`. extractProbeFindings read `memory_text` instead, so the probe →
// Architect gap-map handoff returned null on every real call from 2026-07-21 to
// 2026-07-29 — silent, 100% reproducible, invisible to unit tests because their
// fixtures were hand-written in the raw shape.
//
// This test runs the REAL listProjectMemories and feeds its REAL output straight
// into the REAL extractProbeFindings — no hand-written fixture in between — so the
// two sides can never drift again without going red.
//
// Counter-examples (either side alone makes this fail):
//   - db.js stops mapping memory_text → memoryText (or renames the key)
//   - extractProbeFindings goes back to reading m.memory_text only
// Honest floor: this pins the ONE seam the probe handoff needs. It does not cover
// a consumer that reads the rows through some other path.
test('D13f: listProjectMemories output feeds extractProbeFindings (no field-name drift)', async () => {
  const firstSessionProbe = require('../../lib/first-session-probe.js');
  const { client } = makeClient({
    'learner_memories.select': () => ({
      data: [
        { id: 'm1', project_id: 'p7', session_id: 's1', memory_text: 'unrelated note', consent: true, created_at: '2026-07-28' },
        { id: 'm2', project_id: 'p7', session_id: 's2', memory_text: 'Probe diagnostic findings:\nBacktracking is shaky.', consent: true, created_at: '2026-07-28' },
      ],
      error: null,
    }),
  });
  db.__setMockClient(client);

  const mems = await db.listProjectMemories({ userId: 'u1', projectId: 'p7', scope: 'project' });

  // The mapped shape itself — camelCase is the contract every consumer reads.
  assert.ok(Object.prototype.hasOwnProperty.call(mems[0], 'memoryText'),
    'listProjectMemories MUST expose memoryText (camelCase) — consumers read that key');

  const findings = firstSessionProbe.extractProbeFindings(mems);
  assert.ok(findings && findings.includes('Backtracking is shaky.'),
    'the probe memory must survive the db → extractProbeFindings seam (the Architect gap map)');
  assert.equal(findings.includes('unrelated note'), false,
    'only prefixed probe memories cross the seam');
});

// =================================================================
// D14 — student copies inherit the template's probe link (migration 040, §2.6)
// A course probe is taken on a COPY; the copy must point at the professor's
// authoritative probe_material_id (never decompose its own).
// =================================================================
function studentCopyClient(template) {
  return makeClient({
    // 1st projects.select = find-existing-copy (no is_template filter) → none.
    // 2nd projects.select = load-template (filters is_template=true) → template.
    'projects.select': (ctx) => {
      const isTemplateLoad = ctx.filters.some((f) => f[0] === 'eq' && f[1] === 'is_template' && f[2] === true);
      return isTemplateLoad ? { data: template, error: null } : { data: null, error: null };
    },
    'projects.insert': () => ({ data: { id: 'copy1' }, error: null }),
    'project_source_files.select': () => ({ data: [], error: null }),
  });
}

// D14a: a template WITH a probe → the copy inherits opt-in + the SAME material id.
// CE: dropping probe_material_id from the insert → copy decomposes its own / has no
// probe → anti-gaming broken or course probe missing.
test('D14a: student copy inherits template probe_opt_in + probe_material_id (the prof answer key)', async () => {
  const template = {
    id: 't1', name: 'T', scope_description: 's', item_type: 'project',
    master_gameplan: null, course_id: 'c1', is_template: true,
    probe_opt_in: true, probe_material_id: 'mat-prof',
  };
  const { client, calls } = studentCopyClient(template);
  db.__setMockClient(client);

  const r = await db.getOrCreateStudentCopy({ userId: 'stu1', templateProjectId: 't1' });
  assert.deepEqual(r, { copyId: 'copy1', created: true });

  const insert = findCall(calls, 'projects', 'insert');
  assert.equal(insert.args.probe_opt_in, true, 'copy must inherit the template opt-in');
  assert.equal(insert.args.probe_material_id, 'mat-prof', 'copy must point at the prof material, not its own');
  assert.equal(insert.args.is_template, false);
  assert.equal(insert.args.template_project_id, 't1');
});

// D14b: a template with NO probe → the copy inherits false/null (no hardcoding).
// CE: hardcoding probe_opt_in=true → a no-probe course item gates every student copy.
test('D14b: student copy of a no-probe template inherits probe_opt_in=false, material null', async () => {
  const template = {
    id: 't2', name: 'T2', scope_description: 's', item_type: 'standalone',
    master_gameplan: null, course_id: 'c1', is_template: true,
    probe_opt_in: false, probe_material_id: null,
  };
  const { client, calls } = studentCopyClient(template);
  db.__setMockClient(client);

  await db.getOrCreateStudentCopy({ userId: 'stu1', templateProjectId: 't2' });
  const insert = findCall(calls, 'projects', 'insert');
  assert.equal(insert.args.probe_opt_in, false);
  assert.equal(insert.args.probe_material_id, null);
});
