// Coding review — a recording that starts from a professor's starter file (step 5, 2026-12-01).
// @covers L50
//
// Fixture: tests/fixtures/code-recording/roster/ — a made-up CS 111 "team roster" starter
// (roster_starter.py + test_roster.py) and a made-up student session built from it by
// make-recording.js (NOT a real student). The student fills in the four functions and
// main(), adds and removes a check print, then goes back to add the range check.
// Each test names the change that would make it fail.
// Run: node --test tests/unit/coding-review-starter-roster.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { acceptUpload, readRecording } = require('../../lib/coding-review/index.js');

const FIX = path.join(__dirname, '..', 'fixtures', 'code-recording', 'roster');
const starter = fs.readFileSync(path.join(FIX, 'roster_starter.py'), 'utf8');
const recording = fs.readFileSync(path.join(FIX, 'roster.recording.jsonl.gz'));
const code = fs.readFileSync(path.join(FIX, 'roster.py'));
const deps = () => { const saved = []; return { saved, save: async (r) => { saved.push(r); }, getExisting: async () => null }; };

// The same session with the recorder's opening snapshot taken out: the first edit lands
// inside starter text the recording never typed.
const withoutSnapshot = () => {
  const lines = zlib.gunzipSync(recording).toString('utf8').split('\n').filter(Boolean);
  return zlib.gzipSync(lines.slice(1).join('\n') + '\n');
};

// Counter-example: replay from '' instead of the opening snapshot or the starter.
test('the roster recording rebuilds the student file from the starter, and its moves start at the starter', async () => {
  const d = deps();
  const r = await acceptUpload({ sessionId: 's1', codeName: 'roster.py', codeBuf: code, recordingBuf: recording, starters: { 'roster.py': starter } }, d);
  assert.deepStrictEqual([r.ok, r.file], [true, 'roster.py'], r.message);
  const moves = d.saved[0].moves;
  assert.ok(moves.length >= 5, `expected the 5+ stretches the script makes, got ${moves.length}`);
  assert.strictEqual(moves[0].before, starter, 'move 1 starts from the professor\'s file');
  assert.ok(!moves.some((m) => m.unrecorded_edits), 'no stretch is marked as having unrecorded edits');
  assert.ok(!JSON.stringify({ ...d.saved[0], recording_gz_b64: '' }).includes('student01'), 'no username outside the raw bytes');
});

// Counter-example: ignore the opening snapshot → every starter-file recording needs starter_files set.
test('with no starter file set on the material, the opening snapshot alone is enough', async () => {
  const r = await acceptUpload({ sessionId: 's1', codeName: 'roster.py', codeBuf: code, recordingBuf: recording }, deps());
  assert.strictEqual(r.ok, true, r.message);
});

// Counter-example: guess the missing text. A recording with no snapshot and no starter is refused.
test('no snapshot and no starter file: refused in plain words; with the starter file it rebuilds', async () => {
  const bare = withoutSnapshot();
  const refused = await acceptUpload({ sessionId: 's1', codeName: 'roster.py', codeBuf: code, recordingBuf: bare }, deps());
  assert.strictEqual(refused.ok, false);
  assert.ok(refused.message && refused.message.length > 10);
  const ok = await acceptUpload({ sessionId: 's1', codeName: 'roster.py', codeBuf: code, recordingBuf: bare, starters: { 'roster.py': starter } }, deps());
  assert.strictEqual(ok.ok, true, ok.message);
  assert.strictEqual(readRecording(bare, { starters: { 'roster.py': starter } }).files[0].start, starter);
});
