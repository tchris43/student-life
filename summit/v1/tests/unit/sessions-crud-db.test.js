// db.js owner-filter tests for session rename/delete (2026-05-28).
//
// Pins the cross-user data boundary: deleteMySession / renameMySession MUST
// scope their DELETE/UPDATE by BOTH session_id AND user_id. Dropping the
// user_id filter = any user mutates any session (OWASP A01). Mirrors the
// projects-db.test.js fake-Supabase-client harness.
//
// TDD: written before the helpers existed (red), then implemented (green).
// Origin: Taylor 2026-05-28.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// Fake Supabase client recording every chained filter — copied from
// projects-db.test.js so the harness stays consistent.
function makeClient(handlers = {}) {
  const calls = [];
  function from(table) {
    const ctx = { table, op: 'select', mutated: false, args: null, filters: [], orders: [], limitN: null };
    function resolve() {
      calls.push(ctx);
      const handler = handlers[`${table}.${ctx.op}`];
      if (handler) return handler(ctx);
      return { data: null, error: null, count: 0 };
    }
    const builder = {
      _ctx: ctx,
      select(fields) { if (!ctx.mutated) ctx.op = 'select'; ctx.fields = fields; return builder; },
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
      then(onFulfilled, onRejected) { return Promise.resolve(resolve()).then(onFulfilled, onRejected); },
    };
    return builder;
  }
  return { client: { from, async rpc() { return { data: null, error: null }; } }, calls };
}

function findCall(calls, table, op) {
  return calls.find((c) => c.table === table && c.op === op);
}
function hasFilter(ctx, kind, col, val) {
  return ctx.filters.some((f) => f[0] === kind && f[1] === col && (val === undefined || f[2] === val));
}

test.afterEach(() => {
  db.__setMockClient(null);
});

// SDB1: deleteMySession scopes the DELETE by session_id AND user_id.
// CE: drop .eq('user_id', ...) → any user can delete any session.
test('SDB1: deleteMySession filters DELETE by session_id AND user_id', async () => {
  const { client, calls } = makeClient({
    'sessions.delete': () => ({ data: { session_id: 's1' }, error: null }),
  });
  db.__setMockClient(client);

  const result = await db.deleteMySession({ userId: 'u1', sessionId: 's1' });

  const del = findCall(calls, 'sessions', 'delete');
  assert.ok(del, 'sessions DELETE must fire');
  assert.ok(hasFilter(del, 'eq', 'user_id', 'u1'), 'deleteMySession MUST .eq("user_id", userId)');
  assert.ok(hasFilter(del, 'eq', 'session_id', 's1'), 'and scope to the session id');
  assert.equal(result.deleted, true);
});

// SDB2: deleteMySession returns deleted:false when no row came back
// (foreign/missing — the .select().maybeSingle() resolves to null data).
test('SDB2: deleteMySession returns deleted:false when no row', async () => {
  const { client } = makeClient({
    'sessions.delete': () => ({ data: null, error: null }),
  });
  db.__setMockClient(client);

  const result = await db.deleteMySession({ userId: 'u1', sessionId: 'nope' });
  assert.equal(result.deleted, false);
});

// SDB3: renameMySession scopes the UPDATE by session_id AND user_id + sets title.
// CE: drop .eq('user_id', ...) → cross-user rename.
test('SDB3: renameMySession filters UPDATE by session_id AND user_id, sets title', async () => {
  const { client, calls } = makeClient({
    'sessions.update': () => ({ data: { session_id: 's1' }, error: null }),
  });
  db.__setMockClient(client);

  const result = await db.renameMySession({ userId: 'u1', sessionId: 's1', title: 'New name' });

  const upd = findCall(calls, 'sessions', 'update');
  assert.ok(upd, 'sessions UPDATE must fire');
  assert.deepEqual(upd.args, { title: 'New name' }, 'sets the title column only');
  assert.ok(hasFilter(upd, 'eq', 'user_id', 'u1'), 'renameMySession MUST .eq("user_id", userId)');
  assert.ok(hasFilter(upd, 'eq', 'session_id', 's1'), 'and scope to the session id');
  assert.equal(result.updated, true);
});

// SDB4: renameMySession returns updated:false when no row matched.
test('SDB4: renameMySession returns updated:false when no row', async () => {
  const { client } = makeClient({
    'sessions.update': () => ({ data: null, error: null }),
  });
  db.__setMockClient(client);

  const result = await db.renameMySession({ userId: 'u1', sessionId: 'x', title: 'Y' });
  assert.equal(result.updated, false);
});

// ---------------------------------------------------------------------------
// Deletion path (2026-08-26). The privacy policy promises deletion on request;
// these pin that the button honouring it removes what it claims to remove, and
// that it cannot be turned into a way to erase somebody else's rows.
// ---------------------------------------------------------------------------

// SDB6: the three no-FK tables get purged too.
// Audited against the LIVE schema: messages / scores / learner_memories /
// fluency_node_traces CASCADE off sessions, but generation_failures,
// principle_generation and synthesis_retry_diagnostics carry a session_id with
// NO foreign key, so nothing deletes them unless deleteMySession does.
// CE: drop the SESSION_ORPHAN_TABLES loop → these three assertions go red and the
// delete button silently keeps learner-linked rows it told the learner were gone.
test('SDB6: deleteMySession purges the session_id tables that do NOT cascade', async () => {
  const { client, calls } = makeClient({
    'sessions.delete': () => ({ data: { session_id: 's1' }, error: null }),
  });
  db.__setMockClient(client);

  const result = await db.deleteMySession({ userId: 'u1', sessionId: 's1' });

  for (const table of ['generation_failures', 'principle_generation', 'synthesis_retry_diagnostics']) {
    const del = findCall(calls, table, 'delete');
    assert.ok(del, `${table} must be purged — it has no FK onto sessions`);
    assert.ok(hasFilter(del, 'eq', 'session_id', 's1'), `${table} purge must be scoped to the session`);
  }
  assert.equal(result.orphansPurged, true);
});

// SDB7: THE SECURITY ORDERING. The ownership-scoped sessions DELETE is what proves
// the session is the caller's; the orphan tables have no user_id to scope on. If a
// foreign/unknown session id comes in, NOTHING else may be touched.
// CE: move the purge loop above the `if (!data) return` early-out → this goes red,
// and anyone could erase another learner's diagnostic rows by guessing a session id.
test('SDB7: a session that is not yours purges NOTHING', async () => {
  const { client, calls } = makeClient({
    'sessions.delete': () => ({ data: null, error: null }),   // not theirs / no such row
  });
  db.__setMockClient(client);

  const result = await db.deleteMySession({ userId: 'attacker', sessionId: 'someone-elses' });

  assert.equal(result.deleted, false);
  for (const table of ['generation_failures', 'principle_generation', 'synthesis_retry_diagnostics']) {
    assert.equal(findCall(calls, table, 'delete'), undefined,
      `${table} must NOT be touched when the ownership check found no row`);
  }
});

// SDB8: a failed purge does not fail the delete, and does not claim it succeeded.
// The session row is already irreversibly gone by then, so throwing would tell the
// learner "it failed" about something that did not.
// CE: make the purge error throw → this goes red.
test('SDB8: a purge failure still reports the session deleted, with orphansPurged false', async () => {
  const { client } = makeClient({
    'sessions.delete': () => ({ data: { session_id: 's1' }, error: null }),
    'generation_failures.delete': () => ({ data: null, error: { message: 'pg down' } }),
  });
  db.__setMockClient(client);

  const result = await db.deleteMySession({ userId: 'u1', sessionId: 's1' });
  assert.equal(result.deleted, true, 'the session itself is gone — say so');
  assert.equal(result.orphansPurged, false, 'but never claim the rest was cleaned');
});
