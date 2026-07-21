// First-session-probe flow — the two PURE decisions behind running a diagnostic
// probe as session 1 of a project whose course has a published probe material.
// Spec/plan: summit/v1/notes/plans/first_session_probe_plan.md (migration 031).
//
// Everything stateful (DB reads/writes, SSE, the end_intake wiring) lives in
// server.js; these two functions are the isolated, unit-tested decisions it calls.

'use strict';

const { isProbeStatusGating } = require('./probe-on-project.js');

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

// resolveFirstSessionProbeRoute — PURE. The PROBE-FIRST decision (2026-07-21).
// On the FIRST turn of a pre-curriculum project (master IS NULL), decide whether
// the learner runs the diagnostic PROBE, is BLOCKED (probe still preparing), or
// falls through to the Curriculum Designer / normal flow. The probe runs BEFORE
// the designer so the arc is authored already informed by the learner's gaps.
//
//   stage       — projects.stage ('first_session' | 'normal'). onScored flips it
//                 to 'normal' at probe-end, so 'normal' ⇒ the probe already ran.
//   ownProbe    — the project's OWN probe: { materialId, reportMode, status } | null
//                 (from probeOptIn + probeMaterialId → getProbeMaterialStatusById).
//   courseProbe — legacy course-wide PUBLISHED material { materialId, reportMode }
//                 | null (getPublishedProbeMaterialByCourse — pre-040 projects).
//
// Returns one of:
//   { kind: 'preparing' }                          — own probe is decomposing/ready
//        → caller 409s (must not design underneath an unpublished probe).
//   { kind: 'probe', materialId, disclosedMode }   — a PUBLISHED probe resolves AND
//        stage === 'first_session' → mint/resume the probe.
//   { kind: 'none' }                               — no probe, a failed probe, or the
//        probe already ran (stage 'normal') → caller falls through to designer/normal.
function resolveFirstSessionProbeRoute({ stage, ownProbe, courseProbe } = {}) {
  // Own probe still being prepared → block regardless of stage: a probe-opted
  // project isn't usable (and must not be designed) until its probe publishes.
  if (ownProbe && isProbeStatusGating(ownProbe.status)) return { kind: 'preparing' };

  // Resolve the PUBLISHED material: the project's own published probe wins; else
  // fall back to a legacy course-wide published material. A 'failed' own probe is
  // neither gating nor published → it drops to the course fallback (or none).
  let material = null;
  if (ownProbe && ownProbe.status === 'published') {
    material = { materialId: ownProbe.materialId, disclosedMode: ownProbe.reportMode || 'none' };
  } else if (courseProbe) {
    material = { materialId: courseProbe.materialId, disclosedMode: courseProbe.reportMode || 'none' };
  }

  if (material && stage === 'first_session') {
    return { kind: 'probe', materialId: material.materialId, disclosedMode: material.disclosedMode };
  }
  return { kind: 'none' };
}

// extractProbeFindings — PURE. Pull the probe's diagnostic memory out of a
// project's learner memories so the Curriculum Designer's Architect can design
// the arc informed by the gaps (Taylor 2026-07-21). Matches on the memory prefix
// buildProbeMemoryText writes. Returns the joined findings text, or null when the
// project has no probe memory (thin probe / no probe run). FIREWALL-safe: reads
// only learner-facing memories the caller already scoped to this project+user.
function extractProbeFindings(memories) {
  if (!Array.isArray(memories)) return null;
  const found = memories
    .map((m) => (m && typeof m.memory_text === 'string' ? m.memory_text : ''))
    .filter((t) => t.includes(PROBE_MEMORY_PREFIX.trim()));
  return found.length ? found.join('\n\n') : null;
}

module.exports = {
  shouldRouteToProbe,
  buildProbeMemoryText,
  buildApplicationResponse,
  resolveFirstSessionProbeRoute,
  extractProbeFindings,
  PROBE_MEMORY_PREFIX,
  PROBE_MEMORY_MAX,
};
