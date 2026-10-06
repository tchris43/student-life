// First-session-probe flow — the two PURE decisions behind running a diagnostic
// probe as session 1 of a project whose course has a published probe material.
// Spec/plan: summit/v1/notes/plans/first_session_probe_plan.md (migration 031).
//
// Everything stateful (DB reads/writes, SSE, the end_intake wiring) lives in
// server.js; these two functions are the isolated, unit-tested decisions it calls.

'use strict';

const { isProbeStatusGating } = require('./probe-on-project.js');

const PROBE_MEMORY_PREFIX = 'Probe diagnostic findings:\n';
// What the Architect's `learner_diagnostic` carries when the diagnostic READ failed
// (DB error) rather than when no probe ran. Absence and read-failure were identical
// until 2026-07-29, so a transient miss made the Architect assert to the learner
// "No diagnostic probe ran before this session" — a false denial. This value keeps
// the field PRESENT-but-empty so the Architect sizes from material weight (same as
// no probe) without denying that a probe happened.
// AUDIT: agent_master_architect.md:33 has no explicit "unknown" branch — it reads
// presence/absence. This leans on "a probe samples — it does not prove: where its
// evidence is thin, keep the depth" (:92). Prompt wording for the unknown case is a
// Scott/Taylor call, not settled here.
const PROBE_DIAGNOSTIC_UNAVAILABLE =
  '(unavailable — this project\'s diagnostic could not be read this turn; '
  + 'do not conclude from this whether a probe ran)';
// recordMemory enforces a 4000-char hard cap; stay safely under it (prefix + body).
const PROBE_MEMORY_MAX = 3990;
// #195 item 7a: the machine-readable line the Architect's lane rule reads to route
// word/wording gaps to the Fluency drill queue instead of a teaching session.
const PROBE_FLUENCY_GAP_PREFIX =
  '\n\nWord/wording gaps (concept held, only the term/phrasing is thin — route to '
  + 'the Fluency drill queue, NOT a teaching session):\n';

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
function buildProbeMemoryText(studentReport, gapClasses = null) {
  if (typeof studentReport !== 'string') return null;
  const trimmed = studentReport.trim();   // copy — emptiness check AND the stored value
  if (!trimmed) return null;
  const base = PROBE_MEMORY_PREFIX + trimmed;
  // #195 item 7a: append the term/polish (word/wording) gaps as a machine-readable
  // list so the Architect routes them to the Fluency queue. CONCEPT-classed gaps are
  // omitted here — they stay in the teaching arc (today's behavior). Absent/empty
  // gapClasses → prose-only memory, byte-identical to the prior behavior.
  const fluencyGaps = (Array.isArray(gapClasses) ? gapClasses : []).filter(
    (g) => g && (g.class === 'term' || g.class === 'polish')
      && typeof g.principle_id === 'string' && g.principle_id.trim(),
  );
  if (fluencyGaps.length === 0) return base.slice(0, PROBE_MEMORY_MAX);
  // Label first (the Architect never sees the probe's id→label map, so the NAME is
  // what it can act on); the raw id rides in brackets for traceability. No label →
  // fall back to the bare id (better a slug than a dropped gap).
  const section = PROBE_FLUENCY_GAP_PREFIX
    + fluencyGaps.map((g) => {
      const id = g.principle_id.trim();
      const label = typeof g.label === 'string' && g.label.trim() ? g.label.trim() : null;
      return label ? `- ${label} (${g.class}) [${id}]` : `- ${id} (${g.class})`;
    }).join('\n');
  // Reserve room for the routing section so a long student report can't truncate the
  // machine-readable signal away. Whole thing is still capped as a final backstop.
  const room = Math.max(0, PROBE_MEMORY_MAX - section.length);
  return (base.slice(0, room) + section).slice(0, PROBE_MEMORY_MAX);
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
//
// FIELD NAME (fixed 2026-07-29): the real caller is db.listProjectMemories, which
// maps rows to CAMELCASE (`memoryText`, db.js:2313-2320). This read `memory_text`
// only — always undefined → always null → the Architect designed every curriculum
// blind and told learners "no diagnostic probe ran." Silent in prod 2026-07-21 →
// 2026-07-29. `memory_text` stays accepted as a fallback so a raw Supabase row
// (a future caller bypassing the db.js mapper) still resolves.
// AUDIT: if db.js ever renames memoryText, projects-db.test.js D13f goes red —
// that seam test, not this comment, is what holds the contract.
function extractProbeFindings(memories) {
  if (!Array.isArray(memories)) return null;
  const found = memories
    .map((m) => {
      if (!m) return '';
      if (typeof m.memoryText === 'string') return m.memoryText;
      if (typeof m.memory_text === 'string') return m.memory_text;
      return '';
    })
    // ANCHORED (2026-07-29): buildProbeMemoryText always writes the marker at
    // position 0 (:39), so match the write contract exactly. A substring match
    // promoted any A4 session note that merely QUOTED the phrase into the
    // Architect's gap map — a session note read as probe evidence.
    .filter((t) => t.startsWith(PROBE_MEMORY_PREFIX.trim()));
  return found.length ? found.join('\n\n') : null;
}

// resolveIntakeProbeFork — "will this project session become a probe at end of
// intake?" THE ONE PREDICATE for that question (rulings #104/#108, 2026-10-05).
// Two callers in server.js must agree, so both call this:
//   - the end-of-intake hand-off (probeForkPromise -> convertSessionToProbeV2);
//   - the first-turn agreements check in the session-start gate (#104).
// Pinned by tests/contracts/intake-probe-fork-predicate.test.js against a truth
// table (stage x own probe x course probe x curriculum).
//
// Logic moved VERBATIM from probeForkPromise: the project must be in its
// first_session stage; its OWN probe wins when published; else the legacy
// course-wide published material. Curriculum / master gameplan is NOT a term —
// the hand-off never read it (see the contract test header).
// deps: { getProjectProbeRouting, getProbeMaterialStatusById, getPublishedProbeMaterialByCourse }
// Returns { materialId, reportMode } | null. Lets dep errors THROW: each caller
// picks its own safe direction (the hand-off degrades to tutoring; the first-turn
// check refuses with 503).
// AUDIT: getProjectProbeRouting itself returns null on a read error (db.js), which
// reads here as "no probe" — the first-turn check then does not gate. The hand-off
// gate (gateIntakeProbeFork) is what still stops a conversion in that case.
async function resolveIntakeProbeFork(deps, userId, projectId) {
  const proj = await deps.getProjectProbeRouting(userId, projectId);
  if (!proj || proj.stage !== 'first_session') return null;
  if (proj.probeOptIn && proj.probeMaterialId) {
    const st = await deps.getProbeMaterialStatusById(proj.probeMaterialId);
    if (st && st.status === 'published') {
      return { materialId: proj.probeMaterialId, reportMode: st.reportMode };
    }
  }
  if (proj.courseId) {
    return (await deps.getPublishedProbeMaterialByCourse(proj.courseId)) || null;
  }
  return null;
}

// gateIntakeProbeFork — the LAST check at the end-of-intake hand-off (ruling #106).
// Given the material the fork resolved to (or null), returns it only if the student
// has a terms acceptance AND a consent record on file at THIS moment; otherwise null,
// and the session simply continues as plain tutoring — no refusal, no stranded
// student, no probe row, no probe credit. This is what covers sessions the first-turn
// check (#104) never saw: mid-intake at deploy, resumed via /?sessionId=, or whose
// probe was published after their first turn.
// deps: { getProbeStartAgreements }
// AUDIT: a failed agreements read also returns null — never convert on an unknown.
async function gateIntakeProbeFork(material, deps, userId) {
  if (!material) return null;
  let agreements;
  try {
    agreements = await deps.getProbeStartAgreements(userId);
  } catch (err) {
    console.error(`[end_intake] agreements check failed — keeping the session as tutoring user=${userId}:`, err && err.message);
    return null;
  }
  if (!agreements || !agreements.terms || !agreements.consent) {
    console.warn(`[end_intake] probe conversion skipped — agreements missing user=${userId} terms=${!!(agreements && agreements.terms)} consent=${!!(agreements && agreements.consent)}`);
    return null;
  }
  return material;
}

// shouldPersistProjectMaster — does this session's A2 gameplan become the project's
// MASTER gameplan? (ruling #109, 2026-10-05)
// Yes on a project's first successful synthesis (no master before A2) — EXCEPT when
// the end-of-intake hand-off resolved to a probe and skipped it for missing terms or
// consent (gateIntakeProbeFork, #106). Writing the master there would end the
// project's eligibility for the diagnostic for good: the probe-first door fires only
// with no master, and isProjectTrackSession routes everything with a master to the
// project track.
// TRACK CONSEQUENCE (accepted, ruling #109): with no master, the rest of that session
// runs on the STANDALONE track — standard Agent 3 with its own session gameplan,
// standalone scoring and memory — instead of switching to the project track after A2.
function shouldPersistProjectMaster({ synthesisSucceeded, projectId, masterBeforeA2, probeSkippedForAgreements }) {
  return !!(synthesisSucceeded && projectId && !masterBeforeA2 && !probeSkippedForAgreements);
}

module.exports = {
  shouldPersistProjectMaster,
  resolveIntakeProbeFork,
  gateIntakeProbeFork,
  shouldRouteToProbe,
  buildProbeMemoryText,
  buildApplicationResponse,
  resolveFirstSessionProbeRoute,
  extractProbeFindings,
  PROBE_MEMORY_PREFIX,
  PROBE_DIAGNOSTIC_UNAVAILABLE,
  PROBE_MEMORY_MAX,
  PROBE_FLUENCY_GAP_PREFIX,
};
