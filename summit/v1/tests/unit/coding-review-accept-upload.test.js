// Coding review — accepting a student's code file + recording (batch 2026-11-27 item 2).
// @covers L50
//
// acceptUpload is the folder's one front door for an upload: read the recording, check
// the code file is the one it made, cut the moves, store one row. The route only checks
// who is asking. Each test names the change that would make it fail.
// Run: node --test tests/unit/coding-review-accept-upload.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { acceptUpload } = require('../../lib/coding-review/index.js');

const FIX = path.join(__dirname, '..', 'fixtures', 'code-recording');
const recording = fs.readFileSync(path.join(FIX, 'practice.recording.jsonl.gz'));
const code = fs.readFileSync(path.join(FIX, 'practice.py'));

const deps = (existing = null) => {
  const saved = [];
  return { saved, save: async (row) => { saved.push(row); }, getExisting: async () => existing };
};

// Counter-example: store the moves but not the raw recording (Taylor: the raw recording
// is the proof behind every moment), or store a full path as the file name.
test('a matching pair is stored as one row: file name, code, raw recording, moves', async () => {
  const d = deps();
  const r = await acceptUpload({ sessionId: 's1', codeName: 'practice.py', codeBuf: code, recordingBuf: recording }, d);
  assert.deepStrictEqual([r.ok, r.file, r.moves], [true, 'practice.py', 5]);
  assert.strictEqual(d.saved.length, 1);
  const row = d.saved[0];
  assert.strictEqual(row.session_id, 's1');
  assert.strictEqual(row.file_name, 'practice.py');
  assert.strictEqual(row.code, code.toString('utf8'));
  assert.ok(Buffer.from(row.recording_gz_b64, 'base64').equals(recording), 'the raw recording, byte for byte');
  assert.strictEqual(row.recording_sha256, crypto.createHash('sha256').update(recording).digest('hex'));
  assert.strictEqual(row.recording_bytes, recording.length);
  assert.strictEqual(row.moves.length, 5);
  assert.strictEqual(row.focus.length, 2);
  assert.strictEqual(row.review, null);
  assert.ok(!JSON.stringify({ ...row, recording_gz_b64: '' }).includes('jdoe42'), 'no username outside the raw bytes');
});

// Counter-example: trust the browser's name as-is → "C:\Users\jdoe42\practice.py" reaches the DB.
test('a code file name sent with a path keeps only the file name', async () => {
  const d = deps();
  const r = await acceptUpload({ sessionId: 's1', codeName: 'C:\\Users\\jdoe42\\practice.py', codeBuf: code, recordingBuf: recording }, d);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(d.saved[0].file_name, 'practice.py');
});

// Taylor: a mismatch means the wrong recording — say so plainly, don't review it.
// Counter-example: store the row anyway and flag it.
test('the wrong recording is refused in plain words and nothing is stored', async () => {
  const d = deps();
  const r = await acceptUpload({ sessionId: 's1', codeName: 'practice.py', codeBuf: Buffer.from('print("other")\n'), recordingBuf: recording }, d);
  assert.deepStrictEqual([r.ok, r.reason], [false, 'code_differs']);
  assert.match(r.message, /wrong recording/);
  assert.strictEqual(d.saved.length, 0);
});

test('a broken recording is refused with the reader\'s message and nothing is stored', async () => {
  const d = deps();
  const r = await acceptUpload({ sessionId: 's1', codeName: 'practice.py', codeBuf: code, recordingBuf: Buffer.from('not a recording') }, d);
  assert.deepStrictEqual([r.ok, r.reason], [false, 'not_gzip']);
  assert.match(r.message, /not a recording file/);
  assert.strictEqual(d.saved.length, 0);
});

test('a missing file is refused before anything is read', async () => {
  const d = deps();
  assert.strictEqual((await acceptUpload({ sessionId: 's1', codeName: 'practice.py', codeBuf: code }, d)).reason, 'missing_file');
  assert.strictEqual((await acceptUpload({ sessionId: 's1', recordingBuf: recording }, d)).reason, 'missing_file');
  assert.strictEqual(d.saved.length, 0);
});

// [ASSUMED] a student may replace a wrong upload until the review exists; after that the
// review would no longer match what is stored. Counter-example: overwrite a reviewed row.
test('re-uploading is allowed until a review exists, then refused', async () => {
  const before = deps({ review: null });
  assert.strictEqual((await acceptUpload({ sessionId: 's1', codeName: 'practice.py', codeBuf: code, recordingBuf: recording }, before)).ok, true);
  const after = deps({ review: { moves: [] } });
  const r = await acceptUpload({ sessionId: 's1', codeName: 'practice.py', codeBuf: code, recordingBuf: recording }, after);
  assert.deepStrictEqual([r.ok, r.reason], [false, 'already_reviewed']);
  assert.strictEqual(after.saved.length, 0);
});
