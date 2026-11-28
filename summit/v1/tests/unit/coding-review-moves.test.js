// Coding review — the recording cut into moves for Scott's Session Review (batch 2026-11-27 item 4b).
// @covers L51
//
// The code-side twin of move-review.js candidateMoves: one move per stretch of editing,
// split at pauses. Each move carries the real code before and after it, so the review
// model never needs to quote code, and its id/moment is fixed by code — a move the model
// invents has nothing to attach to (shapeMoves maps over THESE moves only).
// Run: node --test tests/unit/coding-review-moves.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { readRecording } = require('../../lib/coding-review/recording.js');
const { candidateCodeMoves, PAUSE_MS } = require('../../lib/coding-review/moves.js');

const ev = (s, offset, oldFragment, newFragment, doc = 'C:\\Users\\jdoe\\a.py') => ({ type: 'edit', timestamp: new Date(1e12 + s * 1000).toISOString(), document: doc, offset, oldFragment, newFragment });
const rec = (events) => readRecording(zlib.gzipSync(events.map((e) => JSON.stringify(e)).join('\n')));

// Counter-example: split on every edit (hundreds of moves), or never split (one move).
test('a pause of PAUSE_MS or more starts a new move; shorter gaps do not', () => {
  const r = rec([ev(0, 0, '', 'a'), ev(5, 1, '', 'b'), ev(5 + PAUSE_MS / 1000, 2, '', 'c'), ev(100, 3, '', 'd')]);
  const moves = candidateCodeMoves(r, 'a.py');
  assert.deepStrictEqual(moves.map((m) => [m.id, m.at, m.before, m.after]), [
    ['m1', '0:00', '', 'ab'],
    ['m2', '0:25', 'ab', 'abc'],
    ['m3', '1:40', 'abc', 'abcd'],
  ]);
  assert.deepStrictEqual(moves.map((m) => m.pause_before_s), [0, 20, 75]);
});

// Counter-example: let edits to another file into this file's moves.
test('only the reviewed file\'s edits make moves', () => {
  const r = rec([ev(0, 0, '', 'a'), ev(1, 0, '', 'zzz', 'C:\\x\\other.py'), ev(2, 1, '', 'b')]);
  assert.deepStrictEqual(candidateCodeMoves(r, 'a.py').map((m) => m.after), ['ab']);
});

// Counter-example: count characters wrong, or drop the removed side.
test('each move says how much was added and removed', () => {
  const r = rec([ev(0, 0, '', 'hello'), ev(1, 0, 'he', '')]);
  const [m] = candidateCodeMoves(r, 'a.py');
  assert.deepStrictEqual([m.added, m.removed, m.edits], [5, 2, 2]);
});

// Empty edits (the recorder opens with one) carry no move of their own.
// Counter-example: a leading 0-character move "m1" with before === after.
test('edits that change nothing make no move', () => {
  const r = rec([ev(0, 0, '', ''), ev(50, 0, '', 'x')]);
  assert.deepStrictEqual(candidateCodeMoves(r, 'a.py').map((m) => [m.id, m.at]), [['m1', '0:50']]);
});

// Taylor's real sample: first keystroke at 1:41 (the 101 s before it follow the
// recorder's empty opening edit, so they are not a pause), then pauses of 20 s or more
// before 5:19, 6:36, 8:12 and 12:59 → five stretches of work, the last one ending in
// the uploaded file. Counter-example: count from the empty edit → six moves.
test('the real sample splits into five moves ending in the final file', () => {
  const r = readRecording(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'code-recording', 'practice.recording.jsonl.gz')));
  const moves = candidateCodeMoves(r, 'practice.py');
  assert.deepStrictEqual(moves.map((m) => m.at), ['1:41', '5:19', '6:36', '8:12', '12:59']);
  assert.strictEqual(moves[moves.length - 1].after, r.files[0].final);
  for (let i = 1; i < moves.length; i++) assert.strictEqual(moves[i].before, moves[i - 1].after, 'moves chain with no gap');
});

test('a file the recording does not have gives no moves', () => {
  assert.deepStrictEqual(candidateCodeMoves(rec([ev(0, 0, '', 'a')]), 'nope.py'), []);
});

// A snapshot mid-recording (RECORDING_FORMAT.md: emitted when a delta could not be
// proven) means edits went unrecorded. Counter-example: count the snapshot's whole-file
// fragments as typed characters, or show the move as fully recorded.
test('a move containing a mid-recording snapshot says its edits were not recorded', () => {
  const r = rec([ev(0, 0, '', 'abc'), ev(1, 0, 'abcdef', 'abcdef')]);
  const [m] = candidateCodeMoves(r, 'a.py');
  assert.strictEqual(m.after, 'abcdef');
  assert.strictEqual(m.unrecorded_edits, true);
  assert.deepStrictEqual([m.added, m.removed], [6, 0]);
});

// Real recordings (Taylor, PyCharm + VS Code, 2026-11-27): the recorder OPENS each file with
// a snapshot of its text. With no starter file supplied, that opening snapshot must become
// the file's start — not a change from '' marked "edits not recorded" on every review.
// Counter-example: seed `start` only from `starters` → m1.before === '' and m1 is flagged.
test('an opening snapshot with no starter file is the start, not an unrecorded change', () => {
  const S = 'def f():\n    pass\n';
  const r = rec([ev(0, 0, S, S), ev(30, S.length, '', 'print(f())\n')]);
  assert.strictEqual(r.files[0].start, S);
  const moves = candidateCodeMoves(r, 'a.py');
  assert.strictEqual(moves.length, 1);
  assert.strictEqual(moves[0].before, S);
  assert.strictEqual(moves[0].after, S + 'print(f())\n');
  assert.ok(!moves[0].unrecorded_edits);
});
