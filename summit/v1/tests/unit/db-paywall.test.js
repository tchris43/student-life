// @covers M1 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for db.js paywall-adjacent functions.
//
// Covers specs 10-12 from test_debt.md (2026-05-19 batch). Strategy:
//  - Build a minimal fake Supabase client supporting the chains db.js uses
//  - Inject via db.__setMockClient (test-only export)
//  - Each test installs a per-test mock, calls the real db.js function,
//    asserts return value + recorded calls.
//
// Origin: Taylor 2026-05-20 paywall test harness.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

// ---------------------------------------------------------------
// Minimal fake Supabase client. Records every call for assertions.
// Behavior is configured by passing handlers per (table, operation) or
// per RPC name. Unspecified ops return { data: null, error: null }.
// ---------------------------------------------------------------
function buildFakeClient({ tables = {}, rpcs = {} } = {}) {
  const calls = {
    upserts: [], // { table, args, opts }
    updates: [], // { table, args, where }
    inserts: [], // { table, args }
    selects: [], // { table, fields, where }
    rpcs: [],    // { name, params }
  };

  function tableHandler(name) {
    const handlers = tables[name] || {};

    function chainable(initialOp) {
      const ctx = { op: initialOp, where: {} };
      const builder = {
        select(fields) {
          ctx.op = 'select';
          ctx.fields = fields;
          return builder;
        },
        eq(col, val) {
          ctx.where[col] = val;
          return builder;
        },
        order() { return builder; },
        limit() { return builder; },
        async maybeSingle() {
          calls.selects.push({ table: name, fields: ctx.fields, where: ctx.where });
          if (handlers.maybeSingle) return handlers.maybeSingle(ctx);
          return { data: null, error: null };
        },
        async single() {
          if (handlers.single) return handlers.single(ctx);
          return { data: null, error: null };
        },
      };

      // Update/insert/upsert paths set op then accept args.
      return builder;
    }

    return {
      select(fields) {
        const c = chainable('select');
        return c.select(fields);
      },
      insert(args) {
        calls.inserts.push({ table: name, args });
        if (handlers.insert) return handlers.insert(args);
        return Promise.resolve({ error: null });
      },
      upsert(args, opts) {
        calls.upserts.push({ table: name, args, opts });
        if (handlers.upsert) return handlers.upsert(args, opts);
        return Promise.resolve({ error: null });
      },
      update(args) {
        const ctx = { args, where: {} };
        return {
          eq(col, val) {
            ctx.where[col] = val;
            calls.updates.push({ table: name, args: ctx.args, where: ctx.where });
            if (handlers.update) return handlers.update(ctx);
            return Promise.resolve({ error: null });
          },
        };
      },
    };
  }

  const client = {
    from(name) { return tableHandler(name); },
    async rpc(name, params) {
      calls.rpcs.push({ name, params });
      if (rpcs[name]) return rpcs[name](params);
      return { data: null, error: null };
    },
  };

  return { client, calls };
}

test.afterEach(() => {
  db.__setMockClient(null);
});

// ---------------------------------------------------------------
// SPEC 10: db.recordChatExchange UPDATE branch — consent: !!consent
// is set on every UPDATE.
// Counter-example: removing the consent line from the UPDATE — sessions
// stub-inserted with consent=false would stay consent=false forever,
// losing the consent signal for research.
// ---------------------------------------------------------------
test('db spec 10: recordChatExchange UPDATE branch sets consent on every UPDATE', async () => {
  const { client, calls } = buildFakeClient({
    tables: {
      sessions: {
        // Existing row → recordChatExchange takes the UPDATE branch.
        maybeSingle: () => ({
          data: { session_id: 's1', tester_name: 'pre', message_count: 4 },
          error: null,
        }),
        update: () => ({ error: null }),
      },
      messages: {
        // The real insert now chains .select('id, role') (#378) — a fake without it
        // throws inside the fire-and-forget write and the transcript half goes untested.
        insert: () => ({ select: async () => ({ data: [{ id: 1, role: 'user' }, { id: 2, role: 'assistant' }], error: null }) }),
      },
    },
  });
  db.__setMockClient(client);

  db.recordChatExchange({
    sessionId: 's1',
    testerName: 'pre',
    consent: true, // ← the bit we're pinning
    userContent: 'hello',
    assistantContent: 'world',
    systemPromptChars: 100,
    agent: 'agent3',
  });

  // Fire-and-forget — wait one microtask cycle for the internal promise.
  await new Promise((r) => setTimeout(r, 50));

  const sessionUpdate = calls.updates.find((c) => c.table === 'sessions');
  assert.ok(sessionUpdate, 'sessions UPDATE must be called');
  assert.equal(
    sessionUpdate.args.consent,
    true,
    'UPDATE args must include consent set to !!consent',
  );
});

// ---------------------------------------------------------------
// SPEC 11: db.refundCreditAndLog — when Supabase RPC errors (DB down
// mid-call), function logs + returns false, does NOT throw.
// Counter-example: changing to throw — would cascade into the /api/chat
// catch, which already handled the original synthesis failure → double-
// error confusion.
// ---------------------------------------------------------------
test('db spec 11: refundCreditAndLog on RPC error returns false, does NOT throw', async () => {
  const { client, calls } = buildFakeClient({
    rpcs: {
      refund_credit_and_log: () => ({ data: null, error: { message: 'connection reset' } }),
    },
  });
  db.__setMockClient(client);

  // Silence the expected console.error during this test.
  const originalErr = console.error;
  console.error = () => {};

  let threw = null;
  let result;
  try {
    result = await db.refundCreditAndLog('user-1', 'session-1', 'synthesis_failed');
  } catch (err) {
    threw = err;
  } finally {
    console.error = originalErr;
  }

  assert.equal(threw, null, 'refundCreditAndLog must not throw on RPC error');
  assert.equal(result, false, 'refundCreditAndLog must return false on RPC error');
  // Sanity: RPC was actually attempted with the right reason.
  const rpcCall = calls.rpcs.find((c) => c.name === 'refund_credit_and_log');
  assert.ok(rpcCall, 'refund_credit_and_log RPC must be invoked');
  assert.equal(rpcCall.params.p_reason, 'synthesis_failed');
});

// ---------------------------------------------------------------
// SPEC 12: db.insertSessionStub idempotency — calling twice with the
// same sessionId does NOT error or overwrite (uses upsert with
// ignoreDuplicates: true).
// Counter-example: dropping ignoreDuplicates:true — a retry after
// transient network error would 500 on the second insert.
// ---------------------------------------------------------------
test('db spec 12: insertSessionStub uses upsert with ignoreDuplicates:true', async () => {
  const { client, calls } = buildFakeClient({
    tables: {
      sessions: {
        upsert: () => ({ error: null }),
      },
    },
  });
  db.__setMockClient(client);

  await db.insertSessionStub({
    sessionId: 's-idempotent',
    userId: 'u-1',
    isBypassSession: false,
  });
  await db.insertSessionStub({
    sessionId: 's-idempotent',
    userId: 'u-1',
    isBypassSession: false,
  });

  const upserts = calls.upserts.filter((c) => c.table === 'sessions');
  assert.equal(upserts.length, 2, 'both calls reach upsert');
  for (const u of upserts) {
    assert.equal(
      u.opts && u.opts.ignoreDuplicates,
      true,
      'upsert opts must include ignoreDuplicates:true',
    );
    assert.equal(u.opts.onConflict, 'session_id');
  }
});
