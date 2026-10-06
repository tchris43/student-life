// @covers L8 (seeded from risk_register.md — claim not yet confirmed by a human)
// CONTRACT TEST — POST /api/probe/v2/start's resume-vs-mint branch (2026-08-24).
//
// The surface: /start is read by public/probe.html's begin() and by the browser
// specs, and its answer decides whether a learner continues their scan or restarts
// it. The invariant this file pins:
//
//   same user + same material + an UNFINISHED scan  =>  the SAME session id comes
//   back (resumed:true, nothing minted), and the disclosure it reports is the one
//   that session was LOCKED to at its own mint — never the material's current
//   report mode.
//
// 2026-10-05 (Taylor, rulings #75/#84/#85): a FINISHED scan with a real report
// (probe_v2_report) now ALSO comes back instead of minting; only an INCOMPLETE
// ending mints a new attempt. The old "finished re-entry mints" test below was
// flipped to pin that, and the query-shape test now pins the widened lookup
// (db.getOwnProbeSessionForMaterial, renamed from getActiveProbeSessionForMaterial).
// The symptom-level pin lives in tests/verify/probe-link-starts-over.test.js.
//
// Why it exists: before this, /start minted unconditionally, so a learner who
// closed the tab and re-opened the professor's link restarted at question 1 and
// left the half-finished session orphaned (43 such rows in the live DB on
// 2026-08-24, 31 of them duplicate (user, material) pairs). The privacy half is the
// silent-expensive one — a professor who raises a material's report mode mid-term
// must NOT retroactively widen what an already-running scan discloses.
//
// COUNTER-EXAMPLE (both halves actually run, 2026-08-24):
//   - Delete the `if (existing)` block in server.js  -> 4 red (every resume case;
//     a fresh id is minted each call). The three mint-is-correct cases stay green,
//     which is what shows the tests are reading the branch and not just the route.
//   - Keep the block but swap `existing.disclosedMode` for `payloadRow.reportMode`
//     -> exactly the 2 report-mode-changed tests go red, all 9 others green. That
//     is the privacy invariant on its own, isolated from the resume behaviour.
//
// Run: node --test tests/unit/probe-start-resume-contract.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');

// HERMETIC GUARD — same reasoning as probe-v2-funnel.test.js: clearing the
// credentials makes db.js's lazy getClient() return null, so any db call nobody
// stubbed takes its no-database branch instead of reaching the live project.
const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const KEYS = ['isEnabled', 'getProbeStartAgreements', 'getProbePayload', 'mintProbeV2Session', 'getOwnProbeSessionForMaterial'];
const ORIGINAL = {};
for (const k of KEYS) ORIGINAL[k] = db[k];
function restoreDb() { Object.assign(db, ORIGINAL); }

let server;
let baseUrl;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); }); });
});
test.after(() => {
  restoreDb();
  if (REAL_DB_ENV.url) process.env.SUPABASE_URL = REAL_DB_ENV.url;
  if (REAL_DB_ENV.key) process.env.SUPABASE_SERVICE_KEY = REAL_DB_ENV.key;
  return new Promise((r) => server.close(r));
});

function start(materialId, userId = 'u1') {
  return fetch(`${baseUrl}/api/probe/v2/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ materialId }),
  });
}

// A stateful stand-in for the sessions table: mints append here, and the lookup
// applies the same user/material/phase filter the real query does (whose own shape
// is pinned separately at the bottom of this file).
const ACTIVE_PHASES = ['probe_v2_active', 'probe_v2_scoring'];
function installFakeSessions({ reportMode = 'none' } = {}) {
  const rows = [];
  const state = { rows, reportMode, status: 'published' };
  db.isEnabled = () => true;
  db.getProbePayload = async () => ({ payload: { seeds: [] }, status: state.status, reportMode: state.reportMode });
  db.getProbeStartAgreements = async () => ({ terms: true, consent: true }); // ruling #94 gate: on file (pinned in probe-starts-without-consent.test.js)
  db.mintProbeV2Session = async ({ sessionId, userId, materialId, disclosedMode }) => {
    rows.push({ sessionId, userId, materialId, disclosedMode, phase: 'probe_v2_active' });
  };
  // Mirrors db.getOwnProbeSessionForMaterial: the NEWEST row decides (ruling #86) —
  // unfinished or report comes back, incomplete reads as nothing.
  db.getOwnProbeSessionForMaterial = async (userId, materialId) => {
    const newest = rows.filter((r) => r.userId === userId && r.materialId === materialId).pop();
    const hit = newest && (ACTIVE_PHASES.includes(newest.phase) || newest.phase === 'probe_v2_report') ? newest : null;
    return hit ? { sessionId: hit.sessionId, phase: hit.phase, disclosedMode: hit.disclosedMode || 'none' } : null;
  };
  return state;
}

// ── THE INVARIANT ────────────────────────────────────────────────────────────
test('unfinished scan for the same user+material comes back, and nothing is minted', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions();

  const first = await start('m1');
  assert.equal(first.status, 200);
  const a = await first.json();
  assert.ok(a.sessionId, 'first call mints');
  assert.equal(a.resumed, false, 'a fresh mint is not a resume');
  assert.equal(state.rows.length, 1);

  const second = await start('m1');
  assert.equal(second.status, 200);
  const b = await second.json();
  assert.equal(b.sessionId, a.sessionId, 'SAME session id — the learner keeps their scan');
  assert.equal(b.resumed, true, 'resumed:true is what tells probe.html not to re-open the diagnostic');
  assert.equal(state.rows.length, 1, 'no second session was minted — nothing is orphaned');
});

// ── THE SILENT-EXPENSIVE ONE: report mode changed between the two calls ──────
test('report mode RAISED mid-scan: the resumed session keeps its original disclosure', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions({ reportMode: 'none' });

  const a = await (await start('m1')).json();
  assert.equal(a.disclosure, undefined, 'minted under none -> no notice shown');
  assert.equal(state.rows[0].disclosedMode, 'none', 'locked at mint');

  // The professor turns the material's report mode up mid-term.
  state.reportMode = 'named_gaps';

  const b = await (await start('m1')).json();
  assert.equal(b.sessionId, a.sessionId);
  assert.equal(b.resumed, true);
  assert.equal(b.disclosure, undefined,
    'PRIVACY INVARIANT: a running scan minted under none must not start disclosing named gaps');
  assert.equal(state.rows.length, 1);
});

test('report mode LOWERED mid-scan: the resumed session still reports what it locked', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions({ reportMode: 'named_gaps' });

  const a = await (await start('m1')).json();
  assert.equal(a.disclosure.mode, 'named_gaps');

  state.reportMode = 'none';

  const b = await (await start('m1')).json();
  assert.equal(b.sessionId, a.sessionId);
  assert.ok(b.disclosure, 'the notice must survive — the learner was already told this session shares gaps');
  assert.equal(b.disclosure.mode, 'named_gaps', 'the LOCKED mode, not the material current one');
  assert.ok(b.disclosure.notice, 'and it carries the matching learner-facing notice');
});

// ── THE PUBLISH GATE MUST NOT LOCK OUT A SCAN ALREADY RUNNING ───────────────
// The gate exists to stop a NEW scan on an unready material. It ran before the
// resume lookup, so a professor re-decomposing a material mid-term (savePayload
// drops payload_status back to 'ready', db.js) locked every learner with a scan in
// flight out of their own session with 'probe_not_ready'. The Prober itself does not
// care — its getPayload dep reads probe_payload without checking status
// (server.js) — so the only thing standing between the learner and their
// half-finished scan was the order of two checks in this handler.
// Counter-example: move the publish gate back above the resume lookup -> this 409s.
test('an in-flight scan resumes even while the material is being re-decomposed', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions();

  const a = await (await start('m1')).json();          // minted while published
  state.status = 'ready';                              // prof re-decomposes: no longer published

  const res = await start('m1');
  assert.equal(res.status, 200, 'the learner must not be locked out of a scan already running');
  const b = await res.json();
  assert.equal(b.sessionId, a.sessionId);
  assert.equal(b.resumed, true);
  assert.equal(state.rows.length, 1);
});

test('the publish gate still blocks a NEW scan on an unready material', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions();
  state.status = 'ready';                              // never published

  const res = await start('m1');
  assert.equal(res.status, 409, 'no existing scan → the gate still applies');
  assert.equal((await res.json()).error, 'probe_not_ready');
  assert.equal(state.rows.length, 0, 'nothing minted');
});

// ── THE OTHER SIDE: when a mint is still correct ─────────────────────────────
// FLIPPED 2026-10-05 (rulings #75/#84/#85). This used to pin "a finished scan
// mints a new attempt"; Taylor reversed that — a real report is the student's
// probe, and Begin must take them back to it.
test('a FINISHED scan with a report comes back — re-entry does NOT mint', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions();

  const a = await (await start('m1')).json();
  state.rows[0].phase = 'probe_v2_report';           // scan completed + scored

  const b = await (await start('m1')).json();
  assert.equal(b.sessionId, a.sessionId, 'a finished report is handed back, not a second attempt');
  assert.equal(b.resumed, true);
  assert.equal(state.rows.length, 1);
});

test('an INCOMPLETE (abandoned-and-closed) scan does not resume either', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions();
  const a = await (await start('m1')).json();
  state.rows[0].phase = 'probe_v2_incomplete';
  const b = await (await start('m1')).json();
  assert.notEqual(b.sessionId, a.sessionId);
  assert.equal(state.rows.length, 2);
});

test('scope: another learner, and another material, each get their own session', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions();

  const mine = await (await start('m1', 'u1')).json();
  const theirs = await (await start('m1', 'u2')).json();
  assert.notEqual(theirs.sessionId, mine.sessionId, 'u2 must never be handed u1 scan');
  assert.equal(theirs.resumed, false);

  const other = await (await start('m2', 'u1')).json();
  assert.notEqual(other.sessionId, mine.sessionId, 'a different material is a different scan');
  assert.equal(state.rows.length, 3);
});

test('mid-SCORING counts as unfinished — it resumes rather than minting a duplicate', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions();
  const a = await (await start('m1')).json();
  state.rows[0].phase = 'probe_v2_scoring';          // answer in, Scorer in flight
  const b = await (await start('m1')).json();
  assert.equal(b.sessionId, a.sessionId, 'a learner refreshing during scoring returns to their own session');
  assert.equal(b.resumed, true);
  assert.equal(state.rows.length, 1);
});

// ── THE QUERY ITSELF (db.getOwnProbeSessionForMaterial) ───────────────────
// The endpoint tests above stub this function; these pin the real one's filter, so
// the two halves of the contract are both covered.
test('getOwnProbeSessionForMaterial filters by owner, material and resumable phase', async () => {
  const seen = [];
  db.__setMockClient({
    from() {
      return {
        select(fields) {
          const ctx = { fields, where: {} };
          const builder = {
            eq(col, val) { ctx.where[col] = val; return builder; },
            in(col, arr) { ctx.where[col] = { in: arr }; return builder; },
            is(col, val) { ctx.where[col] = { is: val }; return builder; },
            order(col, opts) { ctx.order = { col, opts }; return builder; },
            limit(n) { ctx.limit = n; return builder; },
            then(resolve) {
              seen.push(ctx);
              resolve({ data: [{ session_id: 's-9', phase: 'probe_v2_active', disclosed_mode: 'named_gaps' }], error: null });
            },
          };
          return builder;
        },
      };
    },
  });
  const out = await db.getOwnProbeSessionForMaterial('u1', 'm1');
  assert.deepEqual(out, { sessionId: 's-9', phase: 'probe_v2_active', disclosedMode: 'named_gaps' });
  const q = seen[0];
  assert.equal(q.where.user_id, 'u1', 'OWNERSHIP FILTER — without it a learner could be handed another learner scan');
  assert.equal(q.where.material_id, 'm1');
  // All four phases: the NEWEST row decides (ruling #86); an incomplete newest
  // reads back as null so /start mints. Standalone only (ruling #89).
  assert.deepEqual(q.where.phase, { in: ['probe_v2_active', 'probe_v2_scoring', 'probe_v2_report', 'probe_v2_incomplete'] });
  assert.deepEqual(q.where.project_id, { is: null }, 'a project probe must never answer the class link');
  assert.equal(q.order.col, 'created_at');
  assert.equal(q.order.opts.ascending, false, 'newest first');
  assert.equal(q.limit, 1);
  db.__setMockClient(null);
});

// A one-row list builder for the fail-soft cases below.
function listClient(result) {
  return {
    from: () => ({
      select: () => {
        const b = {
          eq: () => b, in: () => b, is: () => b, order: () => b, limit: () => b,
          then: (r) => r(result),
        };
        return b;
      },
    }),
  };
}

test('getOwnProbeSessionForMaterial: null disclosed_mode reads back as none', async () => {
  db.__setMockClient(listClient({ data: [{ session_id: 's-1', phase: 'probe_v2_active', disclosed_mode: null }], error: null }));
  const out = await db.getOwnProbeSessionForMaterial('u1', 'm1');
  assert.equal(out.disclosedMode, 'none', 'a pre-disclosed_mode row must not resume as an unknown mode');
  db.__setMockClient(null);
});

// FLIPPED 2026-10-05 (ruling #88): an error used to read back as null, so /start
// minted a second attempt on a database blip. Now an error THROWS (/start refuses)
// and only "no rows" is null.
test('getOwnProbeSessionForMaterial: an error THROWS (never reads as "nothing"); no rows is null', async () => {
  db.__setMockClient(listClient({ data: null, error: { message: 'boom' } }));
  await assert.rejects(() => db.getOwnProbeSessionForMaterial('u1', 'm1'), (e) => e.code === 'PROBE_LOOKUP_FAILED');
  db.__setMockClient(null);

  db.__setMockClient(listClient({ data: [], error: null }));
  assert.equal(await db.getOwnProbeSessionForMaterial('u1', 'm1'), null);
  db.__setMockClient(null);
});

test('getOwnProbeSessionForMaterial: missing user or material never queries', async () => {
  let queried = false;
  const c = listClient({ data: [], error: null });
  db.__setMockClient({ from: (...a) => { queried = true; return c.from(...a); } });
  assert.equal(await db.getOwnProbeSessionForMaterial(null, 'm1'), null);
  assert.equal(await db.getOwnProbeSessionForMaterial('u1', null), null);
  assert.equal(queried, false);
  db.__setMockClient(null);
});
