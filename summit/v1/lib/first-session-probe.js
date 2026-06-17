// First-session-probe flow — the two PURE decisions behind running a diagnostic
// probe as session 1 of a project whose course has a published probe material.
// Spec/plan: summit/v1/notes/plans/first_session_probe_plan.md (migration 031).
//
// Everything stateful (DB reads/writes, SSE, the end_intake wiring) lives in
// server.js; these two functions are the isolated, unit-tested decisions it calls.

'use strict';

const PROBE_MEMORY_PREFIX = 'Probe diagnostic findings:\n';
// recordMemory enforces a 4000-char hard cap; stay safely under it (prefix + body).
const PROBE_MEMORY_MAX = 3990;

// shouldRouteToProbe — the end_intake fork gate (Mechanism A). PURE.
// True iff this is the FIRST session of a project whose course has a PUBLISHED
// probe material. The caller does the cheap stage/courseId check before the async
// material fetch; this is the single source of truth for the final decision (and
// `material` is null when the caller skipped the fetch → false).
function shouldRouteToProbe({ stage, courseId, material } = {}) {
  return stage === 'first_session' && !!courseId && !!material;
}

// buildProbeMemoryText — the probe-end memory payload (Mechanism B). PURE.
// Returns the project-scoped learner-memory text for a scored probe, or null when
// there's nothing to write (thin/incomplete probe → empty/absent student report).
// FIREWALL: only ever the student_report — never the prof_report. Truncated under
// recordMemory's 4000-char cap.
function buildProbeMemoryText(studentReport) {
  if (typeof studentReport !== 'string') return null;
  const trimmed = studentReport.trim();   // copy — emptiness check AND the stored value
  if (!trimmed) return null;
  return (PROBE_MEMORY_PREFIX + trimmed).slice(0, PROBE_MEMORY_MAX);
}

// buildApplicationResponse — combine the learner's typed reply with any uploaded
// file(s) into the single `applicationResponse` the Scorer (A4) grades against the
// application_problem (Mechanism C). When the application problem asks the learner
// to PRODUCE a file (e.g. a pivot table), the file's extracted text IS the artifact
// to score. PURE.
//   typedText  — the learner's trailing chat message content
//   fileTexts  — sessionFiles[sessionId].texts: [{ filename, content }] (or null)
// No upload → returns typedText UNCHANGED (byte-identical to the prior behavior, and
// preserves non-string content). Upload present → labels each file + the written
// reply so A4 can tell the artifact from the commentary.
function buildApplicationResponse(typedText, fileTexts) {
  const files = (Array.isArray(fileTexts) ? fileTexts : [])
    .filter((f) => f && typeof f.content === 'string' && f.content.trim());
  if (files.length === 0) return typedText;
  const fileBlock = files
    .map((f) => `--- UPLOADED FILE: ${f.filename || 'file'} ---\n${f.content}`)
    .join('\n\n');
  const typed = typeof typedText === 'string' ? typedText.trim() : '';
  return typed
    ? `${fileBlock}\n\n--- LEARNER'S WRITTEN RESPONSE ---\n${typed}`
    : fileBlock;
}

module.exports = {
  shouldRouteToProbe,
  buildProbeMemoryText,
  buildApplicationResponse,
  PROBE_MEMORY_PREFIX,
  PROBE_MEMORY_MAX,
};
