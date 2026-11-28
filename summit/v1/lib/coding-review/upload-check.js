// ==== Coding review upload check — is this code file the one the recording made? ====
// PUBLIC API
//   checkUpload(recording, uploadedName, uploadedText)
//     → { ok: true, file }                                    // review this file
//     | { ok: false, reason: 'not_in_recording' | 'code_differs', message }
//   recording: from readRecording (./recording.js); uploadedName: the file name only.
// USED BY: the coding review upload (batch 2026-11-27 item 2) — not wired yet.
// HIDES: what "the same file" means (line endings only; nothing else is forgiven).
// =====================================================================
//
// Taylor: the rebuilt final code must match the uploaded file after line-ending cleanup.
// A mismatch means the wrong recording — say so plainly, don't review it.
//
// AUDIT: [ASSUMED] the file is found by NAME. A student who renames practice.py to
// practice_final.py before uploading gets "not in this recording" even if the code is
// identical. Matching by content instead would let the name drift; by name is the
// stricter reading of "review only the one the student uploaded".
// AUDIT: only line endings are forgiven. An editor that adds a final newline on save,
// or a BOM, after the recorder stopped makes an honest upload look like the wrong one.
// Seen in no real upload yet; widen here (one place) if it shows up.
'use strict';

const _lines = (s) => String(s).replace(/\r\n?/g, '\n');

function checkUpload(recording, uploadedName, uploadedText) {
  const file = recording.files.find((f) => f.name === uploadedName);
  if (!file) {
    const names = recording.files.map((f) => f.name).join(', ');
    return {
      ok: false,
      reason: 'not_in_recording',
      message: `This recording has no file named ${uploadedName} (it recorded: ${names}). Upload the recording made while you wrote ${uploadedName}.`,
    };
  }
  if (_lines(file.final) !== _lines(uploadedText)) {
    return {
      ok: false,
      reason: 'code_differs',
      message: `The code you uploaded does not match what this recording shows for ${uploadedName}. This is probably the wrong recording, or the file was changed after recording stopped. Upload the matching pair.`,
    };
  }
  return { ok: true, file: file.name };
}

module.exports = { checkUpload };
