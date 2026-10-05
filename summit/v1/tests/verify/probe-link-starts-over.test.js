// @covers L25
//
// REPORTED (staging, 2026-10-05): a signed-in student who re-opens the professor's
// probe link (/probe.html?materialId=..., no ?sessionId) always lands on the START
// screen — the disclosure, "The name your professor knows you by", Begin.
//   - With an UNFINISHED probe: Begin does resume it, but they had to re-enter their
//     name on what looks like a brand-new start.
//   - With a FINISHED probe (a real report): Begin mints a SECOND attempt, because
//     the lookup behind /api/probe/v2/start deliberately skipped terminal phases.
//
// THE CONTRACT (Taylor, rulings ledger #75, #84, #85):
//   1. Opening the link takes the student back to THEIR probe. Unfinished -> resume
//      exactly where they left off, without re-asking the name. Finished with a real
//      report (phase probe_v2_report) -> their normal report.
//   2. Ended "incomplete" (too short to map) -> re-opening starts a NEW attempt.
//   3. Both unfinished and finished on file (legacy duplicates) -> unfinished wins.
//   4. Never a fresh start screen for a probe the student already has answers in.
// Invariants kept: ownership on every lookup; a resumed session reports its OWN
// locked disclosed_mode; a failed lookup falls back to today's start screen.
//
// HOW THIS READS THE REAL CODE. The server half runs the real route AND the real
// db.js query against an in-memory `sessions` table (db.__setMockClient), so the
// phase filter that caused the bug is exercised, not stubbed. The page half lifts
// the entry function out of the shipped probe.html and runs it with fakes.
//
// RED-BEFORE-GREEN (2026-10-05): against the unfixed code the finished-report /start
// case mints a second session, the read-only lookup endpoint does not exist, and
// probe.html has no entry router — so the page shows the start screen.

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../../db.js');
const { app } = require('../../server.js');

const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const ORIGINAL = { getProbePayload: db.getProbePayload };

// ── An in-memory `sessions` table behind a supabase-js-shaped client ──────────
let clock = 0;
function makeSessionsClient() {
  const tables = { sessions: [] };
  const client = {
    tables,
    from(table) {
      const rows = tables[table] || (tables[table] = []);
      return {
        upsert(row) {
          if (!rows.some((r) => r.session_id === row.session_id)) rows.push({ ...row, created_at: ++clock });
          return Promise.resolve({ data: null, error: null });
        },
        select() {
          const filters = [];
          let order = null;
          let limit = Infinity;
          const run = () => {
            let out = rows.filter((r) => filters.every((f) => f(r)));
            if (order) out = out.slice().sort((a, b) => (order.asc ? 1 : -1) * (a[order.col] - b[order.col]));
            return out.slice(0, limit);
          };
          const b = {
            eq(col, val) { filters.push((r) => r[col] === val); return b; },
            in(col, arr) { filters.push((r) => arr.includes(r[col])); return b; },
            order(col, opts) { order = { col, asc: !(opts && opts.ascending === false) }; return b; },
            limit(n) { limit = n; return b; },
            maybeSingle() { return Promise.resolve({ data: run()[0] || null, error: null }); },
            single() { return Promise.resolve({ data: run()[0] || null, error: null }); },
            then(resolve, reject) { return Promise.resolve({ data: run(), error: null }).then(resolve, reject); },
          };
          return b;
        },
      };
    },
  };
  return client;
}

let fake;
function install({ reportMode = 'none' } = {}) {
  fake = makeSessionsClient();
  db.__setMockClient(fake);
  const state = { reportMode };
  db.getProbePayload = async () => ({ payload: { seeds: [] }, status: 'published', reportMode: state.reportMode });
  return state;
}
function restore() { db.__setMockClient(null); Object.assign(db, ORIGINAL); }
const sessions = () => fake.tables.sessions;
const setPhase = (id, phase) => { sessions().find((r) => r.session_id === id).phase = phase; };

let server;
let baseUrl;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); }); });
});
test.after(() => {
  restore();
  if (REAL_DB_ENV.url) process.env.SUPABASE_URL = REAL_DB_ENV.url;
  if (REAL_DB_ENV.key) process.env.SUPABASE_SERVICE_KEY = REAL_DB_ENV.key;
  return new Promise((r) => server.close(r));
});

async function start(materialId, userId = 'u1') {
  const res = await fetch(`${baseUrl}/api/probe/v2/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ materialId }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function mine(materialId, userId = 'u1') {
  const headers = userId ? { 'X-Test-User-Id': userId } : {};
  const res = await fetch(`${baseUrl}/api/probe/v2/my-session?materialId=${encodeURIComponent(materialId)}`, { headers });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

// ── SERVER: Begin after a finished report must not mint a second attempt ─────
test('finished with a real report: Begin hands back THAT session, nothing new is minted', async (t) => {
  t.after(restore);
  install();
  const a = (await start('m1')).body;
  setPhase(a.sessionId, 'probe_v2_report');

  const b = await start('m1');
  assert.equal(b.status, 200);
  assert.equal(b.body.sessionId, a.sessionId, 'the student is handed their finished probe, not a new attempt');
  assert.equal(b.body.resumed, true, 'resumed:true is what routes probe.html to /result and the report');
  assert.equal(sessions().length, 1, 'no second attempt was minted');
});

test('finished report: the resumed answer carries the session OWN locked disclosure', async (t) => {
  t.after(restore);
  const state = install({ reportMode: 'named_gaps' });
  const a = (await start('m1')).body;
  setPhase(a.sessionId, 'probe_v2_report');
  state.reportMode = 'none';                         // prof lowers the mode afterwards

  const b = (await start('m1')).body;
  assert.equal(b.sessionId, a.sessionId);
  assert.ok(b.disclosure, 'the locked notice survives');
  assert.equal(b.disclosure.mode, 'named_gaps', 'LOCKED mode, never the material current one');
});

test('ended incomplete: re-opening starts a NEW attempt (mints, as today)', async (t) => {
  t.after(restore);
  install();
  const a = (await start('m1')).body;
  setPhase(a.sessionId, 'probe_v2_incomplete');

  const b = (await start('m1')).body;
  assert.notEqual(b.sessionId, a.sessionId);
  assert.equal(b.resumed, false);
  assert.equal(sessions().length, 2);
});

test('legacy duplicates: an unfinished scan wins over a newer finished one', async (t) => {
  t.after(restore);
  install();
  // Seed directly: an older unfinished scan, then a newer finished one.
  fake.tables.sessions.push(
    { session_id: 'probe-v2-old-active', user_id: 'u1', material_id: 'm1', phase: 'probe_v2_active', disclosed_mode: 'none', created_at: ++clock },
    { session_id: 'probe-v2-new-report', user_id: 'u1', material_id: 'm1', phase: 'probe_v2_report', disclosed_mode: 'none', created_at: ++clock },
  );
  const b = (await start('m1')).body;
  assert.equal(b.sessionId, 'probe-v2-old-active');
  assert.equal(b.resumed, true);
});

// ── SERVER: a read-only "which probe of mine is this link?" for page load ────
test('lookup on page load: returns my unfinished probe, and never mints', async (t) => {
  t.after(restore);
  install();
  const a = (await start('m1')).body;
  const r = await mine('m1');
  assert.equal(r.status, 200, 'the page needs a read-only lookup it can call on load');
  assert.equal(r.body.sessionId, a.sessionId);
  assert.equal(sessions().length, 1, 'a page load must never create a session');
});

test('lookup on page load: returns my finished report; null when only an incomplete exists', async (t) => {
  t.after(restore);
  install();
  const a = (await start('m1')).body;
  setPhase(a.sessionId, 'probe_v2_report');
  assert.equal((await mine('m1')).body.sessionId, a.sessionId, 'finished -> their report');

  const c = (await start('m2')).body;
  setPhase(c.sessionId, 'probe_v2_incomplete');
  const r = await mine('m2');
  assert.equal(r.status, 200);
  assert.equal(r.body.sessionId, null, 'incomplete -> nothing to return to; the page shows the start screen');
});

test('lookup on page load: ownership — another student gets nothing; signed out is 401', async (t) => {
  t.after(restore);
  install();
  await start('m1', 'u1');
  const theirs = await mine('m1', 'u2');
  assert.equal(theirs.status, 200);
  assert.equal(theirs.body.sessionId, null, 'u2 must never be handed u1 probe');
  const out = await mine('m1', null);
  assert.equal(out.status, 401);
});

// ── PAGE: the link must route to the student's own probe before the start screen
function liftAsync(source, name) {
  const sig = `\n    async function ${name}(`;
  const start = source.indexOf(sig);
  if (start === -1) throw new Error(`probe.html has no "async function ${name}" — the link-entry router is missing`);
  const end = source.indexOf('\n    }\n', start);
  return source.slice(start, end + '\n    }'.length);
}
const PROBE_HTML = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'probe.html'), 'utf8').replace(/\r\n/g, '\n');

function loadRouter() {
  return new Function(
    'window', 'materialId', 'stampSessionUrl', 'enterResumedSession', 'showFreshStart',
    `${liftAsync(PROBE_HTML, 'enterFromProbeLink')}\nreturn enterFromProbeLink;`,
  );
}
function runRouter(fetchImpl) {
  const calls = { resumed: [], fresh: 0, stamped: [], urls: [] };
  const win = { authedFetch: async (url) => { calls.urls.push(url); return fetchImpl(url); } };
  const fn = loadRouter()(win, 'm1',
    (id) => calls.stamped.push(id),
    async (id) => { calls.resumed.push(id); },
    () => { calls.fresh += 1; });
  return fn().then(() => calls);
}
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('page: a student with a probe on file goes straight to it — no start screen', async () => {
  const calls = await runRouter(() => json(200, { sessionId: 'probe-v2-mine' }));
  assert.deepEqual(calls.resumed, ['probe-v2-mine'], 'routes into their own session (resume or report)');
  assert.equal(calls.fresh, 0, 'the start screen (and its name question) is not shown');
  assert.ok(calls.urls[0].includes('materialId=m1'));
});

test('page: nothing on file, signed out, or the lookup fails -> today start screen', async () => {
  for (const f of [
    () => json(200, { sessionId: null }),
    () => json(401, { error: 'sign_in_required' }),
    () => json(500, { error: 'internal' }),
    () => { throw new Error('network'); },
  ]) {
    const calls = await runRouter(f);
    assert.equal(calls.fresh, 1, 'fail-safe: the start screen');
    assert.deepEqual(calls.resumed, [], 'and never someone else session');
  }
});

test('page boot: a link with materialId and no sessionId goes through the router', () => {
  const boot = PROBE_HTML.slice(PROBE_HTML.indexOf('\n    if (resumeSessionId) {'));
  assert.match(boot.slice(0, 800), /enterFromProbeLink\(\)/, 'the boot must call the router instead of painting the start screen');
});
