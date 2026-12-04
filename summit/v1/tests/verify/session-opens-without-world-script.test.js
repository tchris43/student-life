// @covers L54
// A PROJECT SESSION OPENS WITHOUT ITS WORLD SCRIPT (Scott's ruling on #308 q1, 2026-08-24;
// Taylor chose "build it live" 2026-12-04).
// After session N closes, the Architect's Mode 2 writes session N+1's world script
// (projects.next_episode) in the background. If that write never happened (server
// restart, three failed model calls, prompt not published) the next session used to open
// anyway: with NO script, or with session N's OLD script still in the column. On
// 2026-12-04 no live project had ever had a script at all.
// Scott: block the session and retry writing it; never open Agent 3 without it.
//
// Counter-example (run it): delete the episodeGate block in /api/chat -> tests (a), (b),
// (d) and (e) go red (status 200: the session opens with no script).
//
// Run: node --test tests/verify/session-opens-without-world-script.test.js
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const architectMode2 = require('../../lib/architect-mode2.js');
const { app } = require('../../server.js');

const ORIGINAL_DB = { ...db };
const ORIGINAL_MODE2 = { ...architectMode2 };
function restore() {
  Object.assign(db, ORIGINAL_DB);
  Object.assign(architectMode2, ORIGINAL_MODE2);
  let gate = null;
  try { gate = require('../../lib/episode-gate.js'); } catch { /* not built yet */ }
  if (gate && gate.__reset) gate.__reset();
}

const STUDENT = 'student-ep';
const MASTER = {
  scope: 'Trees',
  decomposition: [{ unit_id: 'u1', label: 'Shape' }, { unit_id: 'u2', label: 'Recursion' }],
  curriculum: [{ units: ['u1'], session_index: 1 }, { units: ['u2'], session_index: 2 }],
};

// A project-track session sitting at 'intake' — the turn that opens it (flips to 'loop').
function installMocks({ closed = 1, episode = null, record = {} } = {}) {
  record.phaseFlips = 0;
  record.charges = 0;
  db.isEnabled = () => true;
  const meta = {
    sessionId: 'ep-0001', userId: STUDENT, phase: 'intake', projectId: 'proj-1',
    isBypassSession: true, accessMode: 'course', bypassProjectCurriculum: false, gameplan: null, consent: false,
  };
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({ meta, messages: [] });
  db.getProject = async () => ({ id: 'proj-1', name: 'Trees', isTemplate: false, courseId: null, masterGameplan: MASTER });
  db.getProjectMasterGameplan = async () => MASTER;
  db.getProjectNextEpisode = async () => (typeof episode === 'function' ? episode() : episode);
  db.getProjectSourceText = async () => '';
  db.getProjectWorldState = async () => null;
  db.getMostRecentScoreGaps = async () => [];
  db.countClosedSessions = async () => closed;
  db.listProjectMemories = async () => [];
  db.listActiveStyleNodes = async () => [];
  db.recordTokenUsage = async () => {};
  db.recordChatExchange = () => true;
  db.atomicDecrementCredit = async () => { record.charges += 1; return { success: true }; };
  db.updateSessionPhase = async ({ phase }) => { if (phase === 'loop') { record.phaseFlips += 1; meta.phase = 'loop'; } };
  return record;
}

let server; let baseUrl;
test.before(() => new Promise((resolve) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); }); }));
test.after(() => { restore(); return new Promise((resolve) => server.close(resolve)); });

async function openTurn() {
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': STUDENT },
    body: JSON.stringify({ sessionId: 'ep-0001', messages: [{ role: 'user', content: 'Begin.' }] }),
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* SSE */ }
  return { status: res.status, json, text };
}

const tick = () => new Promise((r) => setImmediate(r));

test('(a) given no world script for this session, when the student opens it, then the session waits and the script is written once', async (t) => {
  t.after(restore);
  const record = installMocks({ closed: 1, episode: null });
  let writes = 0;
  architectMode2.loadMode2Prompt = () => 'MODE 2 PROMPT';
  architectMode2.runEpisodeAuthoring = () => { writes += 1; return new Promise(() => {}); }; // still running

  const first = await openTurn();
  const second = await openTurn();
  assert.equal(first.status, 409, `expected the session to wait, got ${first.status}: ${first.text.slice(0, 120)}`);
  assert.equal(first.json && first.json.error, 'episode_preparing');
  assert.equal(second.status, 409);
  assert.equal(writes, 1, 'two opens while one write is running must not start a second write');
  assert.equal(record.phaseFlips, 0, 'the session must not open');
  assert.equal(record.charges, 0, 'nothing is charged while waiting');
});

test('(b) given the column still holds the PREVIOUS session\'s script, when session 2 opens, then it waits for a new one', async (t) => {
  t.after(restore);
  const record = installMocks({ closed: 1, episode: { session_index: 1, world_episode: 'old' } });
  architectMode2.loadMode2Prompt = () => 'MODE 2 PROMPT';
  architectMode2.runEpisodeAuthoring = () => new Promise(() => {});
  const r = await openTurn();
  assert.equal(r.status, 409, `an old script must not open session 2 (got ${r.status})`);
  assert.equal(record.phaseFlips, 0);
});

test('(c) given this session\'s script is there, when the student opens it, then the session opens', async (t) => {
  t.after(restore);
  const record = installMocks({ closed: 1, episode: { session_index: 2, world_episode: 'new' } });
  let writes = 0;
  architectMode2.runEpisodeAuthoring = async () => { writes += 1; return { authored: true }; };
  const r = await openTurn();
  assert.equal(r.status, 200, r.text.slice(0, 200));
  assert.equal(record.phaseFlips, 1);
  assert.equal(writes, 0, 'no rewrite when the script is already there');
});

test('(d) given the script writer\'s prompt is not published, when the student opens a session, then they get a clear "could not prepare" answer, not an endless wait', async (t) => {
  t.after(restore);
  const record = installMocks({ closed: 1, episode: null });
  architectMode2.loadMode2Prompt = () => null;
  architectMode2.runEpisodeAuthoring = async () => ({ authored: false, reason: 'prompt_not_published' });
  const r = await openTurn();
  assert.equal(r.status, 503, `got ${r.status}`);
  assert.equal(r.json && r.json.error, 'episode_unavailable');
  assert.equal(record.phaseFlips, 0);
});

test('(e) given the writer fails three times, when the student opens again, then they get "could not prepare" instead of waiting forever', async (t) => {
  t.after(restore);
  installMocks({ closed: 1, episode: null });
  architectMode2.loadMode2Prompt = () => 'MODE 2 PROMPT';
  let writes = 0;
  architectMode2.runEpisodeAuthoring = async () => { writes += 1; return { authored: false, reason: 'authoring_failed' }; };
  const statuses = [];
  for (let i = 0; i < 4; i += 1) {
    statuses.push((await openTurn()).status);
    await tick();
  }
  assert.deepEqual(statuses, [409, 409, 409, 503], `got ${statuses.join(',')}`);
  assert.equal(writes, 3);
});

test('(f) given the write finishes while the student waits, when the page retries, then the session opens', async (t) => {
  t.after(restore);
  let stored = null;
  const record = installMocks({ closed: 1, episode: () => stored });
  architectMode2.loadMode2Prompt = () => 'MODE 2 PROMPT';
  architectMode2.runEpisodeAuthoring = async () => { stored = { session_index: 2, world_episode: 'fresh' }; return { authored: true }; };
  const first = await openTurn();
  await tick();
  const second = await openTurn();
  assert.equal(first.status, 409);
  assert.equal(second.status, 200, second.text.slice(0, 200));
  assert.equal(record.phaseFlips, 1);
});
