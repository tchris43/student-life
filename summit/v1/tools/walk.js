#!/usr/bin/env node
// walk — drive a course session on STAGING over HTTP, without a browser (B3, 2026-11-13).
//
// Lets the Verifier (Claude chat) walk a course item the way a student would, through the
// same endpoints the browser uses, at a fraction of the cost of a browser walk.
//
//   node tools/walk.js mint                                   sign in as claudewalk; prints the user id
//   node tools/walk.js start <courseId> <itemId>              get-or-create the student's copy → project id
//   node tools/walk.js turn <projectId> "<text>" [--new]      send one learner turn; prints the reply + state
//                                                             (no text = the kickoff 'Begin.'; --new = fresh session)
//   node tools/walk.js state <sessionId>                      the session's phase/state
//   node tools/walk.js score <sessionId>                      end + score the session (paid; refused with --dry)
//   add --dry to any command: runs against a LOCAL server in mock-AI mode (no model call, no API key)
//
// EDGE TOOL, not product code. It adds no server route and nothing reachable on prod.
//
// Auth (Taylor's ruling, 2026-11-13): it MINTS a claudewalk session with the STAGING
// Supabase service key from summit/v1/.env.pilot — a magic-link token generated and
// verified in-process. It never reads, stores or sends a password.
//
// Hides: the staging-only guard, how the session is minted, the SSE stream format, and
// the per-project transcript the browser would normally keep in memory (kept here in the
// OS temp dir, never in the repo).
//
// AUDIT: a live (non --dry) `turn` or `score` calls the real tutor/scorer on staging and
// COSTS MONEY. Batch rule: ask Taylor before any live run.
// AUDIT: the access token is cached in the OS temp dir for an hour (Supabase's default
// expiry). It is a staging-only token for the claudewalk test account.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const STAGING_HOST = 'summit-staging-qgb7.onrender.com';
const STAGING_BASE = `https://${STAGING_HOST}`;
const STATE_DIR = path.join(os.tmpdir(), 'summit-walk');
const KICKOFF = 'Begin.';

// ---- the staging-only guard -------------------------------------------------------
// The ONLY base URLs allowed: the staging host over https, or — in dry mode only — the
// loopback server this tool started itself.
function assertStagingBase(base, { dryLocal = false } = {}) {
  let u;
  try { u = new URL(base); } catch (_) { throw new Error(`refusing: not a URL: ${base}`); }
  if (u.protocol === 'https:' && u.hostname === STAGING_HOST && !u.port) return u.origin;
  if (dryLocal && u.protocol === 'http:' && u.hostname === '127.0.0.1') return u.origin;
  throw new Error(`refusing: ${u.origin} is not the staging host (${STAGING_HOST})`);
}

// ---- minting a session (no password) ----------------------------------------------
// env: { PILOT_DB_URL, PILOT_DB_SERVICE_KEY, PILOT_DB_ANON_KEY } (staging) and
// prodSupabaseUrl (from .env) so a mix-up can never mint against production.
async function mintSession({ env, prodSupabaseUrl, email, createClient }) {
  const url = env.PILOT_DB_URL;
  if (!url || !env.PILOT_DB_SERVICE_KEY || !env.PILOT_DB_ANON_KEY) throw new Error('staging Supabase keys missing (.env.pilot)');
  if (prodSupabaseUrl && url.replace(/\/$/, '') === prodSupabaseUrl.replace(/\/$/, '')) throw new Error('refusing: .env.pilot points at the production database');
  const admin = createClient(url, env.PILOT_DB_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const who = email || await findClaudewalkEmail(admin);
  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email: who });
  if (linkErr || !link || !link.properties || !link.properties.hashed_token) throw new Error(`generateLink failed: ${linkErr ? linkErr.message : 'no token'}`);
  const anon = createClient(url, env.PILOT_DB_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await anon.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
  if (error || !data || !data.session) throw new Error(`verifyOtp failed: ${error ? error.message : 'no session'}`);
  return { accessToken: data.session.access_token, expiresAt: data.session.expires_at, userId: data.session.user.id };
}

async function findClaudewalkEmail(admin) {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw new Error(`listUsers failed: ${error.message}`);
  const hits = data.users.filter((u) => /\+claudewalk@/.test(u.email || ''));
  if (hits.length !== 1) throw new Error(`expected exactly one +claudewalk@ account on staging, found ${hits.length} (pass --email)`);
  return hits[0].email;
}

// ---- HTTP -------------------------------------------------------------------------
async function call(fetchFn, base, token, method, route, body) {
  const res = await fetchFn(base + route, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res;
}

async function startCourseItem({ fetchFn, base, token, courseId, itemId }) {
  const res = await call(fetchFn, base, token, 'POST', `/api/courses/${encodeURIComponent(courseId)}/items/${encodeURIComponent(itemId)}/start`);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.copyId) throw new Error(`start failed: ${res.status} ${json.error || ''}`.trim());
  return { projectId: json.copyId, created: !!json.created };
}

// Parse an SSE body ("data: {...}\n\n" frames) into events.
function parseSse(text) {
  const events = [];
  for (const frame of String(text).split(/\n\n/)) {
    const line = frame.split('\n').find((l) => l.startsWith('data: '));
    if (!line) continue;
    try { events.push(JSON.parse(line.slice(6))); } catch (_) { /* keep-alive / junk */ }
  }
  return events;
}

// One learner turn. history = the transcript so far ([{role, content}]), exactly as the
// browser keeps it; the server is stateless about it. Returns the tutor's reply, every
// non-token event (by type), and the session state read back afterwards.
async function sendTurn({ fetchFn, base, token, projectId, sessionId, history, text }) {
  const messages = [...history, { role: 'user', content: text || KICKOFF }];
  const res = await call(fetchFn, base, token, 'POST', '/api/chat', {
    messages, sessionId, projectId, consent: true, testerName: 'claudewalk', bypassCurriculum: false, probe: false,
  });
  const raw = await res.text();
  if (!res.ok) { let j = {}; try { j = JSON.parse(raw); } catch (_) {} throw new Error(`chat failed: ${res.status} ${j.error || j.message || raw.slice(0, 200)}`); }
  const events = parseSse(raw);
  const done = events.find((e) => e.type === 'done');
  const reply = done && typeof done.fullResponse === 'string'
    ? done.fullResponse
    : events.filter((e) => e.type === 'token').map((e) => e.content || '').join('');
  const other = events.filter((e) => e.type !== 'token' && e.type !== 'ping').map((e) => e.type);
  const state = await readState({ fetchFn, base, token, sessionId });
  return { reply, events: other, state, history: [...messages, { role: 'assistant', content: reply }] };
}

async function readState({ fetchFn, base, token, sessionId }) {
  const res = await call(fetchFn, base, token, 'GET', `/api/my-sessions/${encodeURIComponent(sessionId)}`);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { error: res.status };
  return json.meta || json;
}

async function scoreSession({ fetchFn, base, token, sessionId }) {
  const res = await call(fetchFn, base, token, 'POST', '/api/session/score', { sessionId });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`score failed: ${res.status} ${json.error || ''}`.trim());
  return json;
}

// ---- local state (OS temp dir, never the repo) -------------------------------------
function readJsonFile(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; } }
function writeJsonFile(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 2)); }
const transcriptFile = (projectId, dry) => path.join(STATE_DIR, `${dry ? 'dry-' : ''}${projectId}.json`);

// ---- dry mode: a local server in mock-AI mode ----------------------------------------
// The env the local server runs with. TEST_MOCK_ANTHROPIC=1 makes /api/chat answer
// 'MOCK_REPLY'; the API key is REMOVED so any path the mock does not cover fails
// instead of spending. Interest hooks stay off (RENDER_GIT_BRANCH unset).
function dryServerEnv(env, pilot) {
  const out = { ...env, TEST_MOCK_ANTHROPIC: '1', SUPABASE_URL: pilot.PILOT_DB_URL, SUPABASE_SERVICE_KEY: pilot.PILOT_DB_SERVICE_KEY, ANTHROPIC_API_KEY: '' };
  delete out.RENDER_GIT_BRANCH;
  delete out.INTEREST_HOOKS_ENABLED;
  return out;
}

async function startDryServer(pilot) {
  Object.assign(process.env, dryServerEnv(process.env, pilot));
  const server = require('../server.js');
  const app = server.app || server;
  const http = require('http');
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((r) => srv.close(r)) };
}

// ---- CLI --------------------------------------------------------------------------
async function main(argv, deps = {}) {
  const log = deps.log || console.log;
  const fetchFn = deps.fetch || fetch;
  const dotenv = require('dotenv');
  const v1 = path.join(__dirname, '..');
  const pilot = deps.pilotEnv || dotenv.parse(fs.readFileSync(path.join(v1, '.env.pilot')));
  const prodUrl = deps.prodSupabaseUrl !== undefined ? deps.prodSupabaseUrl : (dotenv.parse(fs.readFileSync(path.join(v1, '.env'))).SUPABASE_URL || '');
  const dry = argv.includes('--dry');
  const isNew = argv.includes('--new');
  const flag = (n) => { const i = argv.indexOf(`--${n}`); return i === -1 ? undefined : argv[i + 1]; };
  const args = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1] === '--email') && !(i > 0 && argv[i - 1] === '--base'));
  const [cmd, a1, a2] = args;

  let dryServer = null;
  let base;
  if (dry) {
    log('DRY RUN — local server in mock-AI mode (TEST_MOCK_ANTHROPIC=1, no API key): no model call is made.');
    if (cmd === 'score') throw new Error('refusing: score has no mock path; it would call the real scorer');
    dryServer = deps.startDryServer ? await deps.startDryServer(pilot) : await startDryServer(pilot);
    base = assertStagingBase(dryServer.base, { dryLocal: true });
  } else {
    base = assertStagingBase(flag('base') || process.env.WALK_BASE || STAGING_BASE);
  }

  try {
    const tokenFile = path.join(STATE_DIR, 'token.json');
    const getToken = async () => {
      const cached = deps.noCache ? null : readJsonFile(tokenFile, null);
      if (cached && cached.expiresAt * 1000 > Date.now() + 60000) return cached;
      const minted = await (deps.mintSession || mintSession)({ env: pilot, prodSupabaseUrl: prodUrl, email: flag('email'), createClient: deps.createClient || require('@supabase/supabase-js').createClient });
      if (!deps.noCache) writeJsonFile(tokenFile, minted);
      return minted;
    };

    switch (cmd) {
      case 'mint': {
        const t = await getToken();
        log(`minted claudewalk session: user ${t.userId}, expires ${new Date(t.expiresAt * 1000).toISOString()}`);
        return t;
      }
      case 'start': {
        if (!a1 || !a2) throw new Error('usage: start <courseId> <itemId>');
        const t = await getToken();
        const out = await startCourseItem({ fetchFn, base, token: t.accessToken, courseId: a1, itemId: a2 });
        log(`project ${out.projectId} (${out.created ? 'new copy' : 'existing copy'})`);
        return out;
      }
      case 'turn': {
        if (!a1) throw new Error('usage: turn <projectId> "<text>" [--new]');
        const t = await getToken();
        const file = transcriptFile(a1, dry);
        let saved = deps.noCache ? null : readJsonFile(file, null);
        if (!saved || isNew) saved = { projectId: a1, sessionId: crypto.randomUUID(), history: [] };
        const out = await sendTurn({ fetchFn, base, token: t.accessToken, projectId: a1, sessionId: saved.sessionId, history: saved.history, text: a2 });
        if (!deps.noCache) writeJsonFile(file, { ...saved, history: out.history });
        log(`session ${saved.sessionId}\n--- tutor ---\n${out.reply}\n--- events: ${out.events.join(', ') || 'none'}\n--- state: ${JSON.stringify(out.state)}`);
        return { sessionId: saved.sessionId, ...out };
      }
      case 'state': {
        if (!a1) throw new Error('usage: state <sessionId>');
        const t = await getToken();
        const s = await readState({ fetchFn, base, token: t.accessToken, sessionId: a1 });
        log(JSON.stringify(s, null, 2));
        return s;
      }
      case 'score': {
        if (!a1) throw new Error('usage: score <sessionId>');
        const t = await getToken();
        const s = await scoreSession({ fetchFn, base, token: t.accessToken, sessionId: a1 });
        log(JSON.stringify(s, null, 2));
        return s;
      }
      default:
        throw new Error('usage: walk.js mint | start <courseId> <itemId> | turn <projectId> "<text>" [--new] | state <sessionId> | score <sessionId>   [--dry]');
    }
  } finally {
    if (dryServer) await dryServer.close();
  }
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then(() => process.exit(0))
    .catch((e) => { console.error(String((e && e.message) || e)); process.exit(1); });
}

module.exports = {
  STAGING_HOST, KICKOFF, assertStagingBase, mintSession, startCourseItem, sendTurn, readState, scoreSession,
  parseSse, dryServerEnv, main,
};
