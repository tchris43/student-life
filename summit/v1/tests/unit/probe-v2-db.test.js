// @covers S4 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for the Probe v2 db.js bridge helpers — the thin wrappers that
// connect runScoringTrigger's injected deps to Supabase (migration 028).
//
// Strategy (mirrors db-paywall.test.js): a minimal fake Supabase client
// supporting the chains these helpers use (rpc + from().update().eq()),
// injected via db.__setMockClient. No live DB — the SQL-level guarantees
// (the WHERE guard / lease) get an integration test once 028 is applied.
//
// Run: node --test tests/unit/probe-v2-db.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { TURN_FAILED_MARKER } = require('../../lib/generation-failures.js');

// Minimal fake client tailored to these helpers. Records calls for assertions.
function buildFakeClient({ rpcReturn = { data: null, error: null }, updateReturn = /** @type {any} */ ({ error: null }), selectSingleReturn = { data: null, error: null }, selectListReturn = { data: [], error: null }, upsertReturn = { error: null }, insertReturn = { data: null, error: null }, deleteReturn = { error: null } } = {}) {
  const calls = { rpcs: [], updates: [], selects: [], upserts: [], inserts: [], deletes: [] };
  const client = {
    async rpc(name, params) {
      calls.rpcs.push({ name, params });
      return typeof rpcReturn === 'function' ? rpcReturn(params) : rpcReturn;
    },
    from(table) {
      return {
        delete() {
          // .delete().eq().eq() — thenable, like update.
          const ctx = { table, where: {} };
          const builder = {
            eq(col, val) { ctx.where[col] = val; return builder; },
            then(resolve) { calls.deletes.push(ctx); resolve(typeof deleteReturn === 'function' ? deleteReturn() : deleteReturn); },
          };
          return builder;
        },
        upsert(row, opts) {
          calls.upserts.push({ table, row, opts });
          return Promise.resolve(typeof upsertReturn === 'function' ? upsertReturn() : upsertReturn);
        },
        // .insert(row).select(fields).single() — used by createProbeMaterial.
        insert(row) {
          const ctx = { table, row };
          const builder = {
            select(fields) { ctx.fields = fields; return builder; },
            async single() {
              calls.inserts.push(ctx);
              return typeof insertReturn === 'function' ? insertReturn(ctx) : insertReturn;
            },
          };
          return builder;
        },
        update(args) {
          // Chainable + thenable so .update().eq().eq().lt() (phase-guarded +
          // age-filtered writes, e.g. the stranded-decompose sweep) work.
          const ctx = { table, args, where: {} };
          const builder = {
            eq(col, val) { ctx.where[col] = val; return builder; },
            lt(col, val) { ctx.where[col] = { lt: val }; return builder; },
            // .neq() — the away-from-'published' guard (blocker #4). Recorded the
            // same way as .eq() so a test can assert the guard was actually applied.
            neq(col, val) { ctx.where[col] = { neq: val }; return builder; },
            // .update().eq().select(fields) — the returning form, used by
            // setStudentShareLevel to learn whether a row actually moved (an
            // owner-scoped write that matches nothing must be distinguishable
            // from one that succeeded). Resolves with updateReturn, so a test
            // supplies { data: [...] } for "matched" or { data: [] } for "no row".
            select(fields) { ctx.returning = fields; return builder; },
            then(resolve) { calls.updates.push(ctx); resolve(typeof updateReturn === 'function' ? updateReturn() : updateReturn); },
          };
          return builder;
        },
        select(fields) {
          const ctx = { table, fields, where: {} };
          const builder = {
            eq(col, val) { ctx.where[col] = val; return builder; },
            in(col, arr) { ctx.where[col] = { in: arr }; return builder; },
            order(col, opts) { ctx.order = { col, opts }; return builder; },
            limit(n) { ctx.limit = n; return builder; },
            async maybeSingle() {
              calls.selects.push(ctx);
              return typeof selectSingleReturn === 'function' ? selectSingleReturn(ctx) : selectSingleReturn;
            },
            // Awaiting the builder directly (no maybeSingle) → a list result, for
            // the sessions fetch / material list.
            then(resolve) {
              calls.selects.push(ctx);
              resolve(typeof selectListReturn === 'function' ? selectListReturn(ctx) : selectListReturn);
            },
          };
          return builder;
        },
      };
    },
  };
  return { client, calls };
}

test.afterEach(() => { db.__setMockClient(null); });

// ── mintProbeV2Session: projectId (PROBE-FIRST, 2026-07-21) ────────────
// The first-session probe minted straight to probe_v2_active must carry project_id
// so onScored's first-session bridge finds the project (writes memory + flips stage).
// Counter-example: dropping the projectId write → onScored sees a projectId-less
// session, treats it as standalone, and the arc never learns the gaps + stage never flips.
// ── #185: probe_config write (createProbeMaterial) + read (getProbeConfig) ──
test('createProbeMaterial writes probe_config into the insert row when provided', async () => {
  const { client, calls } = buildFakeClient({ insertReturn: { data: { material_id: 'm-1' }, error: null } });
  db.__setMockClient(client);
  const cfg = { gapfinder_target_areas: 6, assessment_format: '90-min FRQ' };
  const id = await db.createProbeMaterial({ ownerUserId: 'u1', title: 't', probeConfig: cfg });
  assert.equal(id, 'm-1');
  const ins = calls.inserts.find((c) => c.table === 'probe_materials');
  assert.ok(ins, 'probe_materials insert must fire');
  assert.deepEqual(ins.row.probe_config, cfg);
});

test('createProbeMaterial: no probeConfig → probe_config null (unconfigured material unchanged)', async () => {
  const { client, calls } = buildFakeClient({ insertReturn: { data: { material_id: 'm-2' }, error: null } });
  db.__setMockClient(client);
  await db.createProbeMaterial({ ownerUserId: 'u1' });
  const ins = calls.inserts.find((c) => c.table === 'probe_materials');
  assert.equal(ins.row.probe_config, null);
});

test('getProbeConfig returns the stored config; fail-soft null on absent/error', async () => {
  // present
  const cfg = { gapfinder_answer_mode: 'process' };
  const c1 = buildFakeClient({ selectSingleReturn: { data: { probe_config: cfg }, error: null } });
  db.__setMockClient(c1.client);
  assert.deepEqual(await db.getProbeConfig('m1'), cfg);

  // absent row → null
  const c2 = buildFakeClient({ selectSingleReturn: { data: null, error: null } });
  db.__setMockClient(c2.client);
  assert.equal(await db.getProbeConfig('m1'), null);

  // DB error → fail-soft null (never throws — degrades to "no config")
  const c3 = buildFakeClient({ selectSingleReturn: { data: null, error: { message: 'boom' } } });
  db.__setMockClient(c3.client);
  assert.equal(await db.getProbeConfig('m1'), null);

  // no materialId → null without touching the client
  assert.equal(await db.getProbeConfig(null), null);
});

test('mintProbeV2Session: projectId written to the session row when provided', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.mintProbeV2Session({ sessionId: 's1', userId: 'u1', materialId: 'm1', disclosedMode: 'named_gaps', projectId: 'proj-1' });
  const up = calls.upserts.find((c) => c.table === 'sessions');
  assert.ok(up, 'sessions upsert must fire');
  assert.equal(up.row.project_id, 'proj-1');
  assert.equal(up.row.phase, 'probe_v2_active');
  assert.equal(up.row.material_id, 'm1');
  assert.equal(up.row.disclosed_mode, 'named_gaps');
});

test('mintProbeV2Session: no projectId → project_id absent (standalone probe unchanged)', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.mintProbeV2Session({ sessionId: 's1', userId: 'u1', materialId: 'm1', disclosedMode: 'none' });
  const up = calls.upserts.find((c) => c.table === 'sessions');
  assert.ok(up, 'sessions upsert must fire');
  assert.ok(!('project_id' in up.row), 'project_id must be omitted for standalone probes');
});

// ── getActiveProbeSessionForProject (PROBE-FIRST resume guard) ──────────
// Returns the most-recent in-flight probe session for a user+project so a reopen
// resumes it instead of minting a duplicate. Counter-example: querying without the
// phase filter → a terminal (report/incomplete) probe would be resumed forever and
// the learner could never advance to the designer.
test('getActiveProbeSessionForProject: returns the in-flight probe session', async () => {
  const { client, calls } = buildFakeClient({ selectListReturn: { data: [{ session_id: 'probe-v2-x', phase: 'probe_v2_active' }], error: null } });
  db.__setMockClient(client);
  const out = await db.getActiveProbeSessionForProject('u1', 'proj-1');
  assert.deepEqual(out, { sessionId: 'probe-v2-x', phase: 'probe_v2_active' });
  const sel = calls.selects.find((c) => c.table === 'sessions');
  assert.equal(sel.where.user_id, 'u1');
  assert.equal(sel.where.project_id, 'proj-1');
  assert.deepEqual(sel.where.phase, { in: ['probe_v2_active', 'probe_v2_scoring'] });
});

test('getActiveProbeSessionForProject: no in-flight probe → null', async () => {
  const { client } = buildFakeClient({ selectListReturn: { data: [], error: null } });
  db.__setMockClient(client);
  assert.equal(await db.getActiveProbeSessionForProject('u1', 'proj-1'), null);
});

test('getActiveProbeSessionForProject: missing args → null (no query)', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  assert.equal(await db.getActiveProbeSessionForProject(null, 'proj-1'), null);
  assert.equal(await db.getActiveProbeSessionForProject('u1', null), null);
  assert.equal(calls.selects.length, 0);
});

// ── beginScoring ──────────────────────────────────────────────────────
// Counter-example: a typo in a param name (p_session vs p_session_id) → the
// RPC silently receives nulls → wrong behavior. This pins the exact names.
test('beginScoring calls atomic_begin_scoring with the right named params + returns data===true', async () => {
  const { client, calls } = buildFakeClient({ rpcReturn: { data: true, error: null } });
  db.__setMockClient(client);
  const result = await db.beginScoring('s1', 'u1', 'e1');
  assert.equal(result, true);
  assert.equal(calls.rpcs.length, 1);
  assert.equal(calls.rpcs[0].name, 'atomic_begin_scoring');
  assert.deepEqual(calls.rpcs[0].params, { p_session_id: 's1', p_user_id: 'u1', p_end_id: 'e1' });
});

test('beginScoring returns false when the claim is not granted', async () => {
  const { client } = buildFakeClient({ rpcReturn: { data: false, error: null } });
  db.__setMockClient(client);
  assert.equal(await db.beginScoring('s1', 'u1', 'e1'), false);
});

test('beginScoring throws on RPC error', async () => {
  const { client } = buildFakeClient({ rpcReturn: { data: null, error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.beginScoring('s1', 'u1', 'e1'), /beginScoring failed/);
});

// ── persistProbeReports (the firewall write) ──────────────────────────
// Counter-example: writing both reports to one column, or to probe_learner_report
// instead of probe_student_report → firewall break / blank report.
test('persistProbeReports writes the two reports to SEPARATE columns + scores + lecture_score + flips phase/completion', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  const scores = [{ principle_id: 'p1', score: 80 }, { principle_id: 'p2', score: 40 }];
  await db.persistProbeReports('s1', { student: { s: 1 }, prof: { p: 1 }, principleGaps: scores, lectureScore: 62 });
  const u = calls.updates.find((c) => c.table === 'sessions');
  assert.ok(u, 'sessions UPDATE must fire');
  assert.deepEqual(u.args.probe_student_report, { s: 1 });
  assert.deepEqual(u.args.probe_prof_report, { p: 1 });
  assert.deepEqual(u.args.probe_principle_gaps, scores);
  assert.equal(u.args.probe_lecture_score, 62, 'new lecture-score column written');
  assert.equal(u.args.phase, 'probe_v2_report');
  assert.equal(u.args.probe_completion, 'complete');
  assert.equal(u.where.session_id, 's1');
});

// lecture_score is OPTIONAL for now (Scott's prompt doesn't emit it yet — todo #51):
// an absent lectureScore must persist as NULL, not undefined/crash.
test('persistProbeReports: absent lectureScore → probe_lecture_score NULL', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.persistProbeReports('s1', { student: { s: 1 }, prof: { p: 1 }, principleGaps: [] });
  const u = calls.updates.find((c) => c.table === 'sessions');
  assert.equal(u.args.probe_lecture_score, null);
});

// ── sessions.evidence (migration 112, CM-08, rulings #136 #163) ───────
// The only writer of the shared evidence record. Gap-Finder returns none, so its
// write must not name the column at all (it ships before the migration reaches prod).
test('persistProbeReports: evidence is written when a grader returns one, and the column is not named otherwise', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  const evidence = { mode: 'challenge', items: [{ status: 'missed', lane: 'syllabus', kind: 'wrong_turn', label: 'Complexity of a DP', said: 'O(n)' }] };
  await db.persistProbeReports('s1', { student: {}, prof: {}, principleGaps: [], evidence });
  assert.deepEqual(calls.updates.find((c) => c.table === 'sessions').args.evidence, evidence);

  const second = buildFakeClient();
  db.__setMockClient(second.client);
  await db.persistProbeReports('s1', { student: {}, prof: {}, principleGaps: [] });
  assert.ok(!('evidence' in second.calls.updates.find((c) => c.table === 'sessions').args), 'Gap-Finder never names the column');
  // COUNTER-EXAMPLE: always write `evidence: evidence ?? null` and every Gap-Finder
  // score fails on a database without migration 112.
});

test('persistProbeReports: an evidence record with a status outside the four is refused before anything is written', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  const bad = { mode: 'challenge', items: [{ status: 'half_shown', lane: 'syllabus', kind: 'x', label: 'y' }] };
  await assert.rejects(() => db.persistProbeReports('s1', { student: {}, prof: {}, principleGaps: [], evidence: bad }), /evidence record: item 0 has status/);
  assert.equal(calls.updates.length, 0, 'the phase never flips on a bad record');
  // COUNTER-EXAMPLE: write evidence without checkEvidence and a fifth status reaches
  // the report, the class view and the seeder.
});

// ── probe_headline (migration 088) ────────────────────────────────────
// The arrival screen's opening sentence. Every assertion here exists because the
// alternative is a learner-visible failure on the most-read line in the report.
test('persistProbeReports: a headline is trimmed and written', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.persistProbeReports('s1', {
    student: { s: 1 }, prof: { p: 1 }, principleGaps: [],
    headline: "  You can build the recursion. You can't yet say what the memo is keyed on.  ",
  });
  const u = calls.updates.find((c) => c.table === 'sessions');
  // Counter-example: storing it unchanged leaves leading whitespace that renders as
  // an indented first line under a centred serif heading.
  assert.equal(u.args.probe_headline,
    "You can build the recursion. You can't yet say what the memo is keyed on.");
});

// headline is OPTIONAL in the tool schema on purpose (emit_reports is a forced tool
// call — a required field the prompt does not emit writes NO report at all, which is
// how lecture_score has sat NULL since #51). So absent MUST be a clean NULL.
// Counter-example: writing `undefined` — supabase-js omits undefined keys from the
// UPDATE, so the column silently keeps a PREVIOUS run's headline on a re-score.
test('persistProbeReports: absent headline → probe_headline NULL', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.persistProbeReports('s1', { student: { s: 1 }, prof: { p: 1 }, principleGaps: [] });
  const u = calls.updates.find((c) => c.table === 'sessions');
  assert.equal(u.args.probe_headline, null);
  assert.ok('probe_headline' in u.args, 'the key must be PRESENT and null, not omitted');
});

// A blank or whitespace-only emission must land on the SAME fallback as no emission.
// Counter-example: storing '' — the renderer's `.trim()` guard would catch it today,
// but a future reader checking `!= null` would print an empty heading.
test('persistProbeReports: blank/whitespace headline → NULL, not an empty string', async () => {
  for (const blank of ['', '   ', '\n\t ']) {
    const { client, calls } = buildFakeClient();
    db.__setMockClient(client);
    await db.persistProbeReports('s1', {
      student: { s: 1 }, prof: { p: 1 }, principleGaps: [], headline: blank,
    });
    const u = calls.updates.find((c) => c.table === 'sessions');
    assert.equal(u.args.probe_headline, null, `blank ${JSON.stringify(blank)} must store NULL`);
  }
});

// The cap is in CODE, not a CHECK constraint, precisely so an overrun cannot fail the
// close path and cost the learner the whole report. Counter-example: a CHECK — or a
// throw here — turns a cosmetic overrun into a lost report.
test('persistProbeReports: an over-long headline is capped, never rejected', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.persistProbeReports('s1', {
    student: { s: 1 }, prof: { p: 1 }, principleGaps: [], headline: 'x'.repeat(900),
  });
  const u = calls.updates.find((c) => c.table === 'sessions');
  assert.equal(u.args.probe_headline.length, 300);
  assert.equal(u.args.phase, 'probe_v2_report', 'the report still completes');
});

// A non-string (a model emitting an object, or a caller passing a number) must not
// reach .trim(). Counter-example: dropping the typeof guard throws inside the close
// path, which is the one place a throw costs the learner their report.
test('persistProbeReports: a non-string headline degrades to NULL without throwing', async () => {
  for (const bad of [42, {}, [], true]) {
    const { client, calls } = buildFakeClient();
    db.__setMockClient(client);
    await db.persistProbeReports('s1', {
      student: { s: 1 }, prof: { p: 1 }, principleGaps: [], headline: bad,
    });
    const u = calls.updates.find((c) => c.table === 'sessions');
    assert.equal(u.args.probe_headline, null, `${JSON.stringify(bad)} must store NULL`);
  }
});

// ── setProbeIncomplete ────────────────────────────────────────────────
test('setProbeIncomplete flips phase + completion to incomplete, phase-guarded', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.setProbeIncomplete('s1');
  const u = calls.updates.find((c) => c.table === 'sessions');
  assert.equal(u.args.phase, 'probe_v2_incomplete');
  assert.equal(u.args.probe_completion, 'incomplete');
  assert.equal(u.where.session_id, 's1');
  // Phase guard: only flip if still active (can't clobber a concurrently-scored session).
  assert.equal(u.where.phase, 'probe_v2_active');
});

// ── markProbeResultsDelayed (the lease reset) ─────────────────────────
// Counter-example: forgetting to null the stamp → a results-delayed session
// waits out the full 1-min lease before it can re-score.
test('markProbeResultsDelayed nulls the lease stamp for immediate re-claim', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.markProbeResultsDelayed('s1');
  const u = calls.updates.find((c) => c.table === 'sessions');
  assert.equal(u.args.probe_scoring_started_at, null);
  assert.equal(u.where.session_id, 's1');
});

// ── countProbeExchanges ───────────────────────────────────────────────
// Counts user-role messages = learner turns ("user-assistant exchanges").
// Counter-example: counting ALL messages (incl. assistant) → 2× the real
// count → a thin session wrongly clears the >5 bar and gets scored. Using
// role='user' (not message_count/2) avoids the counter's race window too.
// `count` is the learner-turn count; `failed` is how many of them died before the
// model answered (probe-v2 writes the question down anyway, so a 429 is not
// invisible — those rows must NOT count toward the >5 scoring bar). The fake
// answers the second query by role, so a test can set them independently.
function buildCountFakeClient({ count = 0, failed = 0, error = null, failedError = null } = {}) {
  const calls = { selects: [] };
  const client = {
    from(table) {
      return {
        select(fields, opts) {
          const ctx = { table, fields, opts, where: {} };
          const builder = {
            eq(col, val) { ctx.where[col] = val; return builder; },
            then(resolve) {
              calls.selects.push(ctx);
              if (ctx.where.role === 'assistant') return resolve({ count: failed, error: failedError, data: null });
              return resolve({ count, error, data: null });
            },
          };
          return builder;
        },
      };
    },
  };
  return { client, calls };
}

test('countProbeExchanges counts user-role messages for the session', async () => {
  const { client, calls } = buildCountFakeClient({ count: 7 });
  db.__setMockClient(client);
  assert.equal(await db.countProbeExchanges('s1'), 7);
  const sel = calls.selects[0];
  assert.equal(sel.table, 'messages');
  assert.deepEqual(sel.opts, { count: 'exact', head: true });
  assert.deepEqual(sel.where, { session_id: 's1', role: 'user' });
});

// ── failed turns are excluded from the scoring gate (Taylor ruled 2026-08-26) ──
// probe-v2 writes the learner's question down even when the generation died, so a
// 429 leaves a trace instead of nothing. That row is a USER row, so without this
// subtraction a student who hit three rate limits and re-sent each time would clear
// the ">5 exchanges = worth scoring" bar on two real answers and be scored on a scan
// they never really did. With 30 students on Sonnet that is the expected case.
// Counter-example: drop the second query in db.countProbeExchanges and return
// `count` → this returns 8 instead of 5 and the thin session gets scored.
test('countProbeExchanges subtracts the turns that failed', async () => {
  const { client, calls } = buildCountFakeClient({ count: 8, failed: 3 });
  db.__setMockClient(client);
  assert.equal(await db.countProbeExchanges('s1'), 5);
  const failedSel = calls.selects[1];
  assert.equal(failedSel.table, 'messages');
  // ASSISTANT rows only. That stops a learner typing the marker into the chat box,
  // but NOT a learner talking the Prober into echoing it — see db.js. The filter is
  // narrowing, not a security boundary; don't let this test read as though it is.
  assert.equal(failedSel.where.role, 'assistant');
  assert.equal(failedSel.where.content, TURN_FAILED_MARKER);
  assert.equal(failedSel.where.session_id, 's1');
});

test('countProbeExchanges never goes negative', async () => {
  const { client } = buildCountFakeClient({ count: 1, failed: 4 });
  db.__setMockClient(client);
  assert.equal(await db.countProbeExchanges('s1'), 0);
});

// FAIL-SOFT: this function decides whether a finished scan is scored at all, so a
// refinement to it must never become a new way for scoring to die.
// Counter-example: throw on failedErr instead of falling back → runScoringTrigger's
// step 1 rejects and the session is never scored.
test('countProbeExchanges falls back to the raw count if the exclusion query fails', async () => {
  const { client } = buildCountFakeClient({ count: 7, failedError: { message: 'boom' } });
  db.__setMockClient(client);
  assert.equal(await db.countProbeExchanges('s1'), 7);
});

test('countProbeExchanges returns 0 when count is null', async () => {
  const { client } = buildCountFakeClient({ count: null });
  db.__setMockClient(client);
  assert.equal(await db.countProbeExchanges('s1'), 0);
});

test('countProbeExchanges throws on error', async () => {
  const { client } = buildCountFakeClient({ count: null, error: { message: 'boom' } });
  db.__setMockClient(client);
  await assert.rejects(() => db.countProbeExchanges('s1'), /countProbeExchanges failed/);
});

// ── getProbePayload ───────────────────────────────────────────────────
// Reads the cached Decomposer payload (incl. the SERVER-ONLY answer key) +
// publish status by material_id. Counter-example: selecting by the wrong key,
// or dropping status → the entry gate can't tell published from draft.
test('getProbePayload returns { payload, status, reportMode, config } for a material', async () => {
  const { client, calls } = buildFakeClient({
    // #185: probe_config now rides on the same read (config: null when unset).
    selectSingleReturn: { data: { probe_payload: { seeds: [1] }, payload_status: 'published', report_mode: 'named_gaps', probe_config: { gapfinder_target_areas: 5 } }, error: null },
  });
  db.__setMockClient(client);
  const r = await db.getProbePayload('m1');
  assert.deepEqual(r, { payload: { seeds: [1] }, status: 'published', reportMode: 'named_gaps', config: { gapfinder_target_areas: 5 } });
  const sel = calls.selects[0];
  assert.equal(sel.table, 'probe_materials');
  assert.equal(sel.where.material_id, 'm1');
});

test('getProbePayload returns null when the material is not found', async () => {
  const { client } = buildFakeClient({ selectSingleReturn: { data: null, error: null } });
  db.__setMockClient(client);
  assert.equal(await db.getProbePayload('nope'), null);
});

test('getProbePayload throws on error', async () => {
  const { client } = buildFakeClient({ selectSingleReturn: { data: null, error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.getProbePayload('m1'), /getProbePayload failed/);
});

// ── getProbeResult (firewall READ) ────────────────────────────────────
// Selects the STUDENT report + per-principle SCORES + status — structurally NEVER
// probe_prof_report, so the student result endpoint physically cannot leak prof
// gap content. probe_principle_gaps is scores-only ([{principle_id, score}]) and IS
// surfaced to the student for the scored gap view (Taylor greenlit 2026-07-09).
// Counter-example: adding probe_prof_report to the select → the firewall breaks.
test('getProbeResult selects student_report + principle scores (+status) and NEVER prof_report', async () => {
  const { client, calls } = buildFakeClient({
    selectSingleReturn: {
      data: { user_id: 'u1', phase: 'probe_v2_report', probe_completion: 'complete', probe_student_report: { s: 1 }, probe_principle_gaps: [{ principle_id: 'P1', score: 68 }], probe_gap_classes: [{ principle_id: 'P1', class: 'term' }], probe_transfer: { problem: 'Write uniquePaths(grid).', learner_answer: 'memoise on (r,c)', rubric: 'RUBRIC-SECRET', answer_key: 'KEY-SECRET' }, probe_lecture_score: 55, project_id: 'proj-x', disclosed_mode: 'named_gaps', student_share_level: 'completion' },
      error: null,
    },
  });
  db.__setMockClient(client);
  const r = await db.getProbeResult('s1');
  // shareMode (migration 064) is the learner's OWN disclosure provenance — needed
  // client-side to render the share ask on a resumed session and to show their real
  // stored choice after a reload. They are not prof content; the firewall assertion
  // below is unchanged and still the load-bearing one.
  // cards (migration 080) is null here because the fake row has no probe_cards —
  // i.e. every probe scored before cards shipped. The client renders null as "no
  // cards", never as an error.
  // headline (migration 088) is null here for the same reason cards is: the fake
  // row has no probe_headline, i.e. a probe scored before the field shipped. The
  // arrival screen falls back to fixed band text, never to an error.
  // testerName (2026-08-27) is the learner's own display name, read so
  // handleProbeV2Result can answer "do your gaps arrive with your name on them" for
  // the share ask's top rung. It is reduced to a BOOLEAN (`hasName`) there and never
  // leaves the server as a string. Null here — this fake row has no tester_name,
  // which is the state 92 of 99 live sessions were in before the name choice shipped.
  // pedagogy (migration 111, CM-04) picks which mode shapes the student view; the
  // fake row has none, i.e. a pre-lock session, which reads 'gapfinder' (#141).
  assert.deepEqual(r, { userId: 'u1', phase: 'probe_v2_report', completion: 'complete', studentReport: { s: 1 }, principleGaps: [{ principle_id: 'P1', score: 68 }], headline: null, gapClasses: [{ principle_id: 'P1', class: 'term' }], cards: null, transfer: { problem: 'Write uniquePaths(grid).', answer: 'memoise on (r,c)', read: null }, lectureScore: 55, projectId: 'proj-x', shareMode: 'named_gaps', pedagogy: 'gapfinder', testerName: null, scoringStartedAt: null });
  // FIREWALL (081): the stored transfer block holds the material's rubric AND its
  // answer key. Returning either would hand the learner the solution to the problem
  // they were just graded on, and leak the grading standard for every future learner
  // on this material. Counter-example: spreading probe_transfer wholesale breaks this.
  const asText = JSON.stringify(r);
  assert.ok(!asText.includes('KEY-SECRET'), 'answer key must never reach the client');
  assert.ok(!asText.includes('RUBRIC-SECRET'), 'rubric must never reach the client');
  const sel = calls.selects.find((c) => c.table === 'sessions');
  assert.equal(sel.where.session_id, 's1');
  assert.ok(sel.fields.includes('probe_student_report'), 'must select student report');
  assert.ok(sel.fields.includes('probe_principle_gaps'), 'must select per-principle scores for the gap view');
  assert.ok(sel.fields.includes('probe_gap_classes'), 'must select gap classes (078) so a term gap renders as one');
  assert.ok(!sel.fields.includes('probe_prof_report'), 'FIREWALL: must NOT select prof report');
  // scoringStartedAt (2026-08-28) is the SCORING LEASE STAMP, selected so
  // handleProbeV2Result can tell a live score from a dead claimant and re-fire only
  // the second. Null here because this fake row has no stamp — a session already in
  // probe_v2_report has no live claim. It is server-side branch state and is never
  // put on the wire; the firewall assertions above are unchanged.
  assert.ok(sel.fields.includes('probe_scoring_started_at'), 'must select the lease stamp so a stranded scan can be recovered');
  // FIREWALL, extended for 078: a gap CLASS is routing — 'the reasoning is there,
  // the word is not'. It names no answer and no mechanism, so it is student-safe.
  // What would NOT be is the blurb text from the prof report; that stays absent.
});

test('getProbeResult returns principleGaps: null when the column is empty', async () => {
  const { client } = buildFakeClient({
    selectSingleReturn: {
      data: { user_id: 'u1', phase: 'probe_v2_report', probe_completion: 'complete', probe_student_report: { s: 1 }, probe_principle_gaps: null, project_id: null },
      error: null,
    },
  });
  db.__setMockClient(client);
  const r = await db.getProbeResult('s1');
  assert.equal(r.principleGaps, null);   // client falls back to the plain markdown render
  assert.equal(r.gapClasses, null);      // 078: absent column / pre-migration session → no class asserted
});

test('getProbeResult returns null when not found', async () => {
  const { client } = buildFakeClient({ selectSingleReturn: { data: null, error: null } });
  db.__setMockClient(client);
  assert.equal(await db.getProbeResult('nope'), null);
});

test('getProbeResult throws on error', async () => {
  const { client } = buildFakeClient({ selectSingleReturn: { data: null, error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.getProbeResult('s1'), /getProbeResult failed/);
});

// ── mintProbeV2Session ────────────────────────────────────────────────
// One idempotent upsert minting a probe_v2_active session linked to a material.
// Counter-example: forgetting material_id or phase → scoring can't resolve the
// payload, or the session never routes to the Prober.
test('mintProbeV2Session upserts a probe_v2_active session with material_id', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.mintProbeV2Session({ sessionId: 's1', userId: 'u1', materialId: 'm1' });
  const u = calls.upserts.find((c) => c.table === 'sessions');
  assert.ok(u, 'sessions upsert must fire');
  assert.equal(u.row.session_id, 's1');
  assert.equal(u.row.user_id, 'u1');
  assert.equal(u.row.material_id, 'm1');
  assert.equal(u.row.phase, 'probe_v2_active');
  assert.equal(u.opts.onConflict, 'session_id'); // idempotent re-entry
});

test('mintProbeV2Session throws on error', async () => {
  const { client } = buildFakeClient({ upsertReturn: { error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.mintProbeV2Session({ sessionId: 's1', userId: 'u1', materialId: 'm1' }), /mintProbeV2Session failed/);
});

// ── createProbeMaterial (the configure-probe write side) ──────────────
// Counter-example: inserting without owner_user_id → any prof's material is
// unowned → the owner-scoped setPayload/publish guards can never match → dead row.
test('createProbeMaterial inserts a prof-owned material + returns the generated material_id', async () => {
  const { client, calls } = buildFakeClient({ insertReturn: { data: { material_id: 'm-new' }, error: null } });
  db.__setMockClient(client);
  const id = await db.createProbeMaterial({ ownerUserId: 'prof1', title: 'Econ 110', courseId: 'c1' });
  assert.equal(id, 'm-new');
  const ins = calls.inserts.find((c) => c.table === 'probe_materials');
  assert.ok(ins, 'probe_materials insert must fire');
  assert.equal(ins.row.owner_user_id, 'prof1');
  assert.equal(ins.row.title, 'Econ 110');
  assert.equal(ins.row.course_id, 'c1');
  assert.ok(ins.fields.includes('material_id'), 'must select material_id back');
});

test('createProbeMaterial throws without an owner', async () => {
  const { client } = buildFakeClient();
  db.__setMockClient(client);
  await assert.rejects(() => db.createProbeMaterial({ title: 'x' }), /ownerUserId is required/);
});

test('createProbeMaterial throws on insert error', async () => {
  const { client } = buildFakeClient({ insertReturn: { data: null, error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.createProbeMaterial({ ownerUserId: 'prof1' }), /createProbeMaterial failed/);
});

// ── setProbePayload (store payload → ready) ───────────────────────────
// Counter-example: dropping the owner_user_id guard → a prof could overwrite
// another prof's answer key by guessing a material_id.
test('setProbePayload writes the payload + flips status to ready, owner-scoped', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.setProbePayload('m1', 'prof1', { seeds: [1] });
  const u = calls.updates.find((c) => c.table === 'probe_materials');
  assert.deepEqual(u.args.probe_payload, { seeds: [1] });
  assert.equal(u.args.payload_status, 'ready');
  assert.equal(u.where.material_id, 'm1');
  assert.equal(u.where.owner_user_id, 'prof1');
});

// CONTRACT (#210). setProbePayload gained an optional 4th arg so runDecomposeJob
// can fold the derived Gap-Finder scan size into probe_config in the SAME write as
// the payload. The invariant every other caller relies on: a 3-arg call must not
// go near probe_config. Counter-example: an implementation that always sets
// `probe_config: probeConfig` would write null over a professor's mode + focus
// settings on every decompose — silent, and only visible later as a probe running
// the wrong mode.
test('setProbePayload leaves probe_config untouched when no config is passed', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.setProbePayload('m1', 'prof1', { seeds: [1] });
  const u = calls.updates.find((c) => c.table === 'probe_materials');
  assert.ok(!('probe_config' in u.args), 'probe_config must not appear in the update at all');
});

test('setProbePayload writes probe_config when one is passed', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.setProbePayload('m1', 'prof1', { seeds: [1] }, { mode: 'gapfinder', gapfinder_target_areas: 6 });
  const u = calls.updates.find((c) => c.table === 'probe_materials');
  assert.deepEqual(u.args.probe_config, { mode: 'gapfinder', gapfinder_target_areas: 6 });
  assert.equal(u.args.payload_status, 'ready', 'still the same single write');
});

test('setProbePayload throws on error', async () => {
  const { client } = buildFakeClient({ updateReturn: { error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.setProbePayload('m1', 'prof1', {}), /setProbePayload failed/);
});

// ── publishProbeMaterial (ready → published) ──────────────────────────
// Counter-example: dropping the status='ready' guard → a material could publish
// while still 'decomposing' (no payload) → no_payload cause C at the entry gate.
test('publishProbeMaterial flips to published, owner + status guarded, stamps published_at', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.publishProbeMaterial('m1', 'prof1');
  const u = calls.updates.find((c) => c.table === 'probe_materials');
  assert.equal(u.args.payload_status, 'published');
  assert.ok(u.args.published_at, 'must stamp published_at');
  assert.equal(u.where.material_id, 'm1');
  assert.equal(u.where.owner_user_id, 'prof1');
  assert.equal(u.where.payload_status, 'ready'); // status guard: only ready→published
});

test('publishProbeMaterial throws on error', async () => {
  const { client } = buildFakeClient({ updateReturn: { error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.publishProbeMaterial('m1', 'prof1'), /publishProbeMaterial failed/);
});

// ── markProbeMaterialFailed (async-job failure → 'failed') ────────────
// Counter-example: not flipping to 'failed' → a failed decompose looks identical
// to an in-flight 'decomposing' and the prof's status poll never terminates.
test('markProbeMaterialFailed flips status to failed, owner-scoped', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.markProbeMaterialFailed('m1', 'prof1');
  const u = calls.updates.find((c) => c.table === 'probe_materials');
  assert.equal(u.args.payload_status, 'failed');
  assert.equal(u.where.material_id, 'm1');
  assert.equal(u.where.owner_user_id, 'prof1');
});

test('markProbeMaterialFailed throws on error', async () => {
  const { client } = buildFakeClient({ updateReturn: { error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.markProbeMaterialFailed('m1', 'prof1'), /markProbeMaterialFailed failed/);
});

// ── getProbeMaterialStatus (client poll — status ONLY) ────────────────
// FIREWALL: selects payload_status only — NEVER probe_payload (the server-only
// answer key). Counter-example: selecting probe_payload → the poll leaks the key.
test('getProbeMaterialStatus returns { status }, owner-scoped, never the payload', async () => {
  const { client, calls } = buildFakeClient({ selectSingleReturn: { data: { payload_status: 'published' }, error: null } });
  db.__setMockClient(client);
  const r = await db.getProbeMaterialStatus('m1', 'prof1');
  assert.deepEqual(r, { status: 'published' });
  const sel = calls.selects.find((c) => c.table === 'probe_materials');
  assert.equal(sel.where.material_id, 'm1');
  assert.equal(sel.where.owner_user_id, 'prof1');
  assert.ok(!sel.fields.includes('probe_payload'), 'FIREWALL: must NOT select the server-only payload');
});

test('getProbeMaterialStatus returns null for unknown / non-owner (no leak)', async () => {
  const { client } = buildFakeClient({ selectSingleReturn: { data: null, error: null } });
  db.__setMockClient(client);
  assert.equal(await db.getProbeMaterialStatus('m1', 'attacker'), null);
});

test('getProbeMaterialStatus throws on error', async () => {
  const { client } = buildFakeClient({ selectSingleReturn: { data: null, error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.getProbeMaterialStatus('m1', 'prof1'), /getProbeMaterialStatus failed/);
});

// ── prof-reports: report_mode + disclosure lock + read helpers (mig 030) ──
test('createProbeMaterial stores the chosen report_mode (defaults none)', async () => {
  const { client, calls } = buildFakeClient({ insertReturn: { data: { material_id: 'm-new' }, error: null } });
  db.__setMockClient(client);
  await db.createProbeMaterial({ ownerUserId: 'prof1', reportMode: 'named_gaps' });
  assert.equal(calls.inserts[0].row.report_mode, 'named_gaps');
  await db.createProbeMaterial({ ownerUserId: 'prof1' }); // absent → 'none'
  assert.equal(calls.inserts[1].row.report_mode, 'none');
});

// PRIVACY INVARIANT: mint LOCKS disclosed_mode at probe start.
// Counter-example: not writing disclosed_mode → a later report_mode bump could
// retroactively expose gaps the student was never told about.
test('mintProbeV2Session locks disclosed_mode from the passed level', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.mintProbeV2Session({ sessionId: 's1', userId: 'u1', materialId: 'm1', disclosedMode: 'aggregate_gaps' });
  assert.equal(calls.upserts[0].row.disclosed_mode, 'aggregate_gaps');
  await db.mintProbeV2Session({ sessionId: 's2', userId: 'u1', materialId: 'm1' }); // absent → 'none'
  assert.equal(calls.upserts[1].row.disclosed_mode, 'none');
});

// ── setProbeMaterialCourse (retroactive course (re)link) ──────────────
// Counter-example: dropping the owner_user_id filter → a prof could relink another
// prof's material. This pins the column written + the owner scope + detach.
test('setProbeMaterialCourse sets course_id by material, owner-scoped', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.setProbeMaterialCourse('m1', 'prof1', 'c1');
  const u = calls.updates.find((c) => c.table === 'probe_materials');
  assert.equal(u.args.course_id, 'c1');
  assert.equal(u.where.material_id, 'm1');
  assert.equal(u.where.owner_user_id, 'prof1');
});

test('setProbeMaterialCourse detaches (course_id null) when courseId is falsy', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.setProbeMaterialCourse('m1', 'prof1', '');
  assert.equal(calls.updates.find((c) => c.table === 'probe_materials').args.course_id, null);
});

test('setProbeMaterialTitle updates title, owner-scoped', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.setProbeMaterialTitle('m1', 'prof1', 'Renamed unit');
  const u = calls.updates.find((c) => c.table === 'probe_materials');
  assert.equal(u.args.title, 'Renamed unit');
  assert.equal(u.where.material_id, 'm1');
  assert.equal(u.where.owner_user_id, 'prof1');
});

test('setProbeMaterialTitle throws on error', async () => {
  const { client } = buildFakeClient({ updateReturn: { error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.setProbeMaterialTitle('m1', 'prof1', 'x'), /setProbeMaterialTitle failed/);
});

// ── sweepStrandedDecomposes (boot-time stranded cleanup) ──────────────
test('sweepStrandedDecomposes flips stale decomposing → failed, age-filtered', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.sweepStrandedDecomposes(600000);
  const u = calls.updates.find((c) => c.table === 'probe_materials');
  assert.ok(u, 'probe_materials update must fire');
  assert.equal(u.args.payload_status, 'failed');
  assert.equal(u.where.payload_status, 'decomposing');     // only decomposing rows
  assert.ok(u.where.created_at && u.where.created_at.lt, 'must filter created_at < cutoff');
});

test('sweepStrandedDecomposes is a no-op (no throw) when no DB client', async () => {
  db.__setMockClient(null);
  await db.sweepStrandedDecomposes(600000); // resolves without touching a client
});

test('sweepStrandedDecomposes throws on error', async () => {
  const { client } = buildFakeClient({ updateReturn: { error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.sweepStrandedDecomposes(600000), /sweepStrandedDecomposes failed/);
});

test('getProbeMaterialConfig returns payload+status+reportMode, owner-scoped', async () => {
  const { client, calls } = buildFakeClient({
    selectSingleReturn: { data: { probe_payload: { p: 1 }, payload_status: 'ready', report_mode: 'named_gaps', project_id: 'proj9' }, error: null },
  });
  db.__setMockClient(client);
  const r = await db.getProbeMaterialConfig('m1', 'prof1');
  // probeConfig joined 2026-08-31 (blocker #4) so the review screen can prefill the
  // professor's framing form. NULL when the row has none — the deepEqual is exact on
  // purpose, so the next field added here has to be looked at rather than absorbed.
  // hasSourceText joined 2026-08-31 so the review screen can disable the rewrite
  // button on a material carved before the source was kept. Boolean, not the text.
  assert.deepEqual(r, { payload: { p: 1 }, status: 'ready', reportMode: 'named_gaps', projectId: 'proj9', probeConfig: null, hasSourceText: false, title: null });
  assert.equal(calls.selects[0].where.owner_user_id, 'prof1');
});

test('getProbeMaterialConfig hands back a stored probe_config', async () => {
  const cfg = { mode: 'gapfinder', class_framing: { classContext: 'CS 111' } };
  const { client } = buildFakeClient({
    selectSingleReturn: { data: { probe_payload: { p: 1 }, payload_status: 'ready', report_mode: 'none', project_id: null, probe_config: cfg }, error: null },
  });
  db.__setMockClient(client);
  const r = await db.getProbeMaterialConfig('m1', 'prof1');
  assert.deepEqual(r.probeConfig, cfg);
  assert.equal(r.hasSourceText, false, 'absent source_text reads as false, not undefined');
});

test('getProbeMaterialConfig returns null for non-owner', async () => {
  const { client } = buildFakeClient({ selectSingleReturn: { data: null, error: null } });
  db.__setMockClient(client);
  assert.equal(await db.getProbeMaterialConfig('m1', 'attacker'), null);
});

// getProbeReportsForMaterial owner-gates (maybeSingle), then fetches sessions (list),
// builds principleLabels from the decomposition, maps rows to shapeProfReport input.
test('getProbeReportsForMaterial owner-gates, builds labels, maps sessions', async () => {
  const { client } = buildFakeClient({
    selectSingleReturn: { data: { report_mode: 'named_gaps', probe_payload: { principle_hierarchy: [{ id: 'p1', label: 'Elasticity' }] } }, error: null },
    selectListReturn: { data: [{ session_id: 's1', tester_name: 'Alex', probe_completion: 'complete', phase: 'probe_v2_report', disclosed_mode: 'named_gaps', student_share_level: 'aggregate_gaps', /* still in the row, deliberately NOT mapped through */ probe_principle_gaps: [{ principle_id: 'p1', score: 35 }], probe_prof_report: 'gap text' }], error: null },
  });
  db.__setMockClient(client);
  const r = await db.getProbeReportsForMaterial('m1', 'prof1');
  assert.equal(r.reportMode, 'named_gaps');
  assert.deepEqual(r.principleLabels, { p1: 'Elasticity' });
  assert.equal(r.sessions.length, 1);
  // studentKey/createdAt added 2026-08-26 for the one-student-one-row dedupe. This row
  // has no user_id, so studentKey is null -- an unkeyed row is never collapsed.
  assert.deepEqual(r.sessions[0], { sessionId: 's1', studentKey: null, createdAt: undefined, name: 'Alex', completion: 'complete', phase: 'probe_v2_report', disclosedMode: 'named_gaps', principleGaps: [{ principle_id: 'p1', score: 35 }], profReport: 'gap text', cards: undefined, messageCount: undefined });
});

// CONTRACT: repeat attempts by ONE learner must arrive carrying the SAME
// studentKey, and two learners must differ. shapeProfReport groups on this to keep
// a re-taker from counting as a whole cohort -- including toward the 5-student
// misconception gate, which one student with nine sessions cleared in prod before
// this (2026-08-26). If keyFor ever returns a fresh key per ROW, nothing errors:
// the roster silently re-inflates and the gate silently re-opens.
//
// COUNTER-EXAMPLE (proven red 2026-08-26): change keyFor to
// `return `st${studentKeys.size}`` without the has()/get() reuse -- both rows get
// distinct keys and the first assertion fails.
test("getProbeReportsForMaterial: one learner's repeat attempts share one studentKey", async () => {
  const { client } = buildFakeClient({
    selectSingleReturn: { data: { report_mode: 'named_gaps', probe_payload: { principle_hierarchy: [] } }, error: null },
    selectListReturn: { data: [
      { session_id: 's1', user_id: 'u1', probe_completion: 'complete' },
      { session_id: 's2', user_id: 'u1', probe_completion: 'complete' },
      { session_id: 's3', user_id: 'u2', probe_completion: 'complete' },
      { session_id: 's4', user_id: null, probe_completion: 'complete' },
    ], error: null },
  });
  db.__setMockClient(client);
  const r = await db.getProbeReportsForMaterial('m1', 'prof1');
  const [a, b, c, anon] = r.sessions;
  assert.equal(a.studentKey, b.studentKey, 'same learner, same key');
  assert.notEqual(a.studentKey, c.studentKey, 'different learners, different keys');
  assert.equal(anon.studentKey, null, 'an anonymous row is never collapsible');
});

// CONTRACT (ruling #173): each attempt's message count reaches the report, so the
// challenge section can keep a student's FULLER attempt instead of their latest.
// Without it every count is undefined, "fuller" never wins, and a one-message retake
// silently replaces a full interview again.
// Counter-example: drop message_count from the select (or the mapping) -> red here.
test('getProbeReportsForMaterial carries each attempt\'s message count', async () => {
  const { client, calls } = buildFakeClient({
    selectSingleReturn: { data: { report_mode: 'aggregate_gaps', probe_payload: {} }, error: null },
    selectListReturn: { data: [{ session_id: 's1', user_id: 'u1', probe_completion: 'complete', message_count: 18 }], error: null },
  });
  db.__setMockClient(client);
  const r = await db.getProbeReportsForMaterial('m1', 'prof1');
  assert.equal(r.sessions[0].messageCount, 18);
  const sessionsSelect = calls.selects.find((c) => c.table === 'sessions');
  assert.ok(sessionsSelect && sessionsSelect.fields.includes('message_count'), 'message_count is selected');
});

// CONTRACT: the student's opt-in level must reach shapeProfReport. If this select
// AUTO-REPORT (2026-09-01): the opposite contract now holds. `student_share_level`
// must NOT be selected -- nothing caps against it, and handing shapeProfReport a
// consent input that decides nothing is how a dead control gets mistaken for a live
// one. `disclosed_mode` is still selected: it is provenance and still the value the
// learner was shown at their own mint.
// Counter-example: re-adding `student_share_level` to the select list → red here.
test('getProbeReportsForMaterial does NOT select the retired opt-in column', async () => {
  const { client, calls } = buildFakeClient({
    selectSingleReturn: { data: { report_mode: 'named_gaps', probe_payload: {} }, error: null },
    selectListReturn: { data: [], error: null },
  });
  db.__setMockClient(client);
  await db.getProbeReportsForMaterial('m1', 'prof1');
  const sessionsSelect = calls.selects.find((c) => c.table === 'sessions');
  assert.ok(sessionsSelect, 'the sessions query ran');
  assert.ok(!sessionsSelect.fields.includes('student_share_level'),
    'the retired opt-in column must not be read back into the shaper');
  assert.ok(sessionsSelect.fields.includes('disclosed_mode'), 'and still the provenance column');
});

// ── THE PREVIEW FILTER (walk 2026-08-26, blocker 6) ───────────────────
// Taylor, walking the pilot: "I see one started, but that was me. That shouldn't
// count." "Preview as student" mints a REAL session under the PROFESSOR's user_id,
// and it reaches him through BOTH readers. These are the CONTRACT TESTS on that
// surface: they pin the invariant for the roster AND for the strip, because
// filtering one and not the other is how the number ends up right in one view and
// wrong in the next.
//
// COUNTER-EXAMPLE (proven red by running it): delete the
// `.filter(isNotOwnersOwnSession(ownerUserId))` from either db.js reader and the
// matching test below goes red.

test("getProbeReportsForMaterial drops the professor's own preview session", async () => {
  const { client } = buildFakeClient({
    selectSingleReturn: { data: { report_mode: 'named_gaps', probe_payload: { principle_hierarchy: [{ id: 'p1', label: 'Elasticity' }] } }, error: null },
    selectListReturn: {
      data: [
        { session_id: 'prof-preview', user_id: 'prof1', tester_name: 'Prof', probe_completion: 'complete', phase: 'probe_v2_report', disclosed_mode: 'named_gaps', student_share_level: 'named_gaps', probe_principle_gaps: [], probe_prof_report: null },
        { session_id: 's1', user_id: 'student9', tester_name: 'Alex', probe_completion: 'complete', phase: 'probe_v2_report', disclosed_mode: 'named_gaps', student_share_level: 'named_gaps', probe_principle_gaps: [], probe_prof_report: null },
        { session_id: 'anon', user_id: null, tester_name: null, probe_completion: 'complete', phase: 'probe_v2_report', disclosed_mode: 'named_gaps', student_share_level: 'named_gaps', probe_principle_gaps: [], probe_prof_report: null },
      ],
      error: null,
    },
  });
  db.__setMockClient(client);
  const r = await db.getProbeReportsForMaterial('m1', 'prof1');
  assert.deepEqual(r.sessions.map((x) => x.sessionId), ['s1', 'anon'],
    "the owner's own session is dropped; a NULL user_id session is KEPT");
});

// The select has to CARRY user_id or the filter above can never fire — it would
// compare undefined to the owner id, match nothing, and silently keep counting the
// preview. Same shape as the student_share_level contract test above.
// Counter-example: remove `user_id` from the select list → red.
test('getProbeReportsForMaterial selects user_id (the preview filter can fire)', async () => {
  const { client, calls } = buildFakeClient({
    selectSingleReturn: { data: { report_mode: 'named_gaps', probe_payload: {} }, error: null },
    selectListReturn: { data: [], error: null },
  });
  db.__setMockClient(client);
  await db.getProbeReportsForMaterial('m1', 'prof1');
  const sessionsSelect = calls.selects.find((c) => c.table === 'sessions');
  assert.ok(sessionsSelect.fields.includes('user_id'), 'must select user_id');
});

test("getProbeCompletionCounts drops the professor's own preview session", async () => {
  const { client } = buildFakeClient({
    selectListReturn: (ctx) => (ctx.table === 'probe_materials'
      ? { data: [{ material_id: 'm1', title: 'DFS', payload_status: 'published', report_mode: 'named_gaps', created_at: '2026-08-01' }], error: null }
      : {
        data: [
          { material_id: 'm1', user_id: 'prof1', probe_completion: 'complete', phase: 'probe_v2_report', disclosed_mode: 'named_gaps', probe_scored_at: 'x', probe_scoring_started_at: 'x', last_activity: 'x' },
          { material_id: 'm1', user_id: 'student9', probe_completion: 'complete', phase: 'probe_v2_report', disclosed_mode: 'named_gaps', probe_scored_at: 'x', probe_scoring_started_at: 'x', last_activity: 'x' },
          { material_id: 'm1', user_id: null, probe_completion: null, phase: 'probe_v2_active', disclosed_mode: 'named_gaps', probe_scored_at: null, probe_scoring_started_at: null, last_activity: 'x' },
        ],
        error: null,
      }),
  });
  db.__setMockClient(client);
  const r = await db.getProbeCompletionCounts('prof1');
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].sessions.map((x) => x.userId), ['student9', null],
    "the owner's own session is dropped; a NULL user_id session is KEPT");
});

test('getProbeReportsForMaterial returns null for non-owner / unknown material', async () => {
  const { client } = buildFakeClient({ selectSingleReturn: { data: null, error: null } });
  db.__setMockClient(client);
  assert.equal(await db.getProbeReportsForMaterial('m1', 'attacker'), null);
});

// setStudentShareLevel's TESTS ARE DELETED with the function (auto-report,
// 2026-09-01). They pinned the owner-scoped write, the level whitelist, and that
// 'none' was not settable because completion was the floor. There is no write and
// no floor: a completed probe reports in full and the learner sets nothing.
//
// The COLUMN sessions.student_share_level still exists and still holds what 23
// learners chose. If a writer is ever reintroduced, these tests are the shape it
// needs -- but reintroducing one is a consent-model change, not a restoration.

// ── listProbeMaterials (prof hub) ─────────────────────────────────────
test('listProbeMaterials returns the owner\'s materials (newest first), mapped', async () => {
  const { client, calls } = buildFakeClient({
    selectListReturn: { data: [
      { material_id: 'm2', title: 'Unit 2', payload_status: 'published', report_mode: 'named_gaps', course_id: null, created_at: '2026-06-14' },
      { material_id: 'm1', title: null, payload_status: 'ready', report_mode: 'none', course_id: 'c1', created_at: '2026-06-10' },
    ], error: null },
  });
  db.__setMockClient(client);
  const r = await db.listProbeMaterials('prof1');
  assert.equal(r.length, 2);
  // designable joined 2026-09-01 (#344). False here: this fixture carries no
  // probe_payload at all, which is the correct answer for a material that has not
  // carved. The deepEqual stays exact so the next field added has to be looked at.
  assert.deepEqual(r[0], { materialId: 'm2', title: 'Unit 2', status: 'published', reportMode: 'named_gaps', courseId: null, createdAt: '2026-06-14', designable: false, pedagogy: 'gapfinder' });
  assert.equal(r[1].status, 'ready');
  const sel = calls.selects.find((c) => c.table === 'probe_materials');
  assert.equal(sel.where.owner_user_id, 'prof1');
  assert.equal(sel.order.col, 'created_at');
  assert.equal(sel.order.opts.ascending, false);
});

// pedagogy joined 2026-10-27 (challenge mode): which page the student link opens. A
// student's own self-serve interview is practice, never listed as an assignment.
test('listProbeMaterials: a class interview is marked challenge; a self-serve interview is not listed', async () => {
  const { client } = buildFakeClient({ selectListReturn: { data: [
    { material_id: 'c1', payload_status: 'published', probe_config: { pedagogy: 'challenge', audience: 'class' } },
    { material_id: 's1', payload_status: 'published', probe_config: { pedagogy: 'challenge', audience: 'self' } },
  ], error: null } });
  db.__setMockClient(client);
  const r = await db.listProbeMaterials('u1');
  assert.deepEqual(r.map((m) => [m.materialId, m.pedagogy]), [['c1', 'challenge']]);
});

test('listProbeMaterials throws without an owner', async () => {
  const { client } = buildFakeClient();
  db.__setMockClient(client);
  await assert.rejects(() => db.listProbeMaterials(), /ownerUserId is required/);
});

// ── deleteProbeMaterial ───────────────────────────────────────────────
test('deleteProbeMaterial deletes owner-scoped', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.deleteProbeMaterial('m1', 'prof1');
  const d = calls.deletes.find((c) => c.table === 'probe_materials');
  assert.ok(d, 'probe_materials delete must fire');
  assert.equal(d.where.material_id, 'm1');
  assert.equal(d.where.owner_user_id, 'prof1');
});

test('deleteProbeMaterial throws on error', async () => {
  const { client } = buildFakeClient({ deleteReturn: { error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.deleteProbeMaterial('m1', 'prof1'), /deleteProbeMaterial failed/);
});

// ── getPublishedProbeMaterialByCourse (first-session probe gate, mig 031) ──
// Counter-example: filtering payload_status='ready' instead of 'published' → a
// learner probes a decomposed-but-not-prof-approved material. This pins 'published',
// the course scope, and newest-first.
test("getPublishedProbeMaterialByCourse filters published + newest-first, course-scoped", async () => {
  const { client, calls } = buildFakeClient({
    selectListReturn: { data: [{ material_id: 'm9', report_mode: 'named_gaps' }], error: null },
  });
  db.__setMockClient(client);
  const out = await db.getPublishedProbeMaterialByCourse('course1');
  assert.deepEqual(out, { materialId: 'm9', reportMode: 'named_gaps' });
  const sel = calls.selects.find((c) => c.table === 'probe_materials');
  assert.equal(sel.where.course_id, 'course1');
  assert.equal(sel.where.payload_status, 'published');
  assert.equal(sel.order.opts.ascending, false);
  assert.equal(sel.limit, 1);
});

test('getPublishedProbeMaterialByCourse returns null when no published material exists', async () => {
  const { client } = buildFakeClient({ selectListReturn: { data: [], error: null } });
  db.__setMockClient(client);
  assert.equal(await db.getPublishedProbeMaterialByCourse('course1'), null);
});

test('getPublishedProbeMaterialByCourse defaults reportMode to none', async () => {
  const { client } = buildFakeClient({ selectListReturn: { data: [{ material_id: 'm1', report_mode: null }], error: null } });
  db.__setMockClient(client);
  assert.equal((await db.getPublishedProbeMaterialByCourse('c1')).reportMode, 'none');
});

test('getPublishedProbeMaterialByCourse returns null without a courseId', async () => {
  const { client } = buildFakeClient();
  db.__setMockClient(client);
  assert.equal(await db.getPublishedProbeMaterialByCourse(null), null);
});

// ── convertSessionToProbeV2 (first-session probe fork, mig 031) ────────────
// Counter-example: dropping .eq('phase','intake') → a converted/closed session
// could be clobbered back into probe. This pins the writes + the phase guard.
test('convertSessionToProbeV2 sets phase+material_id+disclosed_mode, guarded on phase=intake', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.convertSessionToProbeV2({ sessionId: 's1', materialId: 'm1', disclosedMode: 'named_gaps' });
  const u = calls.updates.find((c) => c.table === 'sessions');
  assert.equal(u.args.phase, 'probe_v2_active');
  assert.equal(u.args.material_id, 'm1');
  assert.equal(u.args.disclosed_mode, 'named_gaps');
  assert.equal(u.where.session_id, 's1');
  assert.equal(u.where.phase, 'intake');
});

test('convertSessionToProbeV2 defaults disclosed_mode to none', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.convertSessionToProbeV2({ sessionId: 's1', materialId: 'm1' });
  assert.equal(calls.updates.find((c) => c.table === 'sessions').args.disclosed_mode, 'none');
});

test('convertSessionToProbeV2 throws without sessionId or materialId', async () => {
  const { client } = buildFakeClient();
  db.__setMockClient(client);
  await assert.rejects(() => db.convertSessionToProbeV2({ sessionId: 's1' }), /required/);
  await assert.rejects(() => db.convertSessionToProbeV2({ materialId: 'm1' }), /required/);
});

test('convertSessionToProbeV2 throws on update error', async () => {
  const { client } = buildFakeClient({ updateReturn: { error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.convertSessionToProbeV2({ sessionId: 's1', materialId: 'm1' }), /convertSessionToProbeV2 failed/);
});

// ── setProjectStage (first-session → normal flip, mig 031) ────────────────
test('setProjectStage updates projects.stage by id', async () => {
  const { client, calls } = buildFakeClient();
  db.__setMockClient(client);
  await db.setProjectStage('p1', 'normal');
  const u = calls.updates.find((c) => c.table === 'projects');
  assert.equal(u.args.stage, 'normal');
  assert.equal(u.where.id, 'p1');
});

test('setProjectStage throws on error', async () => {
  const { client } = buildFakeClient({ updateReturn: { error: { message: 'boom' } } });
  db.__setMockClient(client);
  await assert.rejects(() => db.setProjectStage('p1', 'normal'), /setProjectStage failed/);
});

// ── persistProbeReports: gap classes (migration 078) ──────────────────────
// The Scorer has been emitting gap_classes off the tool schema alone since July
// while agent_scorer.md never mentioned the field. They reached a durable home
// ONLY for project-bound probes (via the onScored memory line); a standalone
// scan dropped them. These pin the write.
test('persistProbeReports writes gap classes when the Scorer emitted them', async () => {
  const { client, calls } = buildFakeClient({});
  db.__setMockClient(client);
  await db.persistProbeReports('s1', {
    student: { s: 1 }, prof: { p: 1 },
    principleGaps: [{ principle_id: 'P8', score: 42 }],
    lectureScore: 47,
    gapClasses: [{ principle_id: 'P8', class: 'term' }],
  });
  const upd = calls.updates.find((c) => c.table === 'sessions');
  assert.deepEqual(upd.args.probe_gap_classes, [{ principle_id: 'P8', class: 'term' }]);
  // Counter-example: dropping the field here is exactly today's bug — a learner who
  // explained overlapping subproblems in their own words gets taught the concept.
});

test('an absent or empty gap_classes is stored as NULL, never []', async () => {
  for (const emitted of [undefined, null, []]) {
    const { client, calls } = buildFakeClient({});
    db.__setMockClient(client);
    await db.persistProbeReports('s1', { student: {}, prof: {}, principleGaps: [], lectureScore: 1, gapClasses: emitted });
    const upd = calls.updates.find((c) => c.table === 'sessions');
    assert.strictEqual(upd.args.probe_gap_classes, null, `failed for ${JSON.stringify(emitted)}`);
  }
  // NULL means "the Scorer asserted no classification". [] would read as "it
  // classified and found none", which is a different claim and would make a
  // Scorer that silently stopped emitting look like a deliberate empty result.
});

// ── blocker #4: the professor's framing + hand edits ──────────────────
// The GUARDS are the whole point of these. A published material's link is in a
// syllabus and learners may be mid-scan; re-carving or reframing under them
// renumbers the ground they are standing on — the same reason decompose-runner
// refuses to re-carve a designed project. Everything else here is bookkeeping.

test('saveProbeClassFraming refuses a published material', async () => {
  const { client, calls } = buildFakeClient({
    selectSingleReturn: { data: { probe_config: { mode: 'gapfinder' }, payload_status: 'published' }, error: null },
  });
  db.__setMockClient(client);
  const ok = await db.saveProbeClassFraming('m1', 'prof1', { classContext: 'CS 111' });
  assert.equal(ok, false);
  assert.equal(calls.updates.length, 0, 'a published material must not even be written to');
});

test('saveProbeClassFraming MERGES into probe_config, never replaces it', async () => {
  // The counter-example: writing `{ class_framing }` flat would drop `mode` and
  // `gapfinder_target_areas`, silently downgrading the material to a mode-less
  // carve — the failure getProbeMaterialForReview's own comment warns about.
  const { client, calls } = buildFakeClient({
    selectSingleReturn: { data: { probe_config: { mode: 'gapfinder', gapfinder_target_areas: 6 }, payload_status: 'ready' }, error: null },
    updateReturn: { error: null },
  });
  db.__setMockClient(client);
  const ok = await db.saveProbeClassFraming('m1', 'prof1', { classContext: 'CS 111' });
  assert.equal(ok, true);
  assert.deepEqual(calls.updates[0].args.probe_config, {
    mode: 'gapfinder', gapfinder_target_areas: 6, class_framing: { classContext: 'CS 111' },
  });
  assert.equal(calls.updates[0].where.owner_user_id, 'prof1');
  assert.deepEqual(calls.updates[0].where.payload_status, { neq: 'published' }, 'the guard rides on the write too');
});

test('saveProbeClassFraming with null framing clears it and keeps the rest', async () => {
  const { client, calls } = buildFakeClient({
    selectSingleReturn: { data: { probe_config: { mode: 'gapfinder', class_framing: { classContext: 'old' } }, payload_status: 'ready' }, error: null },
    updateReturn: { error: null },
  });
  db.__setMockClient(client);
  await db.saveProbeClassFraming('m1', 'prof1', null);
  assert.deepEqual(calls.updates[0].args.probe_config, { mode: 'gapfinder' });
});

test('saveProbeClassFraming on a material that is not yours is a refusal, not a throw', async () => {
  const { client } = buildFakeClient({ selectSingleReturn: { data: null, error: null } });
  db.__setMockClient(client);
  assert.equal(await db.saveProbeClassFraming('m1', 'someone-else', { classContext: 'x' }), false);
});

test('replaceProbePayload writes only on a ready, owner-matched material', async () => {
  const { client, calls } = buildFakeClient({ updateReturn: { data: [{ material_id: 'm1' }], error: null } });
  db.__setMockClient(client);
  assert.equal(await db.replaceProbePayload('m1', 'prof1', { seeds: [] }), true);
  assert.equal(calls.updates[0].where.payload_status, 'ready', 'never a published or in-flight material');
  assert.equal(calls.updates[0].where.owner_user_id, 'prof1');
});

test('replaceProbePayload reports a no-op when the guard refuses', async () => {
  // 0 rows is the INTENDED outcome when the material moved on — the route turns it
  // into a 409 rather than telling the professor his edit was saved when it wasn't.
  const { client } = buildFakeClient({ updateReturn: { data: [], error: null } });
  db.__setMockClient(client);
  assert.equal(await db.replaceProbePayload('m1', 'prof1', { seeds: [] }), false);
});

test('markProbeMaterialDecomposing only moves a ready material', async () => {
  const { client, calls } = buildFakeClient({ updateReturn: { data: [{ material_id: 'm1' }], error: null } });
  db.__setMockClient(client);
  assert.equal(await db.markProbeMaterialDecomposing('m1', 'prof1'), true);
  assert.equal(calls.updates[0].where.payload_status, 'ready');
  assert.deepEqual(calls.updates[0].args, { payload_status: 'decomposing' });
});

test('markProbeMaterialDecomposing cannot pull a published material out from under a class', async () => {
  const { client } = buildFakeClient({ updateReturn: { data: [], error: null } });
  db.__setMockClient(client);
  assert.equal(await db.markProbeMaterialDecomposing('m1', 'prof1'), false);
});

test('getProbeMaterialConfig reports hasSourceText WITHOUT returning the source', async () => {
  // The boolean is what the review screen needs; shipping a professor's whole
  // uploaded document to a browser to answer it would be a payload nobody asked for.
  const { client } = buildFakeClient({
    selectSingleReturn: { data: { probe_payload: {}, payload_status: 'ready', report_mode: 'none', project_id: null, probe_config: null, source_text: 'the whole lecture' }, error: null },
  });
  db.__setMockClient(client);
  const r = await db.getProbeMaterialConfig('m1', 'prof1');
  assert.equal(r.hasSourceText, true);
  assert.equal('sourceText' in r, false, 'the text itself must not cross');
});

// ── #344: the material list reports `designable`, never the carve ────
// The payload IS the answer key. A list endpoint that returned every material's
// carve would be the widest answer-key leak in the product, so the query reads it
// only to answer a boolean and the mapper drops it.

test('listProbeMaterials reports designable and NEVER returns the payload', async () => {
  const { client } = buildFakeClient({
    selectListReturn: {
      data: [
        { material_id: 'm1', title: 'New carve', payload_status: 'ready', report_mode: 'none', course_id: null, created_at: 'now',
          probe_payload: { decomposition: [{ unit_id: 'u1' }], depth_target: 'SECRET DEPTH' }, source_text: 'the lecture' },
        { material_id: 'm2', title: 'Legacy carve', payload_status: 'ready', report_mode: 'none', course_id: null, created_at: 'now',
          probe_payload: { principle_hierarchy: [], seeds: [{ answer: 'SECRET ANSWER' }] }, source_text: 'the lecture' },
        { material_id: 'm3', title: 'No source', payload_status: 'ready', report_mode: 'none', course_id: null, created_at: 'now',
          probe_payload: { decomposition: [{ unit_id: 'u1' }] }, source_text: null },
      ],
      error: null,
    },
  });
  db.__setMockClient(client);
  const rows = await db.listProbeMaterials('prof1');

  assert.equal(rows[0].designable, true, 'a new-shape carve with a source is designable');
  assert.equal(rows[1].designable, false, 'a legacy flat carve is not');
  assert.equal(rows[2].designable, false, 'no source text means no re-carve, so no session');

  const serialised = JSON.stringify(rows);
  assert.equal(serialised.includes('SECRET ANSWER'), false, 'no seed answer may reach a list response');
  assert.equal(serialised.includes('SECRET DEPTH'), false);
  assert.equal('probe_payload' in rows[0], false);
  assert.equal('probePayload' in rows[0], false);
});

// ── challenge self-serve firewall (ruling #164 item 9) ────────────────────
// The "owner" of a student's own practice interview is the test-taker. Every caller of
// getProbeMaterialConfig is professor tooling that can hand out the answer key, so a
// self-serve challenge must read as not-found; a professor's class challenge still loads.
test('getProbeMaterialConfig: a self-serve challenge reads as not-found; a class challenge and Gap-Finder still load', async () => {
  const row = (probe_config) => ({ data: { probe_payload: { reference_solution: 'SECRET' }, payload_status: 'published', report_mode: 'none', project_id: null, probe_config, source_text: null, title: 't' }, error: null });
  db.__setMockClient(buildFakeClient({ selectSingleReturn: row({ pedagogy: 'challenge', audience: 'self' }) }).client);
  assert.equal(await db.getProbeMaterialConfig('m1', 'student'), null);
  db.__setMockClient(buildFakeClient({ selectSingleReturn: row({ pedagogy: 'challenge', audience: 'class' }) }).client);
  assert.ok(await db.getProbeMaterialConfig('m1', 'prof'));
  db.__setMockClient(buildFakeClient({ selectSingleReturn: row(null) }).client);
  assert.ok(await db.getProbeMaterialConfig('m1', 'prof'));
  // COUNTER-EXAMPLE: drop the firewall and GET /api/probe/v2/material/:id/payload hands a
  // student the reference solution of the interview they are about to take.
});
