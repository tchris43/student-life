// Unit tests for the Why Summit free-taste entitlement db helpers (migration 032):
// getWhySummitEntitlement / claimFreeSession / consumeFreeSession / hasCompletedProbe.
//
// Strategy (mirrors probe-v2-db.test.js): a minimal fake Supabase client supporting
// the chains these helpers use (rpc + from().select().eq()...maybeSingle()/.limit()),
// injected via db.__setMockClient. No live DB — the SQL-level guarantees (the
// ON CONFLICT claim, the in_progress consume guard) get an integration test once
// migration 032 is applied.
//
// Run: node --test tests/unit/why-summit-entitlement.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// Minimal fake client. `from()` returns a chainable+thenable builder that records
// its .eq() filters and resolves to the per-table configured result; `rpc()`
// returns the per-name configured value (or a function of the params).
function buildFakeClient({
  rpc = {},
  claimRow = null,
  claimError = null,
  sessionsRows = [],
  sessionsError = null,
} = {}) {
  const calls = { rpcs: [], selects: [] };
  const client = {
    async rpc(name, params) {
      calls.rpcs.push({ name, params });
      const r = rpc[name];
      return typeof r === 'function' ? r(params) : (r || { data: null, error: null });
    },
    from(table) {
      const ctx = { table, where: {} };
      calls.selects.push(ctx);
      const builder = {
        select() { return builder; },
        eq(col, val) { ctx.where[col] = val; return builder; },
        // free_full_session_claims resolves via maybeSingle()
        async maybeSingle() {
          return table === 'free_full_session_claims'
            ? { data: claimRow, error: claimError }
            : { data: null, error: null };
        },
        // sessions resolves via limit()
        limit() {
          return Promise.resolve(
            table === 'sessions'
              ? { data: sessionsError ? null : sessionsRows, error: sessionsError }
              : { data: [], error: null },
          );
        },
      };
      return builder;
    },
    __calls: calls,
  };
  return client;
}

test.afterEach(() => db.__setMockClient(null));

// ---- getWhySummitEntitlement ----------------------------------------------

test('getWhySummitEntitlement: no row → available', async () => {
  db.__setMockClient(buildFakeClient({ claimRow: null }));
  const ent = await db.getWhySummitEntitlement('u1');
  // Counter-example: fails if the helper treats a missing row as anything but 'available'.
  assert.deepEqual(ent, { status: 'available', sessionId: null, consumedAt: null });
});

test('getWhySummitEntitlement: in_progress row maps snake_case → camelCase', async () => {
  db.__setMockClient(buildFakeClient({
    claimRow: { status: 'in_progress', session_id: 's-123', consumed_at: null },
  }));
  const ent = await db.getWhySummitEntitlement('u1');
  // Counter-example: fails if the helper forgets to map session_id → sessionId.
  assert.deepEqual(ent, { status: 'in_progress', sessionId: 's-123', consumedAt: null });
});

test('getWhySummitEntitlement: query error → null (cannot determine)', async () => {
  db.__setMockClient(buildFakeClient({ claimError: { message: 'boom' } }));
  const ent = await db.getWhySummitEntitlement('u1');
  // Counter-example: fails if the helper swallows the error and returns 'available',
  // which would wrongly hand out a free taste on a transient DB error.
  assert.equal(ent, null);
});

test('getWhySummitEntitlement: filters on the user_id', async () => {
  const client = buildFakeClient({ claimRow: null });
  db.__setMockClient(client);
  await db.getWhySummitEntitlement('u-filter');
  assert.equal(client.__calls.selects[0].where.user_id, 'u-filter');
});

// ---- claimFreeSession ------------------------------------------------------

test('claimFreeSession: rpc true → true, passes both params', async () => {
  const client = buildFakeClient({ rpc: { atomic_claim_free_session: { data: true, error: null } } });
  db.__setMockClient(client);
  const won = await db.claimFreeSession('u1', 's-123');
  assert.equal(won, true);
  assert.deepEqual(client.__calls.rpcs[0], {
    name: 'atomic_claim_free_session',
    params: { p_user_id: 'u1', p_session_id: 's-123' },
  });
});

test('claimFreeSession: rpc false → false (already claimed/consumed)', async () => {
  db.__setMockClient(buildFakeClient({ rpc: { atomic_claim_free_session: { data: false, error: null } } }));
  // Counter-example: fails if the helper maps a falsy rpc result to true.
  assert.equal(await db.claimFreeSession('u1', 's-123'), false);
});

test('claimFreeSession: rpc error → throws', async () => {
  db.__setMockClient(buildFakeClient({ rpc: { atomic_claim_free_session: { data: null, error: { message: 'boom' } } } }));
  await assert.rejects(() => db.claimFreeSession('u1', 's-123'), /claimFreeSession failed/);
});

test('claimFreeSession: missing sessionId → false, no rpc', async () => {
  const client = buildFakeClient({ rpc: { atomic_claim_free_session: { data: true, error: null } } });
  db.__setMockClient(client);
  assert.equal(await db.claimFreeSession('u1', ''), false);
  assert.equal(client.__calls.rpcs.length, 0);
});

// ---- consumeFreeSession ----------------------------------------------------

test('consumeFreeSession: rpc true → true', async () => {
  const client = buildFakeClient({ rpc: { consume_free_session: { data: true, error: null } } });
  db.__setMockClient(client);
  assert.equal(await db.consumeFreeSession('u1'), true);
  assert.deepEqual(client.__calls.rpcs[0], { name: 'consume_free_session', params: { p_user_id: 'u1' } });
});

test('consumeFreeSession: rpc false → false (idempotent no-op, already consumed)', async () => {
  db.__setMockClient(buildFakeClient({ rpc: { consume_free_session: { data: false, error: null } } }));
  // Counter-example: fails if the helper claims success on a no-op consume.
  assert.equal(await db.consumeFreeSession('u1'), false);
});

test('consumeFreeSession: rpc error → throws', async () => {
  db.__setMockClient(buildFakeClient({ rpc: { consume_free_session: { data: null, error: { message: 'boom' } } } }));
  await assert.rejects(() => db.consumeFreeSession('u1'), /consumeFreeSession failed/);
});

// ---- hasCompletedProbe -----------------------------------------------------

test('hasCompletedProbe: a completed probe row → true, filters phase+completion', async () => {
  const client = buildFakeClient({ sessionsRows: [{ session_id: 'p-1' }] });
  db.__setMockClient(client);
  assert.equal(await db.hasCompletedProbe('u1'), true);
  // Counter-example: fails if the helper drops the probe_completion='complete' filter
  // (which would count an in-flight probe_v2_report session as "completed").
  const w = client.__calls.selects[0].where;
  assert.equal(w.user_id, 'u1');
  assert.equal(w.phase, 'probe_v2_report');
  assert.equal(w.probe_completion, 'complete');
});

test('hasCompletedProbe: no rows → false', async () => {
  db.__setMockClient(buildFakeClient({ sessionsRows: [] }));
  assert.equal(await db.hasCompletedProbe('u1'), false);
});

test('hasCompletedProbe: query error → false (fail-safe: route to probe)', async () => {
  db.__setMockClient(buildFakeClient({ sessionsError: { message: 'boom' } }));
  // Counter-example: fails if the helper throws or returns true on error, which would
  // either crash the start endpoint or wrongly let a probe-less user in.
  assert.equal(await db.hasCompletedProbe('u1'), false);
});
