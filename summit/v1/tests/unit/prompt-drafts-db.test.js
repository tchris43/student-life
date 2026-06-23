// Durable dev-prompt drafts (migration 035) — db helper + cookie-gate tests.
//
// Two boundaries pinned here:
//   1. db.upsertDraft / getAllDrafts / deleteDraft hit prompt_drafts with the
//      right op + filters, and upsertDraft PROPAGATES a DB error (so the save
//      endpoint can 500 instead of silently losing Scott's edit).
//   2. browserOptedIntoDrafts() — the per-browser cookie gate that decides
//      whether a saved draft is served to THIS request. The anchored token
//      match is the load-bearing bit: a forged-looking neighbor cookie or an
//      opt-out value must NOT be read as opted-in.
//
// Characterization-style for the db helpers (code already written): each test
// passes against current code AND names the counter-example that would break it.
// Origin: Taylor 2026-06-23.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const server = require('../../server.js');

// Minimal fake Supabase client recording chained ops — mirrors the
// sessions-crud-db.test.js harness, plus .upsert().
function makeClient(handlers = {}) {
  const calls = [];
  function from(table) {
    const ctx = { table, op: 'select', args: null, opts: null, filters: [], fields: null };
    function resolve() {
      calls.push(ctx);
      const handler = handlers[`${table}.${ctx.op}`];
      if (handler) return handler(ctx);
      return { data: null, error: null };
    }
    const builder = {
      _ctx: ctx,
      select(fields) { ctx.op = 'select'; ctx.fields = fields; return builder; },
      upsert(args, opts) { ctx.op = 'upsert'; ctx.args = args; ctx.opts = opts; return builder; },
      insert(args) { ctx.op = 'insert'; ctx.args = args; return builder; },
      update(args) { ctx.op = 'update'; ctx.args = args; return builder; },
      delete() { ctx.op = 'delete'; return builder; },
      eq(col, val) { ctx.filters.push(['eq', col, val]); return builder; },
      then(onF, onR) { return Promise.resolve(resolve()).then(onF, onR); },
    };
    return builder;
  }
  return { client: { from, async rpc() { return { data: null, error: null }; } }, calls };
}
const findCall = (calls, table, op) => calls.find((c) => c.table === table && c.op === op);

test.afterEach(() => { db.__setMockClient(null); });

// ── db helpers ──────────────────────────────────────────────────────────────

// PD1: upsertDraft writes prompt_drafts with onConflict:'agent'.
// CE: drop { onConflict:'agent' } → a second save of the same agent throws a
//     PK conflict instead of overwriting.
test('PD1: upsertDraft upserts prompt_drafts on agent', async () => {
  const { client, calls } = makeClient({ 'prompt_drafts.upsert': () => ({ error: null }) });
  db.__setMockClient(client);

  await db.upsertDraft('agent1', 'hello draft');

  const up = findCall(calls, 'prompt_drafts', 'upsert');
  assert.ok(up, 'must upsert prompt_drafts');
  assert.equal(up.args.agent, 'agent1');
  assert.equal(up.args.content, 'hello draft');
  assert.equal(up.opts && up.opts.onConflict, 'agent', 'must upsert ON CONFLICT agent');
});

// PD2: upsertDraft PROPAGATES a DB error (so POST /api/prompt returns 500).
// CE: swallow the error → the editor reports success while nothing persisted.
test('PD2: upsertDraft throws on DB error', async () => {
  const { client } = makeClient({ 'prompt_drafts.upsert': () => ({ error: { message: 'boom' } }) });
  db.__setMockClient(client);
  await assert.rejects(() => db.upsertDraft('agent1', 'x'), /upsertDraft: boom/);
});

// PD3: getAllDrafts selects agent+content and maps rows for the boot cache.
// CE: select the wrong columns → cache rehydrate loads nothing usable.
test('PD3: getAllDrafts returns mapped rows', async () => {
  const rows = [{ agent: 'agent1', content: 'a' }, { agent: 'agent2', content: 'b' }];
  const { client, calls } = makeClient({ 'prompt_drafts.select': () => ({ data: rows, error: null }) });
  db.__setMockClient(client);

  const out = await db.getAllDrafts();
  assert.deepEqual(out, rows);
  assert.match(findCall(calls, 'prompt_drafts', 'select').fields, /agent/);
});

// PD4: getAllDrafts fails SAFE — DB error → [] (cache empty → everyone gets live).
// CE: throw instead → boot crashes on a transient DB blip.
test('PD4: getAllDrafts returns [] on DB error (safe degrade)', async () => {
  const { client } = makeClient({ 'prompt_drafts.select': () => ({ data: null, error: { message: 'down' } }) });
  db.__setMockClient(client);
  assert.deepEqual(await db.getAllDrafts(), []);
});

// (No "no client → []" test: the deploy-gate env has real Supabase creds, so
// __setMockClient(null) lets getClient() lazily re-init a LIVE client and the
// call would hit the real DB — a live-API test, which must stay out of the gate.
// The !client guard is trivial plumbing mirrored across db.js; not worth the
// env-manipulation a hermetic version would require.)

// PD6: deleteDraft deletes prompt_drafts scoped to the agent.
// CE: drop .eq('agent', ...) → clearing one agent wipes every draft.
test('PD6: deleteDraft deletes scoped to agent', async () => {
  const { client, calls } = makeClient({ 'prompt_drafts.delete': () => ({ error: null }) });
  db.__setMockClient(client);

  await db.deleteDraft('agent3');
  const del = findCall(calls, 'prompt_drafts', 'delete');
  assert.ok(del, 'must delete prompt_drafts');
  assert.ok(del.filters.some((f) => f[0] === 'eq' && f[1] === 'agent' && f[2] === 'agent3'),
    'deleteDraft MUST .eq("agent", agent)');
});

// ── cookie gate ───────────────────────────────────────────────────────────────
const optedIn = (cookie) => server.browserOptedIntoDrafts({ headers: cookie === null ? {} : { cookie } });

// CG1: the opt-in cookie present → true (alone, leading, middle, trailing).
test('CG1: opted in when summit_draft_optin=1 is present', () => {
  assert.equal(optedIn('summit_draft_optin=1'), true);
  assert.equal(optedIn('summit_draft_optin=1; other=x'), true);
  assert.equal(optedIn('a=1; summit_draft_optin=1; b=2'), true);
  assert.equal(optedIn('a=1; summit_draft_optin=1'), true);
});

// CG2: NOT opted in — missing, opt-out value, or no cookie header at all.
test('CG2: not opted in when absent or value is not 1', () => {
  assert.equal(optedIn(null), false);
  assert.equal(optedIn(''), false);
  assert.equal(optedIn('other=x'), false);
  assert.equal(optedIn('summit_draft_optin=0'), false);
  assert.equal(optedIn('summit_draft_optin='), false);
});

// CG3: a neighbor cookie name must NOT false-match (anchored token).
// CE: drop the (?:^|;\s*) / (?:;|$) anchors → summit_draft_optin_x=1 reads as
//     opted-in, leaking drafts to browsers that never opted in.
test('CG3: neighbor cookie name does not false-match', () => {
  assert.equal(optedIn('summit_draft_optin_x=1'), false);
  assert.equal(optedIn('xsummit_draft_optin=1'), false);
  assert.equal(optedIn('not_summit_draft_optin=1'), false);
});
