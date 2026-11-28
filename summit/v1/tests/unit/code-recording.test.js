// Coding review — the recording reader (batch 2026-11-27 item 1). Plain code, no AI.
// @covers L50
//
// The fixture is Taylor's real 13-minute BYU CS Code Recorder sample (docs/samples),
// with the username in the "document" path swapped for a fake one (jdoe42). Its
// .gitattributes keeps it byte-exact, CRLF included. Each test names the change that
// would make it fail.
//
// Run: node --test tests/unit/code-recording.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { readRecording, codeAt, formatMoment, parseMoment, RecordingError } = require('../../lib/coding-review/recording.js');

const FIX = path.join(__dirname, '..', 'fixtures', 'code-recording');
const sample = () => fs.readFileSync(path.join(FIX, 'practice.recording.jsonl.gz'));
const expectedFinal = fs.readFileSync(path.join(FIX, 'practice.py'), 'utf8');

const T0 = Date.parse('2026-11-24T21:00:00.000Z');
const ev = (s, doc, offset, oldFragment, newFragment) => ({
  type: 'edit', editor: 'vscode', recorderVersion: '2026.5.1',
  timestamp: new Date(T0 + s * 1000).toISOString(), document: doc, offset, oldFragment, newFragment,
});
const gz = (events) => zlib.gzipSync(events.map((e) => JSON.stringify(e)).join('\n') + '\n');
const reason = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof RecordingError, e && e.message); return e.reason; } return 'no error'; };

// Counter-example: apply edits at offset+1, skip the empty first edit, or normalize CRLF.
test('the sample recording rebuilds practice.py character for character', () => {
  const r = readRecording(sample());
  assert.deepStrictEqual(r.files.map((f) => f.name), ['practice.py']);
  assert.strictEqual(r.files[0].edits.length, 696);
  assert.strictEqual(r.files[0].final, expectedFinal);
});

// Taylor's privacy ruling: the path carries the computer username. Keep only the file name.
// Counter-example: keep `document` on each edit, or name files by full path.
test('privacy: nothing but the file name survives from the document path', () => {
  const r = readRecording(sample());
  const out = JSON.stringify(r);
  assert.ok(!out.includes('jdoe42'), 'the username never leaves the reader');
  assert.ok(!/Users|cs111|hw7|[\\/]/.test(r.files[0].name));
  assert.ok(!out.includes('"document"'));
});

// Refuse, never guess. Counter-example: return an empty recording for each of these.
test('refuses a file that is not gzip', () => {
  assert.strictEqual(reason(() => readRecording(Buffer.from('{"type":"edit"}\n'))), 'not_gzip');
});
test('refuses a recording with no edit events', () => {
  assert.strictEqual(reason(() => readRecording(gz([{ type: 'focusStatus', timestamp: new Date(T0).toISOString(), focused: true }]))), 'no_edits');
});
test('refuses an edit whose oldFragment does not match the text at its offset', () => {
  const bad = gz([ev(0, 'a.py', 0, '', 'hello'), ev(1, 'a.py', 0, 'jello', 'x')]);
  const e = (() => { try { readRecording(bad); } catch (err) { return err; } })();
  assert.strictEqual(e.reason, 'fragment_mismatch');
  assert.match(e.message, /edit 2/);
});
test('refuses an unreadable line', () => {
  const buf = zlib.gzipSync(JSON.stringify(ev(0, 'a.py', 0, '', 'x')) + '\nnot json\n');
  assert.strictEqual(reason(() => readRecording(buf)), 'bad_line');
});

// Several files in one recording: each rebuilt on its own.
// Counter-example: apply every edit to one shared buffer.
test('several files in one recording are each rebuilt separately', () => {
  const r = readRecording(gz([
    ev(0, 'C:\\Users\\a\\x\\main.py', 0, '', 'import util\n'),
    ev(1, '/home/a/x/util.py', 0, '', 'def f():\n    pass\n'),
    ev(2, 'C:\\Users\\a\\x\\main.py', 12, '', 'util.f()\n'),
  ]));
  assert.deepStrictEqual(r.files.map((f) => [f.name, f.final]),
    [['main.py', 'import util\nutil.f()\n'], ['util.py', 'def f():\n    pass\n']]);
});

// Two different paths with the same file name can't be told apart once the path is gone.
// Counter-example: merge them into one buffer → fragment errors or a silently wrong file.
test('two different files with the same name are refused, not merged', () => {
  assert.strictEqual(reason(() => readRecording(gz([ev(0, 'C:\\a\\main.py', 0, '', 'x'), ev(1, 'C:\\b\\main.py', 0, '', 'y')]))), 'duplicate_file_name');
});

// focusStatus is a timed fact only (Taylor: never motive). Counter-example: keep the raw
// event, or drop it.
test('focus changes are kept as time + focused only', () => {
  const r = readRecording(sample());
  assert.strictEqual(r.focus.length, 2);
  for (const f of r.focus) assert.deepStrictEqual(Object.keys(f).sort(), ['focused', 'ms']);
});

// The code at any moment. Counter-example: include edits AFTER the moment, or count time
// from the epoch instead of the recording's start.
test('codeAt gives the file as it stood at a moment; m:ss round-trips', () => {
  const r = readRecording(gz([ev(0, 'a.py', 0, '', 'a'), ev(65, 'a.py', 1, '', 'b'), ev(130, 'a.py', 0, 'a', 'A')]));
  assert.strictEqual(codeAt(r, 'a.py', 0), 'a');
  assert.strictEqual(codeAt(r, 'a.py', parseMoment('1:04')), 'a');
  assert.strictEqual(codeAt(r, 'a.py', parseMoment('1:05')), 'ab');
  assert.strictEqual(codeAt(r, 'a.py', r.durationMs), 'Ab');
  assert.strictEqual(formatMoment(65000), '1:05');
  assert.strictEqual(parseMoment('12:3'), null, 'seconds must be two digits');
  assert.strictEqual(codeAt(r, 'nope.py', 0), null);
});

// Starter code (Claude chat 2026-11-27 17:42): students open the professor's starter file,
// so the first edit can land INSIDE text the recording never typed. The professor's file
// seeds the replay. Counter-example: ignore `starters` → every such recording is refused.
test('a recording that starts from the professor\'s starter file rebuilds when given it', () => {
  const starter = 'def f():\n    pass\n';
  const buf = gz([ev(0, 'C:\\Users\\jdoe\\hw\\a.py', 13, 'pass', 'return 1'), ev(5, 'C:\\Users\\jdoe\\hw\\a.py', 0, '', '# hw7\n')]);
  const r = readRecording(buf, { starters: { 'a.py': starter } });
  assert.strictEqual(r.files[0].final, '# hw7\ndef f():\n    return 1\n');
  assert.strictEqual(codeAt(r, 'a.py', 0), 'def f():\n    return 1\n');
  assert.strictEqual(r.files[0].start, starter);
});

// Counter-example: guess the missing text instead of refusing.
test('without the starter file, that recording is refused and the message says why', () => {
  const buf = gz([ev(0, 'a.py', 13, 'pass', 'return 1')]);
  const e = (() => { try { readRecording(buf); } catch (err) { return err; } })();
  assert.strictEqual(e.reason, 'fragment_mismatch');
  assert.match(e.message, /starter/i);
});

// SNAPSHOTS (BYU-CS-Course-Ops/jetbrains-recorder RECORDING_FORMAT.md, "Snapshot Event"):
// "Snapshots are encoded as edit events with: offset = 0, oldFragment === newFragment",
// emitted "instead of a delta when it cannot prove that the delta replays cleanly". A
// snapshot SETS the whole file. Taylor's sample opens with one (an empty file).
// Counter-example: treat a snapshot as an ordinary edit → fragment_mismatch on a real file.
const DOC = 'C:\\Users\\jdoe\\hw\\a.py';
test('a snapshot sets the whole file, and the replay carries on from it', () => {
  const starter = 'def f():\n    pass\n';
  const r = readRecording(gz([ev(0, DOC, 0, starter, starter), ev(5, DOC, 13, 'pass', 'return 1')]));
  assert.strictEqual(r.files[0].final, 'def f():\n    return 1\n');
  assert.strictEqual(codeAt(r, 'a.py', 0), starter);
  assert.deepStrictEqual(r.files[0].edits.map((e) => !!e.snapshot), [true, false]);
});

test('a snapshot in the middle replaces the text and is counted as a gap in the history', () => {
  const r = readRecording(gz([ev(0, DOC, 0, '', 'abc'), ev(5, DOC, 0, 'xyz\n', 'xyz\n'), ev(6, DOC, 4, '', '!')]));
  assert.strictEqual(r.files[0].final, 'xyz\n!');
  assert.strictEqual(r.files[0].historyGaps, 1, 'a snapshot after the first edit means edits went unrecorded');
});

// The opening snapshot already carries the starter text, so a seeded starter must not
// be added on top of it. Counter-example: apply the snapshot as an insert → doubled file.
test('a starter file plus an opening snapshot of it does not double the text', () => {
  const starter = 'def f():\n    pass\n';
  const r = readRecording(gz([ev(0, DOC, 0, starter, starter)]), { starters: { 'a.py': starter } });
  assert.strictEqual(r.files[0].final, starter);
  assert.strictEqual(r.files[0].historyGaps, 0, 'the opening snapshot is not a gap');
});

// Other documented event types ride along without breaking the replay.
test('recorder / user setting events are read and ignored by the replay', () => {
  const r = readRecording(gz([ev(0, DOC, 0, '', 'a'), { type: 'userSettingChanged', timestamp: new Date(1e12 + 2000).toISOString(), setting: 'x', value: false }, ev(3, DOC, 1, '', 'b')]));
  assert.strictEqual(r.files[0].final, 'ab');
});
