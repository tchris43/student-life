// Carry a probe's findings into the project seeded from it (L24, 2026-09-30).
//
// IN ONE LINE: "create a project from these gaps" must leave the gaps ON the project,
// in the one shape the design path already reads.
//
// The course-probe path writes a project-scoped "Probe diagnostic findings:" memory
// when scoring finishes (server.js onScored → buildProbeMemoryText). The Architect
// reads it as `learner_diagnostic`; the Intake sees `diagnostic_present`
// (lib/curriculum-designer.js buildDesignContextBlock). The seed path never wrote
// one, so a seeded project designed blind. This writes the same memory, through the
// same builder, so there is ONE format and one reader.
//
// It does NOT copy the probe material's text — see db.getProbeCarryForSeed's firewall.

'use strict';

const firstSessionProbe = require('./first-session-probe.js');

// The RPC's fallback name when the report carries no topic (migration 027:65).
// Every v2 probe hits it, because v2 never writes probe_report.topic.
const PLACEHOLDER_PROJECT_NAME = 'Your Summit project';

// Returns { memory: 'written'|'already'|'none', topic } — topic is the name the
// project ends up with. Throws on a read/write failure; the caller decides whether
// that fails the request (the seed handler does not — see server.js).
// A practice interview's findings as text for the project designer (#136: the mode's
// own kind/label/words ride as text). Only what the student did not show unaided; null
// when there is nothing to carry, so no empty memory is written.
function challengeFindingsText(evidence) {
  const items = ((evidence && evidence.items) || []).filter((i) => i && (i.status === 'missed' || i.status === 'shown_with_help'));
  if (!items.length) return null;
  return 'Practice interview findings (things to work on):' + NL + items.map((i) => {
    const fix = i.extras && i.extras.true ? ` What's true: ${i.extras.true}` : '';
    return `- ${i.label}${i.status === 'shown_with_help' ? ' (got there with help)' : ''}. They said: "${String(i.said || '').slice(0, 200)}".${fix}`;
  }).join(NL);
}
const NL = String.fromCharCode(10);

async function carryProbeIntoSeededProject({ db, userId, projectId, probeSessionId, topic }) {
  const carry = await db.getProbeCarryForSeed(probeSessionId);
  // Defense in depth: the handler already resolved the probe through the
  // caller-scoped getOwnedProbeWithGaps; re-check, because this read is not scoped.
  if (!carry || carry.userId !== userId) return { memory: 'none', topic };

  let memory = 'none';
  // CM-18: an interview's findings are its evidence items the student did NOT show
  // unaided (#136: missed + shown_with_help), as plain text under the same prefix, so
  // the idempotency check below treats it like any probe memory.
  const memoryText = carry.pedagogy === 'challenge'
    ? firstSessionProbe.buildProbeMemoryText(challengeFindingsText(carry.evidence), null)
    : firstSessionProbe.buildProbeMemoryText(carry.studentReport, carry.gapClasses);
  if (memoryText) {
    // IDEMPOTENCY: the seed endpoint is find-or-return (success.html reloads, double
    // clicks), so the carry runs on every call. A second identical memory would show
    // the Architect the gap map twice.
    // AUDIT: a null read is a DB ERROR, not "no memories" — throw rather than write,
    // so a transient failure can't produce a duplicate. The next call retries.
    // AUDIT: limit is wide on purpose — a re-click on an OLD report, after the
    // project has piled up session memories, must still find the original findings
    // rather than write a fresh copy that resurfaces stale gaps as newest.
    const existing = await db.listProjectMemories({ userId, projectId, scope: 'project', limit: 1000 });
    if (existing === null) throw new Error('listProjectMemories failed');
    if (firstSessionProbe.extractProbeFindings(existing)) {
      memory = 'already';
    } else {
      let consent = false;
      try {
        const prof = await db.getProfile(userId);
        consent = !!(prof && prof.consentResearch);
      } catch (_) { /* default non-consenting — same as onScored */ }
      await db.recordMemory({ userId, projectId, sessionId: probeSessionId, memoryText, consent });
      memory = 'written';
    }
  }

  // Name + scope from the material title, ONLY over the placeholder: a learner who
  // already renamed their project keeps their name. Scope is what the Intake reads
  // as the topic — without it, it opens "what are you here to learn?".
  // AUDIT: a learner who renames the project BACK to the exact placeholder string
  // gets it overwritten on the next seed call. Vanishingly rare; accepted.
  let finalTopic = topic;
  if (topic === PLACEHOLDER_PROJECT_NAME && carry.materialTitle) {
    await db.updateProject({
      userId,
      projectId,
      fields: { name: carry.materialTitle, scopeDescription: carry.materialTitle },
    });
    finalTopic = carry.materialTitle;
  }
  return { memory, topic: finalTopic };
}

module.exports = { carryProbeIntoSeededProject, challengeFindingsText, PLACEHOLDER_PROJECT_NAME };
