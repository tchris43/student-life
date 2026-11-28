// ==== Code recording reader — rebuild a student's file from a BYU CS Code Recorder log ====
// PUBLIC API
//   readRecording(gzBuffer, { starters }?) → { files: [{ name, start, edits: [{ ms, offset, oldFragment, newFragment }],
//                                          final }],
//     starters: { fileName: text } — the professor's starter files; a file's replay starts
//     from its starter text (else from empty).
//                               focus: [{ ms, focused }], startedAt, durationMs }
//     ms = milliseconds since the recording's first event. Throws RecordingError.
//     historyGaps = snapshots after the first event (edits the recorder could not log)
//   applyEdit(text, edit) → text after one edit (a snapshot replaces the whole file)
//   codeAt(recording, name, ms) → the file's text after every edit at or before ms
//                                  (null for a file the recording does not have)
//   formatMoment(ms) → 'm:ss'      parseMoment('m:ss') → ms, or null if malformed
//   RecordingError — .reason: not_gzip | bad_line | no_edits | fragment_mismatch |
//                    duplicate_file_name
// USED BY: the coding review (batch 2026-11-27): the upload check (item 2) and the
//   [moment m:ss] snapshots in the review (item 4).
// HIDES: the recorder's event format, gzip, the edit replay, and the file path.
// =====================================================================
//
// IN ONE LINE: replays every recorded edit, in order, and refuses rather than guesses
// the moment anything does not add up.
//
// PRIVACY (Taylor ruled 2026-11-27): the recorder's "document" field is the full path,
// which carries the computer username (c:\Users\<name>\...). Only the file name ever
// leaves this file; the path is read once, to group edits, and dropped.
//
// focusStatus events (left / returned to the editor) are kept as timed facts only —
// { ms, focused } — and must never be read as motive or as cheating (Taylor).
//
// BORDER QUESTIONS (CLAUDE.md "outside-code borders"):
// 1. If the recorder's format changes, this file is the one place that breaks, and it
//    breaks loudly: a moved field throws bad_line / fragment_mismatch, never a wrong file.
// 2. Running twice: pure — the same bytes give the same result.
// 3. Tests run against Taylor's one real recording (VS Code, recorder 2026.5.1) and
//    hand-built events. PyCharm recordings and other recorder versions are unseen.
'use strict';

const zlib = require('node:zlib');

class RecordingError extends Error {
  constructor(reason, message) {
    super(message || reason);
    this.name = 'RecordingError';
    this.reason = reason;
  }
}

// The last path segment, for both Windows and POSIX paths.
function _fileName(documentPath) {
  return String(documentPath).split(/[\\/]/).filter(Boolean).pop() || '';
}

function _parseLines(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 2 || buf[0] !== 0x1f || buf[1] !== 0x8b) {
    throw new RecordingError('not_gzip', 'This is not a recording file (it is not gzip-compressed). Upload the .recording.jsonl.gz the recorder saved.');
  }
  let text;
  try {
    text = zlib.gunzipSync(buf).toString('utf8');
  } catch (_) {
    throw new RecordingError('not_gzip', 'The recording file is damaged and cannot be opened.');
  }
  const events = [];
  text.split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    let e;
    try { e = JSON.parse(line); } catch (_) { e = null; }
    const time = e && Date.parse(e.timestamp);
    if (!e || typeof e.type !== 'string' || !Number.isFinite(time)) {
      throw new RecordingError('bad_line', `The recording has an unreadable line (line ${i + 1}).`);
    }
    if (e.type === 'edit' && (typeof e.document !== 'string' || !Number.isInteger(e.offset) || e.offset < 0
      || typeof e.oldFragment !== 'string' || typeof e.newFragment !== 'string')) {
      throw new RecordingError('bad_line', `The recording has an edit it cannot read (line ${i + 1}).`);
    }
    events.push({ ...e, time });
  });
  return events;
}

// SNAPSHOT (BYU-CS-Course-Ops/jetbrains-recorder RECORDING_FORMAT.md, "Snapshot Event"):
// "Snapshots are encoded as edit events with: offset = 0, oldFragment === newFragment",
// emitted "instead of a delta when it cannot prove that the delta replays cleanly". A
// snapshot SETS the whole file to newFragment. The recorder's opening event is one (an
// empty file in Taylor's sample; the starter text, presumably, on a starter file).
// AUDIT: by that rule a genuine no-op edit at offset 0 is indistinguishable from a
// snapshot; the doc defines it as a snapshot, so it is read as one.
const isSnapshot = (e) => e.offset === 0 && e.oldFragment === e.newFragment;

// The ONE replay step, shared by readRecording, codeAt and moves.js.
function applyEdit(text, e) {
  if (e.snapshot || isSnapshot(e)) return e.newFragment;
  return text.slice(0, e.offset) + e.newFragment + text.slice(e.offset + e.oldFragment.length);
}

function readRecording(buf, { starters = {} } = {}) {
  const events = _parseLines(buf);
  const edits = events.filter((e) => e.type === 'edit');
  if (!edits.length) throw new RecordingError('no_edits', 'The recording has no edits in it.');

  // AUDIT: events are replayed in FILE order, not re-sorted by timestamp. The recorder
  // writes them in the order they happened; re-sorting could reorder two edits that
  // share a millisecond and break the replay.
  const t0 = events[0].time;
  const byName = new Map();   // name → { path, edits, text }
  edits.forEach((e, i) => {
    const name = _fileName(e.document);
    let f = byName.get(name);
    if (!f) {
      // The file's starting text: the professor's starter if supplied, else the recorder's
      // OPENING snapshot (it opens every file with one — Taylor's PyCharm + VS Code
      // recordings, 2026-11-27), else empty. Without this, the opening snapshot replays
      // onto '' and every review shows move 1 as "edits not recorded".
      const start = typeof starters[name] === 'string' ? starters[name] : (isSnapshot(e) ? e.newFragment : '');
      f = { path: e.document, edits: [], start, text: start, gaps: 0 };
      byName.set(name, f);
    }
    if (f.path !== e.document) {
      throw new RecordingError('duplicate_file_name', `The recording has two different files named ${name}; it cannot tell them apart.`);
    }
    const snapshot = isSnapshot(e);
    // A snapshot after this file's first event means edits went unrecorded (recan counts
    // these as "snapshot recovery" → analysis_incomplete). The opening one is not a gap.
    if (snapshot && f.edits.length) f.gaps += 1;
    const at = f.text.slice(e.offset, e.offset + e.oldFragment.length);
    if (!snapshot && (e.offset > f.text.length || at !== e.oldFragment)) {
      // AUDIT: the commonest honest cause is starter code the recording never typed — the
      // first edits land inside the professor's file. Seed it via `starters`.
      throw new RecordingError('fragment_mismatch', `The recording does not add up at edit ${i + 1} (${name}): the text it says it replaced is not there.${f.start ? '' : ' If you started from starter code, the starter file is needed to read this recording.'}`);
    }
    const edit = { ms: e.time - t0, offset: e.offset, oldFragment: e.oldFragment, newFragment: e.newFragment };
    if (snapshot) edit.snapshot = true;
    f.text = applyEdit(f.text, edit);
    f.edits.push(edit);
  });

  return {
    files: [...byName.entries()].map(([name, f]) => ({ name, start: f.start, edits: f.edits, final: f.text, historyGaps: f.gaps })),
    focus: events.filter((e) => e.type === 'focusStatus').map((e) => ({ ms: e.time - t0, focused: e.focused === true })),
    startedAt: new Date(t0).toISOString(),
    durationMs: events[events.length - 1].time - t0,
  };
}

function codeAt(recording, name, ms) {
  const f = recording && recording.files.find((x) => x.name === name);
  if (!f) return null;
  let text = f.start || '';
  for (const e of f.edits) {
    if (e.ms > ms) break;
    text = applyEdit(text, e);
  }
  return text;
}

function formatMoment(ms) {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// 'm:ss' → the END of that second, so [moment 1:05] includes an edit at 1:05.400.
function parseMoment(text) {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(String(text).trim());
  return m ? (Number(m[1]) * 60 + Number(m[2])) * 1000 + 999 : null;
}

module.exports = { readRecording, codeAt, applyEdit, formatMoment, parseMoment, RecordingError };
