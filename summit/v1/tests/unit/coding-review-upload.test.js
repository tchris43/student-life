// Coding review — is the uploaded code file the one this recording made? (batch 2026-11-27 item 2)
// @covers L50
//
// Taylor: the rebuilt final code must match the uploaded file after line-ending cleanup.
// A mismatch means the wrong recording — say so plainly, don't review it.
// Run: node --test tests/unit/coding-review-upload.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { readRecording } = require('../../lib/coding-review/recording.js');
const { checkUpload } = require('../../lib/coding-review/upload-check.js');

const FIX = path.join(__dirname, '..', 'fixtures', 'code-recording');
const rec = readRecording(fs.readFileSync(path.join(FIX, 'practice.recording.jsonl.gz')));
const finalCrlf = fs.readFileSync(path.join(FIX, 'practice.py'), 'utf8');

// Counter-example: compare without any line-ending cleanup → a Mac/Linux save of the
// same file is called the wrong recording.
test('the same code passes, whatever its line endings', () => {
  assert.deepStrictEqual(checkUpload(rec, 'practice.py', finalCrlf), { ok: true, file: 'practice.py' });
  assert.strictEqual(checkUpload(rec, 'practice.py', finalCrlf.replace(/\r\n/g, '\n')).ok, true);
});

// Counter-example: trim or ignore whitespace inside lines → a real edit after recording
// stopped goes unnoticed.
test('code that differs is refused as the wrong recording, in plain words', () => {
  const r = checkUpload(rec, 'practice.py', finalCrlf.replace('return', 'return  '));
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'code_differs');
  assert.match(r.message, /does not match/i);
});

// Counter-example: fall back to the recording's only file → reviews a file the student
// did not upload.
test('a file the recording never saw is refused', () => {
  const r = checkUpload(rec, 'homework.py', finalCrlf);
  assert.deepStrictEqual([r.ok, r.reason], [false, 'not_in_recording']);
  assert.match(r.message, /homework\.py/);
});

// Several files in one recording: only the uploaded one is checked (and reviewed).
test('with several files, only the uploaded one is matched', () => {
  const ev = (s, doc, offset, oldFragment, newFragment) => ({ type: 'edit', timestamp: new Date(1e12 + s * 1000).toISOString(), document: doc, offset, oldFragment, newFragment });
  const two = readRecording(zlib.gzipSync([ev(0, 'C:\\x\\a.py', 0, '', 'A\n'), ev(1, 'C:\\x\\b.py', 0, '', 'B\n')].map((e) => JSON.stringify(e)).join('\n')));
  assert.deepStrictEqual(checkUpload(two, 'b.py', 'B\r\n'), { ok: true, file: 'b.py' });
  assert.strictEqual(checkUpload(two, 'b.py', 'A\n').reason, 'code_differs');
});
