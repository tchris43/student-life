// ==== Coding review — the folder's front door ====
// PUBLIC API
//   acceptUpload({ sessionId, codeName, codeBuf, recordingBuf, starters? }, { save, getExisting })
//     starters: { fileName: text } — the professor's starter files (replay starts from them)
//     → { ok: true, file, moves, durationMs }
//     | { ok: false, reason, message }   reason: missing_file | already_reviewed | the reader's
//         (not_gzip | bad_line | no_edits | fragment_mismatch | duplicate_file_name)
//         | the check's (not_in_recording | code_differs)
//     save(row)          — writes the probe_code_reviews row (db.js saveCodeReviewUpload)
//     getExisting(id)    — that session's row, or null (db.js getCodeReview)
//   reviewUpload({ sessionId, problem, codeName, recordingBuf, starters }, deps?) -> review | null
//     writes the move-by-move review (review.js) and stores it; never throws (stores { failed } instead)
//   Also re-exported for the mode and the page: readRecording, resolveMoments, candidateCodeMoves.
// USED BY: server.js POST /api/probe/v2/:sessionId/code-upload (via the codereview probe
//   mode, Taylor 2026-11-27: the coding review is a probe mode; recording logic stays
//   behind this folder).
// HIDES: the recorder's format, the replay, the match rule, how moves are cut, the row shape.
// =====================================================================
//
// The caller checks WHO is asking (session owner, codereview pedagogy). This file checks
// WHAT was sent, and stores nothing unless the recording, the code file and the moves all
// line up. Taylor: a mismatch means the wrong recording — say so plainly, don't review it.
//
// AUDIT: [ASSUMED] a re-upload replaces the row until a review exists; after that it is
// refused, because the review's moments would no longer match the stored recording.
// AUDIT: the raw recording is stored as uploaded (Taylor: it is the proof behind every
// moment) and still carries the full path inside each event. Never serve it to a browser.
'use strict';

const crypto = require('node:crypto');
const { readRecording, codeAt, formatMoment, parseMoment, RecordingError } = require('./recording.js');
const { checkUpload } = require('./upload-check.js');
const { candidateCodeMoves } = require('./moves.js');
const { resolveMoments } = require('./moments.js');

const _fileName = (s) => String(s || '').split(/[\\/]/).filter(Boolean).pop() || '';

async function acceptUpload({ sessionId, codeName, codeBuf, recordingBuf, starters }, { save, getExisting }) {
  const file = _fileName(codeName);
  if (!Buffer.isBuffer(codeBuf) || !Buffer.isBuffer(recordingBuf) || !file) {
    return { ok: false, reason: 'missing_file', message: 'Upload both files: your code file and the recording (.recording.jsonl.gz).' };
  }
  const existing = getExisting ? await getExisting(sessionId) : null;
  // A review that FAILED to write does not lock the upload: the student may try again.
  if (existing && existing.review && !existing.review.failed) {
    return { ok: false, reason: 'already_reviewed', message: 'This session already has a review, so its upload can no longer be replaced.' };
  }

  let recording;
  try {
    recording = readRecording(recordingBuf, { starters: starters || {} });
  } catch (err) {
    if (err instanceof RecordingError) return { ok: false, reason: err.reason, message: err.message };
    throw err;
  }
  const code = codeBuf.toString('utf8');
  const check = checkUpload(recording, file, code);
  if (!check.ok) return { ok: false, reason: check.reason, message: check.message };

  const moves = candidateCodeMoves(recording, file);
  await save({
    session_id: sessionId,
    file_name: file,
    code,
    recording_gz_b64: recordingBuf.toString('base64'),
    recording_sha256: crypto.createHash('sha256').update(recordingBuf).digest('hex'),
    recording_bytes: recordingBuf.length,
    duration_ms: recording.durationMs,
    moves,
    focus: recording.focus,
    review: null,
  });
  return { ok: true, file, moves: moves.length, durationMs: recording.durationMs };
}

// Write the review for an accepted upload and store it (Taylor's go, 2026-12-01).
// Re-reads the same bytes acceptUpload checked, so the moves are the stored ones.
// NEVER throws: any failure stores { failed: true, reason, at } so the page can say so
// and the student may upload again, and returns null.
async function reviewUpload({ sessionId, problem, codeName, recordingBuf, starters }, deps = {}) {
  const { writeReview } = require('./review.js');
  const saveReview = deps.saveReview || require('../../db.js').saveCodeReviewResult;
  try {
    const file = _fileName(codeName);
    const recording = readRecording(recordingBuf, { starters: starters || {} });
    const moves = candidateCodeMoves(recording, file);
    const review = await writeReview({ problem, recording, fileName: file, moves, sessionId }, deps);
    await saveReview(sessionId, review);
    return review;
  } catch (err) {
    console.error(`[code-review] review failed session=${sessionId}:`, err && err.message);
    try { await saveReview(sessionId, { failed: true, reason: String((err && err.message) || err).slice(0, 300), at: new Date().toISOString() }); } catch (e) {
      console.error(`[code-review] could not store the failure session=${sessionId}:`, e && e.message);
    }
    return null;
  }
}

module.exports = {
  acceptUpload, reviewUpload,
  readRecording, codeAt, formatMoment, parseMoment, RecordingError,
  resolveMoments, candidateCodeMoves,
};
