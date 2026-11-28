// ==== Coding review moments — turn the AI's [moment m:ss] citations into real code ====
// PUBLIC API
//   resolveMoments(reviewText, recording, fileName)
//     → { ok: true,  parts: [{ kind: 'why', text } | { kind: 'snapshot', moment, code }], rejected: [] }
//     | { ok: false, parts, rejected: ['m:ss', ...] }      // a made-up or malformed moment
// USED BY: the coding review writer (batch 2026-11-27 item 4) — not wired yet.
// HIDES: the citation syntax and how a moment maps to a snapshot.
// =====================================================================
//
// Taylor's rule: facts come from code, the "why" from the AI, and they look different.
// The AI never quotes code; it writes [moment m:ss] and this file inserts the code as it
// stood then. Any moment the recording does not have is rejected, never clamped — the
// caller must not show a review with a rejected moment (same shape as Scott's [turn N],
// #394).
//
// AUDIT: a moment "exists" when it falls inside the recording (0:00 to its last event).
// A moment in a long pause is real — the snapshot is the code as it sat — so this does
// not require an edit at that second.
'use strict';

const { codeAt, parseMoment } = require('./recording.js');

const MOMENT = /\[moment\s+([^\]]*)\]/g;

function resolveMoments(reviewText, recording, fileName) {
  const text = String(reviewText);
  const parts = [];
  const rejected = [];
  let last = 0;
  const why = (s) => { if (s) parts.push({ kind: 'why', text: s }); };

  for (const m of text.matchAll(MOMENT)) {
    why(text.slice(last, m.index));
    last = m.index + m[0].length;
    const label = m[1].trim();
    const endMs = parseMoment(label);
    const startMs = endMs === null ? null : endMs - 999;
    if (startMs === null || startMs > recording.durationMs) {
      rejected.push(label);
      continue;
    }
    parts.push({ kind: 'snapshot', moment: label, code: codeAt(recording, fileName, endMs) });
  }
  why(text.slice(last));
  return { ok: rejected.length === 0, parts, rejected };
}

module.exports = { resolveMoments };
