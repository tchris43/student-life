// Coding review — an upload gets its review written and stored (2026-12-01, Taylor's go 05:35 UTC).
// @covers L50
//
// Through the real route with the database stubbed and the model mocked (TEST_MOCK_ANTHROPIC=1,
// no paid call). This is the end-to-end chain after the design talk: upload → recording read
// from the professor's starter → moves cut → review written → stored → read back.
// Each test names the change that would make it fail.
// Run: node --test tests/unit/coding-review-writes-review.test.js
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
const { acceptUpload } = require('../../lib/coding-review/index.js');

const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const KEYS = ['isEnabled', 'getSessionMeta', 'getProbePayload', 'saveCodeReviewUpload', 'getCodeReview', 'saveCodeReviewResult'];
const ORIGINAL = Object.fromEntries(KEYS.map((k) => [k, db[k]]));
const restoreDb = () => Object.assign(db, ORIGINAL);

const FIX = path.join(__dirname, '..', 'fixtures', 'code-recording', 'roster');
const starter = fs.readFileSync(path.join(FIX, 'roster_starter.py'), 'utf8');
const recording = fs.readFileSync(path.join(FIX, 'roster.recording.jsonl.gz'));
const code = fs.readFileSync(path.join(FIX, 'roster.py'));
const SID = 'probe-v2-11111111-2222-4333-8444-666666666666';
const PROBLEM = 'Team roster: jersey numbers 0 to 99; a blank name is refused.';

let server;
let baseUrl;
test.before(async () => { await new Promise((r) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); }); }); });
test.after(() => {
  restoreDb();
  if (REAL_DB_ENV.url) process.env.SUPABASE_URL = REAL_DB_ENV.url;
  if (REAL_DB_ENV.key) process.env.SUPABASE_SERVICE_KEY = REAL_DB_ENV.key;
  return new Promise((r) => server.close(r));
});

function stub() {
  const st = { row: null, reviews: [] };
  db.isEnabled = () => true;
  db.getSessionMeta = async () => ({ userId: 'u1', pedagogy: 'codereview', phase: 'probe_v2_active', materialId: 'mat1' });
  db.getProbePayload = async () => ({ payload: { decomposed_source_material: PROBLEM }, status: 'published', config: { pedagogy: 'codereview', starter_files: { 'roster.py': starter } } });
  db.saveCodeReviewUpload = async (row) => { st.row = { ...row }; return true; };
  db.getCodeReview = async () => (st.row ? { ...st.row } : null);
  db.saveCodeReviewResult = async (sessionId, review) => { st.reviews.push({ sessionId, review }); if (st.row) st.row.review = review; return true; };
  return st;
}
const upload = () => {
  const form = new FormData();
  form.append('code', new Blob([code]), 'roster.py');
  form.append('recording', new Blob([recording]), 'roster.recording.jsonl.gz');
  return fetch(`${baseUrl}/api/probe/v2/${SID}/code-upload`, { method: 'POST', headers: { 'X-Test-User-Id': 'u1' }, body: form });
};
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; };

// Counter-example: store the upload and never write the review (the state before 2026-12-01).
test('an upload from a starter-file recording gets a review written and stored, and the page can read it', async (t) => {
  t.after(restoreDb);
  const st = stub();
  const res = await upload();
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  assert.ok(await until(() => st.reviews.length === 1), 'a review is stored');
  const { sessionId, review } = st.reviews[0];
  assert.equal(sessionId, SID);
  assert.equal(review.failed, undefined);
  assert.equal(review.moves.length, st.row.moves.length);
  assert.ok(review.moves.every((m) => m.label && m.before !== undefined));
  const read = await fetch(`${baseUrl}/api/probe/v2/${SID}/code-review`, { headers: { 'X-Test-User-Id': 'u1' } });
  const body = await read.json();
  assert.equal(body.review.moves.length, review.moves.length);
  assert.ok(!('recording_gz_b64' in body));
});

// Counter-example: leave review null on a model failure → the page waits forever.
test('a model failure stores a failed marker, and the student may upload again', async (t) => {
  t.after(restoreDb);
  const { reviewUpload } = require('../../lib/coding-review/index.js');
  const saved = [];
  const r = await reviewUpload({ sessionId: 's1', problem: PROBLEM, codeName: 'roster.py', recordingBuf: recording, starters: { 'roster.py': starter } },
    { callModelWithTool: async () => { throw new Error('vendor down'); }, saveReview: async (id, rv) => { saved.push(rv); } });
  assert.equal(r, null);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].failed, true);
  const again = await acceptUpload({ sessionId: 's1', codeName: 'roster.py', codeBuf: code, recordingBuf: recording },
    { save: async () => {}, getExisting: async () => ({ review: saved[0] }) });
  assert.equal(again.ok, true, again.message);
});
