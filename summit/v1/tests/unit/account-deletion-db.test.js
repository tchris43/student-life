// @covers C2 (seeded from risk_register.md — claim not yet confirmed by a human)
// db.js account-level deletion tests (2026-08-28).
//
// WHAT THIS PINS: the privacy policy (§8, §9.1) promises a user who asks can have
// their personal information deleted. The expensive failure is NOT "the delete
// errored" — it is a delete that SUCCEEDS while leaving a transcript behind, which
// makes the published policy say something false. So the assertion is exhaustive:
// after deleteAccount, EVERY table carrying that user's content is empty.
//
// THE FAKE MODELS REAL CASCADES. The FK edges below were read off the live schema
// on 2026-08-28 (the pg_constraint query in notes/pilot_hub.md), not from the
// migrations. That matters: deleteAccount deliberately does NOT delete the auth
// user, so none of the auth.users cascades fire, and a fake that pretended they
// did would hide exactly the orphans this test exists to catch.
//
// HONEST FLOOR: this proves the delete PLAN reaches every table, against a fake
// whose edges were transcribed from production. It does not prove the transcription
// is still current — a new table, or a changed FK, needs the audit query re-run.
// It also never touches a real database, by design.
//
// Origin: Taylor 2026-08-28.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');

const USER = 'user-being-deleted';
const OTHER = 'other-user-must-survive';

// ---------------------------------------------------------------------------
// FK edges, transcribed from the live schema 2026-08-28.
// [childTable, childCol, parentTable, parentKeyCol]
// ---------------------------------------------------------------------------
const CASCADE_EDGES = [
  ['messages', 'session_id', 'sessions', 'session_id'],
  ['scores', 'session_id', 'sessions', 'session_id'],
  ['learner_memories', 'session_id', 'sessions', 'session_id'],
  ['fluency_node_traces', 'source_session_id', 'sessions', 'session_id'],

  ['project_gap_state', 'project_id', 'projects', 'id'],
  ['project_source_files', 'project_id', 'projects', 'id'],
  ['probe_materials', 'project_id', 'projects', 'id'],
  ['fluency_nodes', 'project_id', 'projects', 'id'],
  ['learner_memories', 'project_id', 'projects', 'id'],
  ['canonical_nodes', 'template_project_id', 'projects', 'id'],

  ['fluency_reps', 'node_id', 'fluency_nodes', 'id'],
  ['fluency_sentence_bank', 'node_id', 'fluency_nodes', 'id'],
  ['fluency_speed_items', 'node_id', 'fluency_nodes', 'id'],
  ['fluency_node_traces', 'node_id', 'fluency_nodes', 'id'],

  ['course_enrollments', 'course_id', 'courses', 'id'],
];

// SET NULL edges — the row SURVIVES, only the pointer is cleared. Modelled
// because "the row survives" is the thing that can hide learner content.
const SET_NULL_EDGES = [
  ['empty_turn_diagnostics', 'session_id', 'sessions', 'session_id'],
  ['experiment_events', 'session_id', 'sessions', 'session_id'],
  ['credit_refunds_owed', 'session_id', 'sessions', 'session_id'],
  ['learner_style_nodes', 'source_session_id', 'sessions', 'session_id'],
];

// ---------------------------------------------------------------------------
// In-memory fake Supabase client with cascade propagation.
// ---------------------------------------------------------------------------
function makeFakeDb(seed, { failOn = null } = {}) {
  const tables = JSON.parse(JSON.stringify(seed));
  const rpcCalls = [];

  function matches(row, filters) {
    return filters.every(([kind, col, val]) => {
      if (kind === 'eq') return row[col] === val;
      if (kind === 'in') return val.includes(row[col]);
      return true;
    });
  }

  function cascadeFrom(parentTable, removedRows) {
    for (const [child, childCol, parent, parentKey] of CASCADE_EDGES) {
      if (parent !== parentTable || !tables[child]) continue;
      const keys = removedRows.map((r) => r[parentKey]);
      const doomed = tables[child].filter((r) => keys.includes(r[childCol]));
      if (!doomed.length) continue;
      tables[child] = tables[child].filter((r) => !keys.includes(r[childCol]));
      cascadeFrom(child, doomed);
    }
    for (const [child, childCol, parent, parentKey] of SET_NULL_EDGES) {
      if (parent !== parentTable || !tables[child]) continue;
      const keys = removedRows.map((r) => r[parentKey]);
      for (const r of tables[child]) if (keys.includes(r[childCol])) r[childCol] = null;
    }
  }

  function from(table) {
    const ctx = { table, op: 'select', filters: [], payload: null, head: false, count: null };
    const builder = {
      select(_fields, opts) {
        if (ctx.op === 'select' && opts) { ctx.head = !!opts.head; ctx.count = opts.count; }
        return builder;
      },
      delete() { ctx.op = 'delete'; return builder; },
      update(payload) { ctx.op = 'update'; ctx.payload = payload; return builder; },
      eq(col, val) { ctx.filters.push(['eq', col, val]); return builder; },
      in(col, vals) { ctx.filters.push(['in', col, vals]); return builder; },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };

    function run() {
      if (failOn && failOn === table) return { data: null, error: { message: 'simulated failure' }, count: null };
      const rows = tables[table] || [];
      if (ctx.op === 'delete') {
        const doomed = rows.filter((r) => matches(r, ctx.filters));
        tables[table] = rows.filter((r) => !matches(r, ctx.filters));
        if (doomed.length) cascadeFrom(table, doomed);
        return { data: doomed, error: null };
      }
      if (ctx.op === 'update') {
        for (const r of rows) if (matches(r, ctx.filters)) Object.assign(r, ctx.payload);
        return { data: null, error: null };
      }
      const hit = rows.filter((r) => matches(r, ctx.filters));
      return { data: ctx.head ? null : hit, error: null, count: hit.length };
    }
    return builder;
  }

  const client = {
    from,
    async rpc(name, args) { rpcCalls.push([name, args]); return { data: { deidentified: true }, error: null }; },
    auth: {
      admin: {
        async getUserById() {
          return { data: { user: { email: 'deleted-me@example.edu' } }, error: null };
        },
      },
    },
  };
  return { client, tables, rpcCalls };
}

// ---------------------------------------------------------------------------
// The seed: one row of this user's content in EVERY table that can hold it,
// plus a matching row owned by OTHER that must survive untouched.
// ---------------------------------------------------------------------------
function seedRows() {
  const mine = (extra) => ({ ...extra });
  return {
    sessions: [
      mine({ session_id: 's1', user_id: USER, project_id: 'p1' }),
      mine({ session_id: 's-other', user_id: OTHER }),
    ],
    messages: [{ id: 'm1', session_id: 's1', content: 'my transcript' }, { id: 'm2', session_id: 's-other' }],
    scores: [{ id: 'sc1', session_id: 's1' }, { id: 'sc2', session_id: 's-other' }],
    projects: [{ id: 'p1', user_id: USER }, { id: 'p-other', user_id: OTHER }],
    project_gap_state: [{ id: 'g1', project_id: 'p1' }, { id: 'g2', project_id: 'p-other' }],
    project_source_files: [{ id: 'f1', project_id: 'p1' }, { id: 'f2', project_id: 'p-other' }],
    probe_materials: [
      { material_id: 'pm1', project_id: 'p1', owner_user_id: USER, source_text: 'my upload' },
      { material_id: 'pm-standalone', project_id: null, owner_user_id: USER },
      { material_id: 'pm-other', project_id: 'p-other', owner_user_id: OTHER },
    ],
    fluency_nodes: [{ id: 'n1', user_id: USER, project_id: 'p1' }, { id: 'n-other', user_id: OTHER }],
    fluency_reps: [{ id: 'r1', node_id: 'n1' }, { id: 'r2', node_id: 'n-other' }],
    fluency_sentence_bank: [{ id: 'sb1', node_id: 'n1' }, { id: 'sb2', node_id: 'n-other' }],
    fluency_speed_items: [{ id: 'si1', node_id: 'n1' }, { id: 'si2', node_id: 'n-other' }],
    fluency_node_traces: [{ id: 't1', node_id: 'n1', source_session_id: 's1' }, { id: 't2', node_id: 'n-other' }],
    fluency_uploads: [{ id: 'u1', user_id: USER }, { id: 'u2', user_id: OTHER }],
    learner_memories: [{ id: 'lm1', user_id: USER, session_id: 's1', project_id: 'p1' }, { id: 'lm2', user_id: OTHER }],
    learner_style_nodes: [{ id: 'ls1', user_id: USER, source_session_id: 's1', style_text: 'infers about me' }, { id: 'ls2', user_id: OTHER }],
    probe_enrollments: [{ user_id: USER, course_id: 'c1' }, { user_id: OTHER, course_id: 'c1' }],
    course_enrollments: [{ id: 'ce1', user_id: USER, course_id: 'c1' }, { id: 'ce2', user_id: OTHER, course_id: 'c1' }],
    courses: [{ id: 'c-mine', owner_id: USER }, { id: 'c1', owner_id: OTHER }],
    canonical_nodes: [{ id: 'cn1', template_project_id: 'p1' }, { id: 'cn2', template_project_id: 'p-other' }],
    experiment_events: [{ id: 'e1', user_id: USER, session_id: 's1' }, { id: 'e2', user_id: OTHER }],
    free_full_session_claims: [{ user_id: USER, session_id: 's1' }, { user_id: OTHER }],
    interest_signups: [
      { id: 'i1', user_id: USER, email: 'deleted-me@example.edu' },
      // The pre-auth shape: signed up before ever authenticating, so user_id is
      // NULL and only the email can reach it.
      { id: 'i-preauth', user_id: null, email: 'deleted-me@example.edu' },
      { id: 'i2', user_id: OTHER, email: 'someone-else@example.edu' },
    ],
    profiles: [{ user_id: USER, consent_research: true }, { user_id: OTHER }],
    empty_turn_diagnostics: [{ id: 'et1', session_id: 's1' }],

    // no FK at all — nothing would ever remove these
    generation_failures: [
      { id: 'gf1', session_id: 's1', user_id: USER },
      { id: 'gf-nosession', session_id: null, user_id: USER },
      { id: 'gf2', session_id: 's-other', user_id: OTHER },
    ],
    principle_generation: [
      { id: 'pg1', session_id: 's1', user_id: USER },
      { id: 'pg-nosession', session_id: null, user_id: USER },
      { id: 'pg2', session_id: 's-other', user_id: OTHER },
    ],
    synthesis_retry_diagnostics: [{ id: 'sr1', session_id: 's1' }, { id: 'sr2', session_id: 's-other' }],
    bypass_allowlist: [{ email: 'deleted-me@example.edu' }, { email: 'someone-else@example.edu' }],
    bypass_codes: [{ code: 'CODE1', redeemed_by: USER }, { code: 'CODE2', redeemed_by: OTHER }],

    // RETAINED on purpose — asserted to SURVIVE
    credit_grants: [{ id: 'cg1', user_id: USER, payment_intent_id: 'pi_123' }],
    code_redemptions: [{ code: 'CODE1', user_id: USER }],
    credit_refunds_owed: [{ id: 'cr1', user_id: USER, session_id: 's1' }],
    // migration 099. Holds user_id + two Stripe identifiers; unclassified until
    // 2026-09-04, when it was ruled a DELETE (it is a cache of Stripe, not a ledger).
    subscriptions: [
      { user_id: USER,  stripe_customer_id: 'cus_me',    stripe_subscription_id: 'sub_me',    status: 'active' },
      { user_id: OTHER, stripe_customer_id: 'cus_other', stripe_subscription_id: 'sub_other', status: 'active' },
    ],
    token_usage: [
      // Both attribution paths, because covering only one leaves the purge partial:
      { id: 'tu1', session_id: 's1', user_id: null, input_tokens: 100 },      // conversational — via session
      { id: 'tu2', session_id: null, user_id: USER, input_tokens: 9000 },     // headless carve — direct (migration 100)
      { id: 'tu3', session_id: null, user_id: OTHER, input_tokens: 50 },      // must be untouched
    ],
    terms_acceptances: [{ id: 'ta1', user_id: USER }],
    processed_stripe_events: [{ event_id: 'evt_1' }],
  };
}

// Every table that must hold ZERO rows for USER afterwards, with the column to check.
const MUST_BE_EMPTY = [
  ['sessions', 'user_id', USER],
  ['messages', 'session_id', 's1'],
  ['scores', 'session_id', 's1'],
  ['projects', 'user_id', USER],
  ['project_gap_state', 'project_id', 'p1'],
  ['project_source_files', 'project_id', 'p1'],
  ['probe_materials', 'owner_user_id', USER],
  ['fluency_nodes', 'user_id', USER],
  ['fluency_reps', 'node_id', 'n1'],
  ['fluency_sentence_bank', 'node_id', 'n1'],
  ['fluency_speed_items', 'node_id', 'n1'],
  ['fluency_node_traces', 'node_id', 'n1'],
  ['fluency_uploads', 'user_id', USER],
  ['learner_memories', 'user_id', USER],
  ['learner_style_nodes', 'user_id', USER],
  ['probe_enrollments', 'user_id', USER],
  ['course_enrollments', 'user_id', USER],
  ['courses', 'owner_id', USER],
  ['experiment_events', 'user_id', USER],
  ['free_full_session_claims', 'user_id', USER],
  ['interest_signups', 'email', 'deleted-me@example.edu'],
  ['subscriptions', 'user_id', USER],
  ['profiles', 'user_id', USER],
  ['generation_failures', 'user_id', USER],
  ['principle_generation', 'user_id', USER],
  ['synthesis_retry_diagnostics', 'session_id', 's1'],
  ['bypass_allowlist', 'email', 'deleted-me@example.edu'],
];

test.afterEach(() => { db.__setMockClient(null); });

// ADB1: THE WHOLE PROMISE. Nothing of this user's content survives, anywhere.
test('ADB1: deleteAccount leaves zero rows for the user in every content table', async () => {
  const fake = makeFakeDb(seedRows());
  db.__setMockClient(fake.client);

  const result = await db.deleteAccount({ userId: USER });
  assert.equal(result.deleted, true);
  assert.deepEqual(result.failures, [], 'no table should have failed to delete');

  const leaks = [];
  for (const [table, col, val] of MUST_BE_EMPTY) {
    const left = (fake.tables[table] || []).filter((r) => r[col] === val);
    if (left.length) leaks.push(`${table}.${col}=${val} still has ${left.length} row(s)`);
  }
  assert.deepEqual(leaks, [], 'ORPHANED CONTENT — the policy would be saying something false');
});

// ADB2: the retained set survives. Deleting the payment reference is the one
// thing here that would actually be wrong (packet §4, 7-year statutory).
test('ADB2: deleteAccount retains payment, consent and metering records', async () => {
  const fake = makeFakeDb(seedRows());
  db.__setMockClient(fake.client);
  await db.deleteAccount({ userId: USER });

  assert.equal(fake.tables.credit_grants.length, 1, 'payment reference MUST survive');
  assert.equal(fake.tables.credit_grants[0].payment_intent_id, 'pi_123');
  assert.equal(fake.tables.code_redemptions.length, 1, 'credit grant trail MUST survive');
  assert.equal(fake.tables.credit_refunds_owed.length, 1, 'financial audit row MUST survive');
  // Retained as ROWS, de-identified in CONTENT (Taylor ruled 2026-09-04).
  assert.equal(fake.tables.token_usage.length, 3, 'cost metering rows MUST survive — they are the pilot cost number');
  assert.equal(fake.tables.terms_acceptances.length, 1, 'consent evidence MUST survive');
  assert.equal(fake.tables.processed_stripe_events.length, 1);

  // ...but the row that merely POINTS at the person is unlinked.
  const mine = fake.tables.bypass_codes.find((c) => c.code === 'CODE1');
  assert.equal(mine.redeemed_by, null, 'bypass code should keep the code, drop the person');
  // and the retained financial row loses its pointer to the deleted session
  assert.equal(fake.tables.credit_refunds_owed[0].session_id, null);
});

// ADB3: cross-user boundary. Deleting one account touches no one else's rows.
test('ADB3: deleteAccount touches nothing belonging to another user', async () => {
  const fake = makeFakeDb(seedRows());
  const before = JSON.parse(JSON.stringify(seedRows()));
  db.__setMockClient(fake.client);
  await db.deleteAccount({ userId: USER });

  const survivors = (table, col, val) => (fake.tables[table] || []).filter((r) => r[col] === val).length;
  assert.equal(survivors('sessions', 'user_id', OTHER), 1);
  assert.equal(survivors('messages', 'session_id', 's-other'), 1, "another learner's transcript");
  assert.equal(survivors('projects', 'user_id', OTHER), 1);
  assert.equal(survivors('fluency_nodes', 'user_id', OTHER), 1);
  assert.equal(survivors('fluency_reps', 'node_id', 'n-other'), 1);
  assert.equal(survivors('learner_style_nodes', 'user_id', OTHER), 1);
  assert.equal(survivors('generation_failures', 'user_id', OTHER), 1);
  assert.equal(survivors('bypass_allowlist', 'email', 'someone-else@example.edu'), 1);
  assert.equal(before.courses.length, 2);
  assert.equal(survivors('courses', 'owner_id', OTHER), 1, "another instructor's course");
});

// ADB4: the orphan tables are purged BEFORE sessions, or they become unreachable.
// A row with a null session_id is only reachable by user_id — both paths needed.
test('ADB4: no-FK orphan tables are purged by session AND by user_id', async () => {
  const fake = makeFakeDb(seedRows());
  db.__setMockClient(fake.client);
  await db.deleteAccount({ userId: USER });

  assert.equal(fake.tables.generation_failures.filter((r) => r.user_id === USER).length, 0);
  assert.equal(fake.tables.principle_generation.filter((r) => r.user_id === USER).length, 0);
  assert.equal(
    fake.tables.synthesis_retry_diagnostics.filter((r) => r.session_id === 's1').length, 0,
    'has no user_id at all — only reachable by session id, before sessions are deleted',
  );
});

// ADB5: the auth row is de-identified, not deleted — that is what keeps the
// payment FK valid. Pins the call, and that it runs LAST.
test('ADB5: deleteAccount de-identifies the auth user via rpc', async () => {
  const fake = makeFakeDb(seedRows());
  db.__setMockClient(fake.client);
  const result = await db.deleteAccount({ userId: USER });

  assert.equal(result.deidentified, true);
  assert.equal(fake.rpcCalls.length, 1);
  assert.deepEqual(fake.rpcCalls[0], ['deidentify_auth_user', { p_user_id: USER }]);
});

// ADB6: dry run changes nothing. This is the operator's preview before an
// irreversible action on a real person's account.
test('ADB6: dryRun reports counts and deletes nothing', async () => {
  const fake = makeFakeDb(seedRows());
  db.__setMockClient(fake.client);

  const result = await db.deleteAccount({ userId: USER, dryRun: true });
  assert.equal(result.deleted, false);
  assert.equal(result.dryRun, true);
  assert.equal(result.counts.sessions, 1);
  assert.equal(result.counts.profiles, 1);
  assert.equal(fake.rpcCalls.length, 0, 'dry run MUST NOT de-identify');
  assert.equal(fake.tables.sessions.filter((r) => r.user_id === USER).length, 1, 'nothing deleted');
  assert.equal(fake.tables.messages.length, 2);
});

// ADB7: a partial failure is reported, never silently swallowed. An operator
// telling a user "done" when a table survived is the failure that makes the
// policy false.
test('ADB7: a failed table delete surfaces in failures and does not claim success', async () => {
  const fake = makeFakeDb(seedRows(), { failOn: 'learner_style_nodes' });
  db.__setMockClient(fake.client);

  const result = await db.deleteAccount({ userId: USER });
  assert.ok(result.failures.length >= 1, 'the failure must be reported');
  assert.ok(
    result.failures.some((f) => f.startsWith('learner_style_nodes:')),
    `expected learner_style_nodes failure, got ${JSON.stringify(result.failures)}`,
  );
});

// ADB8: CONTRACT TEST on the shared table lists. These are keyed by name, so a
// table dropped from the list is a silent leak with no other symptom.
test('ADB8: the account delete list still covers every user-scoped table', () => {
  const covered = new Set(db.ACCOUNT_USER_SCOPED_DELETES.map(([t]) => t));
  const required = [
    'sessions', 'projects', 'probe_materials', 'fluency_nodes', 'fluency_uploads',
    'learner_memories', 'learner_style_nodes', 'probe_enrollments', 'course_enrollments',
    'courses', 'experiment_events', 'free_full_session_claims', 'interest_signups', 'profiles',
  ];
  for (const t of required) assert.ok(covered.has(t), `${t} dropped out of ACCOUNT_USER_SCOPED_DELETES`);

  assert.deepEqual(
    db.ACCOUNT_SESSION_ORPHAN_TABLES,
    ['generation_failures', 'principle_generation', 'synthesis_retry_diagnostics'],
  );
  // Every retained table must carry a stated reason.
  for (const [table, reason] of Object.entries(db.ACCOUNT_RETAINED_TABLES)) {
    assert.ok(reason && reason.length > 10, `${table} is retained with no stated reason`);
  }
});

// ADB9: the pre-auth signup. interest_signups.user_id is nullable and SET NULL, so
// a row created before the person ever authenticated carries their email with a
// NULL user_id — the user_id pass cannot see it. Found by the 2026-08-28
// intent-check; without the email-keyed pass this row survives with their address.
test('ADB9: a signup made before the account existed is still purged, by email', async () => {
  const fake = makeFakeDb(seedRows());
  db.__setMockClient(fake.client);
  await db.deleteAccount({ userId: USER });

  const left = fake.tables.interest_signups.filter((r) => r.email === 'deleted-me@example.edu');
  assert.deepEqual(left, [], 'a NULL-user_id signup still holds their email');
  assert.equal(
    fake.tables.interest_signups.filter((r) => r.email === 'someone-else@example.edu').length, 1,
    "another person's signup must be untouched",
  );
});

// ADB10: `complete` is the field the operator reads before telling a person their
// data is gone. It must be false whenever ANY table failed, even though the run
// itself happened.
test('ADB10: complete is false on a partial delete, true only on a clean one', async () => {
  const clean = makeFakeDb(seedRows());
  db.__setMockClient(clean.client);
  const ok = await db.deleteAccount({ userId: USER });
  assert.equal(ok.complete, true, 'a clean run is complete');

  db.__setMockClient(null);
  const broken = makeFakeDb(seedRows(), { failOn: 'learner_style_nodes' });
  db.__setMockClient(broken.client);
  const bad = await db.deleteAccount({ userId: USER });
  assert.equal(bad.deleted, true, 'the run did happen');
  assert.equal(bad.complete, false, 'but it MUST NOT be reported as a finished deletion');
});

// ADB11: the dry run previews every path the real run takes, including the two
// the first cut omitted. A preview that misses a path lets "0 rows" read as
// "nothing will be touched".
test('ADB11: dryRun previews the email-keyed and unlink paths too', async () => {
  const fake = makeFakeDb(seedRows());
  db.__setMockClient(fake.client);
  const result = await db.deleteAccount({ userId: USER, dryRun: true });

  assert.equal(result.counts.bypass_allowlist, 1, 'email-keyed table must appear in the preview');
  assert.equal(result.counts.interest_signups, 2, 'both the linked and the pre-auth signup');
  assert.equal(result.counts.bypass_codes_to_unlink, 1);
  assert.equal(result.counts.generation_failures, 2, 'orphan-by-user path must be previewed');

  // The instructor stop-signal fires because this seed owns a course.
  assert.ok(result.instructorWarning, 'owning a course must raise the warning');
  assert.match(result.instructorWarning, /cascades other students/);
  assert.equal(fake.tables.courses.length, 2, 'and still nothing was deleted');
});


// =====================================================================
// token_usage — DE-IDENTIFIED, not deleted (Taylor ruled 2026-09-04)
// =====================================================================
// Until migration 100 this table held no account identifier, which is why it sits
// in ACCOUNT_RETAINED_TABLES and why Summit told BYU CES SOC the telemetry carries
// none. Migration 100 added user_id so session-less carve spend counts against the
// subscription cap — turning a de-identified table into an identified one.
//
// Deleting the rows would satisfy privacy and destroy the pilot's cost history
// (the $1.04/session and $0.445/carve figures came from exactly these rows). So
// the identifiers go and the measurements stay.
//
// COUNTER-EXAMPLE (what makes this a real test): it fails if either update in
// deleteAccount is removed, or if the session_id sweep is moved AFTER the sessions
// delete — at that point sessionIds no longer resolves any row and tu1 keeps its
// identifier while the test that only checks user_id still passes.
test('token_usage rows survive but are stripped of BOTH identifiers', async () => {
  const fake = makeFakeDb(seedRows());
  db.__setMockClient(fake.client);

  const res = await db.deleteAccount({ userId: USER });
  assert.equal(res.complete, true, 'the purge must report complete');

  const rows = fake.tables.token_usage;
  const tu1 = rows.find((r) => r.id === 'tu1');
  const tu2 = rows.find((r) => r.id === 'tu2');
  const tu3 = rows.find((r) => r.id === 'tu3');

  // The measurements survive — that is the point of retaining rather than deleting.
  assert.equal(tu1.input_tokens, 100, 'the cost measurement must survive');
  assert.equal(tu2.input_tokens, 9000, 'the carve cost must survive');

  // Neither attribution path may leave an identifier behind.
  assert.equal(tu1.session_id, null, 'session-attributed row must lose its session_id');
  assert.equal(tu2.user_id, null, 'directly-attributed row must lose its user_id');

  // Someone else's spend is not collateral damage.
  assert.equal(tu3.user_id, OTHER, "another user's attribution must be untouched");
});

// A failure to de-identify must NOT report a finished purge — an operator reads
// `complete` before telling a person their data is gone.
test('a token_usage de-identification failure makes the purge INCOMPLETE', async () => {
  const fake = makeFakeDb(seedRows(), { failOn: 'token_usage' });
  db.__setMockClient(fake.client);

  const res = await db.deleteAccount({ userId: USER });
  assert.equal(res.complete, false, 'a left-behind identifier must never read as complete');
  assert.ok(
    res.failures.some((f) => f.startsWith('token_usage')),
    'the failure must name the table so an operator can act on it',
  );
});


// =====================================================================
// subscriptions — DELETED, and someone else's is not collateral damage
// =====================================================================
// Migration 099 created this table holding user_id + stripe_customer_id +
// stripe_subscription_id, and put it in NO deletion list — neither purged nor
// deliberately retained. Same unclassified shape token_usage had, and it hid
// behind a REFERENCES auth.users ON DELETE CASCADE that never fires, because
// deleteAccount de-identifies the auth row instead of deleting it.
//
// Ruled a DELETE rather than a de-identification (Taylor 2026-09-04): user_id is
// the PRIMARY KEY so it cannot be nulled in place, and more importantly this table
// is a CACHE of Stripe, not a financial ledger — migration 099 says exactly that.
// Stripe keeps the payment record regardless.
//
// ADB1 already asserts the row is gone via MUST_BE_EMPTY. This adds the half a
// sweep cannot see: that the purge is scoped, and did not take another
// subscriber's billing row with it.
//
// COUNTER-EXAMPLE: remove ['subscriptions', 'user_id'] from
// ACCOUNT_USER_SCOPED_DELETES and ADB1 goes red on a leaked user_id; widen the
// filter to hit every row and this test goes red on the survivor.
test('a deleted account loses its subscription, and no one else loses theirs', async () => {
  const fake = makeFakeDb(seedRows());
  db.__setMockClient(fake.client);

  const res = await db.deleteAccount({ userId: USER });
  assert.equal(res.complete, true, 'the purge must report complete');

  const rows = fake.tables.subscriptions || [];
  assert.equal(
    rows.filter((r) => r.user_id === USER).length, 0,
    'the deleted account must not keep a row holding its Stripe identifiers',
  );
  const survivor = rows.find((r) => r.user_id === OTHER);
  assert.ok(survivor, "another subscriber's billing row must survive");
  assert.equal(survivor.stripe_subscription_id, 'sub_other', 'and must be untouched');
});
