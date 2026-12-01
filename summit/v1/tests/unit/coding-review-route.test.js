// Coding review as a PROBE MODE (Taylor ruled 2026-11-27 17:37): start, upload, read back.
// @covers L50
//
// What this pins, through the real routes with the database stubbed:
//   - a material whose probe_config.pedagogy is 'codereview' mints a 'codereview' session;
//     every other material still mints exactly what it did before;
//   - the codereview mode runs the design talk with Gap-Finder's turn, grade and labels
//     (batch item 3: scored by whatever the probe uses today; no new messages.agent label);
//   - POST /api/probe/v2/:id/code-upload stores only for the session's OWNER, only on a
//     codereview session, and refuses the wrong recording in plain words;
//   - GET /api/probe/v2/:id/code-review returns the stored row WITHOUT the raw recording.
// Run: node --test tests/unit/coding-review-route.test.js
/* global FormData, Blob */
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../../db.js');
const { app } = require('../../server.js');
const { modeFor, MODES } = require('../../lib/probe/modes/index.js');

// Hermetic: any db call nobody stubbed takes its no-database branch.
const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const KEYS = ['isEnabled', 'getProbeStartAgreements', 'getProbePayload', 'mintProbeV2Session', 'getOwnProbeSessionForMaterial',
  'getSessionMeta', 'saveCodeReviewUpload', 'getCodeReview'];
const ORIGINAL = Object.fromEntries(KEYS.map((k) => [k, db[k]]));
const restoreDb = () => Object.assign(db, ORIGINAL);

const FIX = path.join(__dirname, '..', 'fixtures', 'code-recording');
const recording = fs.readFileSync(path.join(FIX, 'practice.recording.jsonl.gz'));
const code = fs.readFileSync(path.join(FIX, 'practice.py'));
const SID = 'probe-v2-11111111-2222-4333-8444-555555555555';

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

function stubStart(pedagogy) {
  const minted = [];
  db.isEnabled = () => true;
  db.getProbeStartAgreements = async () => ({ terms: true, consent: true });
  db.getProbePayload = async () => ({ payload: { seeds: [] }, status: 'published', reportMode: 'none', config: pedagogy ? { pedagogy } : {} });
  db.getOwnProbeSessionForMaterial = async () => null;
  db.mintProbeV2Session = async (row) => { minted.push(row); };
  return minted;
}
const start = () => fetch(`${baseUrl}/api/probe/v2/start`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' }, body: JSON.stringify({ materialId: 'm1' }),
});

// Counter-example: leave the mint's "anything but challenge is Gap-Finder" line as it was.
test('a codereview material mints a codereview session; others mint as before', async (t) => {
  t.after(restoreDb);
  let minted = stubStart('codereview');
  assert.equal((await start()).status, 200);
  assert.equal(minted[0].pedagogy, 'codereview');
  minted = stubStart(null);
  await start();
  assert.equal(minted[0].pedagogy, 'gapfinder');
  minted = stubStart('something-else');
  await start();
  assert.equal(minted[0].pedagogy, 'gapfinder');
});

// Counter-example: give the mode its own transcript label → messages_agent_check drops
// every design-talk message (the persist-drift failure, three times before).
test('the codereview mode runs the design talk exactly as Gap-Finder does', () => {
  const cr = modeFor('codereview');
  const gf = MODES.gapfinder;
  assert.equal(cr.name, 'codereview');
  // takeTurn (prompt + interview-prep block) and scoringVariant (the Scorer's label) differ since
  // 2026-12-01 (Taylor approved the framing); coding-review-interview-framing.test.js pins those.
  for (const k of ['parseInput', 'loadVariantPrompt', 'transcriptLabel', 'grade', 'studentReportView', 'shapeReportSection', 'shapeCompletionCounts']) {
    assert.equal(cr[k], gf[k], `${k} is Gap-Finder's`);
  }
  assert.equal(typeof cr.codeReview.acceptUpload, 'function');
});

function stubUpload({ owner = 'u1', pedagogy = 'codereview', existing = null } = {}) {
  const saved = [];
  db.isEnabled = () => true;
  db.getSessionMeta = async () => ({ userId: owner, pedagogy, phase: 'probe_v2_active' });
  db.getCodeReview = async () => existing;
  db.saveCodeReviewUpload = async (row) => { saved.push(row); return true; };
  return saved;
}
function upload({ user = 'u1', codeBuf = code, rec = recording, codeName = 'practice.py' } = {}) {
  const form = new FormData();
  if (codeBuf) form.append('code', new Blob([codeBuf]), codeName);
  if (rec) form.append('recording', new Blob([rec]), 'practice.recording.jsonl.gz');
  return fetch(`${baseUrl}/api/probe/v2/${SID}/code-upload`, { method: 'POST', headers: { 'X-Test-User-Id': user }, body: form });
}

test('the owner of a codereview session uploads a matching pair → stored', async (t) => {
  t.after(restoreDb);
  const saved = stubUpload();
  const res = await upload();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, file: 'practice.py', moves: 5, durationMs: saved[0].duration_ms });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].session_id, SID);
});

// THE SILENT-EXPENSIVE ONE. Counter-example: drop the owner check → anyone with a
// session id can replace a classmate's code and recording.
test('someone else\'s session is not found, and nothing is stored', async (t) => {
  t.after(restoreDb);
  const saved = stubUpload({ owner: 'someone-else' });
  assert.equal((await upload()).status, 404);
  assert.equal(saved.length, 0);
});

// Counter-example: accept uploads on any probe session.
test('a Gap-Finder session has no code upload', async (t) => {
  t.after(restoreDb);
  const saved = stubUpload({ pedagogy: 'gapfinder' });
  assert.equal((await upload()).status, 404);
  assert.equal(saved.length, 0);
});

test('the wrong recording → 422 with the plain-words message, nothing stored', async (t) => {
  t.after(restoreDb);
  const saved = stubUpload();
  const res = await upload({ codeBuf: Buffer.from('print("other")\n') });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.equal(body.error, 'code_differs');
  assert.match(body.message, /wrong recording/);
  assert.equal(saved.length, 0);
});

test('only one file sent → 422 missing_file', async (t) => {
  t.after(restoreDb);
  stubUpload();
  const res = await upload({ rec: null });
  assert.equal(res.status, 422);
  assert.equal((await res.json()).error, 'missing_file');
});

// Counter-example: return the raw row → the recording, with the username in every event,
// reaches the browser.
test('the owner reads the stored review back, without the raw recording', async (t) => {
  t.after(restoreDb);
  stubUpload({ existing: { session_id: SID, file_name: 'practice.py', moves: [], focus: [], review: null, recording_gz_b64: 'SHOULD-NOT-LEAK' } });
  const res = await fetch(`${baseUrl}/api/probe/v2/${SID}/code-review`, { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.file_name, 'practice.py');
  assert.equal(body.recording_gz_b64, undefined);
  stubUpload({ owner: 'someone-else', existing: { file_name: 'x' } });
  assert.equal((await fetch(`${baseUrl}/api/probe/v2/${SID}/code-review`, { headers: { 'X-Test-User-Id': 'u1' } })).status, 404);
});

// Starter code: the professor's starter files come from the material (probe_config.starter_files,
// [ASSUMED] key, set by hand for Dec 4). Counter-example: the route never passes them → refused.
test('the material\'s starter file seeds the replay of an upload that began from it', async (t) => {
  t.after(restoreDb);
  const zlib = require('node:zlib');
  const ev = (s, offset, oldFragment, newFragment) => JSON.stringify({ type: 'edit', timestamp: new Date(1e12 + s * 1000).toISOString(), document: 'C:/Users/jdoe/hw/a.py', offset, oldFragment, newFragment });
  const rec = zlib.gzipSync([ev(0, 13, 'pass', 'return 1')].join('\n'));
  const saved = stubUpload();
  db.getSessionMeta = async () => ({ userId: 'u1', pedagogy: 'codereview', materialId: 'm1' });
  db.getProbePayload = async () => ({ config: { pedagogy: 'codereview', starter_files: { 'a.py': 'def f():\n    pass\n' } } });
  const res = await upload({ codeBuf: Buffer.from('def f():\n    return 1\n'), rec, codeName: 'a.py' });
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  assert.equal(saved[0].file_name, 'a.py');
});
