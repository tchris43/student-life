// Coding review — [moment m:ss] citations (batch 2026-11-27 item 4).
// @covers L51
//
// Taylor: the AI cites moments as [moment m:ss]. Code checks each one exists in the
// recording, inserts the real code snapshot there, and rejects any made-up moment.
// Facts (snapshots) and the AI's "why" come back as different kinds of part, so the
// page can make them look different.
// Run: node --test tests/unit/coding-review-moments.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const { readRecording } = require('../../lib/coding-review/recording.js');
const { resolveMoments } = require('../../lib/coding-review/moments.js');

const ev = (s, offset, oldFragment, newFragment) => ({ type: 'edit', timestamp: new Date(1e12 + s * 1000).toISOString(), document: 'C:\\Users\\jdoe\\a.py', offset, oldFragment, newFragment });
// 0:00 "x = 1\n", 1:05 adds "print(x)\n", recording ends 2:10.
const rec = readRecording(zlib.gzipSync([ev(0, 0, '', 'x = 1\n'), ev(65, 6, '', 'print(x)\n'), ev(130, 0, '', '')].map((e) => JSON.stringify(e)).join('\n')));

// Counter-example: splice the snapshot into the AI's text as plain text → facts and
// the "why" look the same on screen.
test('each moment becomes a code snapshot part between the AI\'s own words', () => {
  const r = resolveMoments('You set x first [moment 0:30], then printed it [moment 1:05].', rec, 'a.py');
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.parts, [
    { kind: 'why', text: 'You set x first ' },
    { kind: 'snapshot', moment: '0:30', code: 'x = 1\n' },
    { kind: 'why', text: ', then printed it ' },
    { kind: 'snapshot', moment: '1:05', code: 'x = 1\nprint(x)\n' },
    { kind: 'why', text: '.' },
  ]);
});

// Counter-example: clamp a moment past the end to the last snapshot → a made-up moment
// is shown as real code.
test('a moment past the end of the recording is rejected, not clamped', () => {
  const r = resolveMoments('Late fix [moment 9:59] and real [moment 2:10].', rec, 'a.py');
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.rejected, ['9:59']);
});

// Counter-example: let a malformed citation through as text → the student sees
// "[moment 1:5]" with no code, which reads like a fact.
test('a malformed moment is rejected', () => {
  const r = resolveMoments('Odd [moment 1:5] here.', rec, 'a.py');
  assert.deepStrictEqual([r.ok, r.rejected], [false, ['1:5']]);
});

test('text with no moments is a single "why" part', () => {
  assert.deepStrictEqual(resolveMoments('Nice work.', rec, 'a.py'), { ok: true, parts: [{ kind: 'why', text: 'Nice work.' }], rejected: [] });
});
