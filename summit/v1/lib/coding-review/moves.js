// ==== Coding review moves — a recording cut into moves for Scott's Session Review ====
// PUBLIC API
//   candidateCodeMoves(recording, fileName) -> [{ id, at, start_ms, end_ms, pause_before_s,
//                                                 before, after, added, removed, edits }]
//   PAUSE_MS — a gap this long or longer between edits starts a new move
// USED BY: the coding review (batch 2026-11-27 item 4b) — the code-side twin of
//   move-review.js candidateMoves (one move per learner turn there, one per stretch of
//   editing here). Not wired yet.
// HIDES: how a recording is cut into moves.
// =====================================================================
//
// WHY MOVES COME FROM CODE: Taylor's rule — facts come from code, the "why" from the AI.
// Each move carries the real code before and after it and its moment (m:ss). The review
// model labels moves by id; it never quotes code and cannot invent a moment, because
// shapeMoves (move-review.js) maps over THESE moves only.
//
// AUDIT: [ASSUMED] PAUSE_MS = 20 s. On Taylor's 13-minute sample, 20 s gives 5 moves
// (first keystroke 1:41, then 5:19, 6:36, 8:12, 12:59). A student who types steadily for 40 minutes gets one huge
// move; a cap on move length is the fix if that shows up.
// AUDIT: pauses are measured between edits that CHANGE text. The recorder opens with an
// empty edit; counting from it would make the time before the first keystroke a "pause".
'use strict';

const { formatMoment } = require('./recording.js');

const PAUSE_MS = 20000;

const apply = (text, e) => text.slice(0, e.offset) + e.newFragment + text.slice(e.offset + e.oldFragment.length);

function candidateCodeMoves(recording, fileName) {
  const file = recording && recording.files.find((f) => f.name === fileName);
  if (!file) return [];
  const moves = [];
  let text = file.start || '';
  let cur = null;
  let lastMs = null;
  for (const e of file.edits) {
    const before = text;
    text = apply(text, e);
    if (!e.oldFragment && !e.newFragment) continue;
    if (!cur || e.ms - lastMs >= PAUSE_MS) {
      cur = {
        id: 'm' + (moves.length + 1),
        at: formatMoment(e.ms),
        start_ms: e.ms,
        end_ms: e.ms,
        pause_before_s: lastMs === null ? 0 : Math.round((e.ms - lastMs) / 1000),
        before,
        after: text,
        added: 0,
        removed: 0,
        edits: 0,
      };
      moves.push(cur);
    }
    cur.end_ms = e.ms;
    cur.after = text;
    cur.added += e.newFragment.length;
    cur.removed += e.oldFragment.length;
    cur.edits += 1;
    lastMs = e.ms;
  }
  return moves;
}

module.exports = { candidateCodeMoves, PAUSE_MS };
