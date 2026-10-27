// ==== Challenge material — a verified generated problem becomes a probe material ====
// PUBLIC API
//   startChallengeMaterial({ ownerUserId, difficulty, focus, audience, reportMode, courseId }, deps)
//       -> Promise<materialId>   the row exists at once ('decomposing'); generation runs on
//          deps.runInBackground and ends 'ready' (class) / 'published' (self) / 'failed'
//   regenerateChallengeMaterial({ materialId, ownerUserId }, deps) -> Promise<void>
//   reviewView(row) -> what the owning professor sees to approve the problem
//   DAILY_LIMIT
// USED BY: server.js /api/challenge/* routes
// TO CHANGE: who may start or see a challenge is a ruling (#164, #165) — read them first.
// ====
// =====================================================================
// lib/probe/modes/challenge/material.js — FRESH PROBLEMS BECOME MATERIALS (CM-13, CM-04)
// =====================================================================
//
// IN ONE LINE: a challenge material is an ordinary probe_materials row whose payload is
// a generated, verified problem and whose probe_config says { pedagogy: 'challenge',
// audience, difficulty, focus } — so the existing start, resume, publish and report
// paths serve it, and the session is stamped 'challenge' at mint (CM-04/CM-14).
//
// TWO AUDIENCES (rulings #164 item 9, #165):
//   self  — a student's own practice: published as soon as it verifies; the student owns
//           it, and returning opens THEIR interview/report (the #87 fresh-preview rule is
//           skipped for these, db.getOwnProbeSessionForMaterial).
//   class — a professor's assignment: left 'ready' so the professor reviews the problem
//           (statement, reference, approaches, hints) and can regenerate before
//           publishing it through the existing publish route. Every student on the link
//           gets the same problem.
//
// AUDIT: generation takes about a minute, so it runs after the response (the client
// polls the existing /api/probe/v2/material/:id/status). A server restart mid-generation
// strands the row at 'decomposing'; the stale-carve sweep that fails stuck carves covers
// it only if it keys on payload_status, not on carve-specific columns — unverified.
// =====================================================================
'use strict';

const DAILY_LIMIT = 5;
const AUDIENCES = ['self', 'class'];

function titleFor(problem) { return `Interview: ${problem.title}`; }

async function startChallengeMaterial({ ownerUserId, difficulty, focus, audience, reportMode, courseId }, deps) {
  const { db, generate, runInBackground } = deps;
  if (!AUDIENCES.includes(audience)) { const e = new Error('bad audience'); e.code = 'bad_request'; throw e; }
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  if (await db.countChallengeMaterialsSince(ownerUserId, since) >= DAILY_LIMIT) {
    const e = new Error('daily limit'); e.code = 'daily_limit'; throw e;
  }
  const probeConfig = { pedagogy: 'challenge', audience, difficulty: difficulty || 'Medium', focus: focus || null };
  const materialId = await db.createProbeMaterial({
    ownerUserId, title: 'Interview (generating…)', courseId: audience === 'class' ? courseId : null,
    reportMode: audience === 'class' ? (reportMode || 'none') : 'none', probeConfig, payloadStatus: 'decomposing',
  });
  runInBackground(async () => {
    try {
      const problem = await generate({ difficulty: probeConfig.difficulty, focus: probeConfig.focus, userId: ownerUserId });
      await db.setProbePayload(materialId, ownerUserId, problem, probeConfig);
      if (db.setProbeMaterialTitle) await db.setProbeMaterialTitle(materialId, ownerUserId, titleFor(problem));
      if (audience === 'self') await db.publishProbeMaterial(materialId, ownerUserId);
    } catch (e) {
      console.error(`[challenge] generation failed material=${materialId}: ${e && e.message}`);
      try { await db.markProbeMaterialFailed(materialId, ownerUserId); } catch (_) { /* row stays decomposing; sweep */ }
    }
  });
  return materialId;
}

// A professor's "try another problem" before publishing. Only while not yet published:
// a student may already hold a link to a published one.
async function regenerateChallengeMaterial({ materialId, ownerUserId }, deps) {
  const { db, generate } = deps;
  // Owner-scoped, and null for a self-serve challenge (db.getProbeMaterialConfig firewall).
  const cfg = await db.getProbeMaterialConfig(materialId, ownerUserId);
  if (!cfg) { const e = new Error('not found'); e.code = 'not_found'; throw e; }
  const pc = cfg.probeConfig || {};
  if (pc.pedagogy !== 'challenge') { const e = new Error('not a challenge'); e.code = 'not_found'; throw e; }
  if (cfg.status === 'published') { const e = new Error('published'); e.code = 'published'; throw e; }
  // "Try another problem" is a paid generation too: it counts toward the daily limit (#164 item 11).
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  if (await db.countChallengeMaterialsSince(ownerUserId, since) >= DAILY_LIMIT) {
    const e = new Error('daily limit'); e.code = 'daily_limit'; throw e;
  }
  const problem = await generate({ difficulty: pc.difficulty, focus: pc.focus, userId: ownerUserId });
  const wrote = await db.replaceProbePayload(materialId, ownerUserId, problem);
  if (wrote === false) { const e = new Error('not replaced'); e.code = 'published'; throw e; }
  if (db.setProbeMaterialTitle) await db.setProbeMaterialTitle(materialId, ownerUserId, titleFor(problem));
}

// The owning professor's review of a generated problem. Owner-only by the caller's
// lookup (getProbeMaterialConfig is owner-scoped). It INCLUDES the reference: the
// professor is the one approving it. Never send this to a student.
function reviewView(cfg) {
  const p = cfg.payload || {};
  return {
    status: cfg.status,
    title: p.title, statement: p.statement, function_name: p.function_name, params: p.params, returns: p.returns,
    constraints: p.constraints, examples: p.examples, clarifications: p.clarifications,
    approaches: p.approaches, key_insight: p.key_insight, hints: p.hints, edge_cases: p.edge_cases, optimal: p.optimal,
    reference_solution: p.reference_solution, verified: p.verified, difficulty: p.difficulty, focus: p.focus,
  };
}

module.exports = { startChallengeMaterial, regenerateChallengeMaterial, reviewView, DAILY_LIMIT };
