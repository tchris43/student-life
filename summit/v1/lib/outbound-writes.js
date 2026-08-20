'use strict';

// =====================================================================
// outbound-writes.js — the three continuity writes, one implementation
// =====================================================================
// WHY THIS EXISTS (#305). These three writes — project memory, durable
// learner-style ops, and fluency-gap routing — have always been driven by A4's
// score output. Scott's project-mode cut moves them to A5: in a project, A4
// judges only, and A5 becomes the sole outbound writer.
//
// The dangerous way to do that is to copy the three write blocks into the A5
// path. Then the same three writes exist twice, and the next fix to one of them
// (a consent rule, a cap, an error posture) lands in one copy. The learner whose
// session took the other branch silently gets the old behavior.
//
// So the blocks moved here unchanged, and BOTH paths call this:
//   standalone → A4's score output feeds it (exactly as before)
//   project    → A5's output feeds it (same fields, same shapes, new author)
//
// THE INVARIANT THIS PROTECTS, stated plainly: whoever writes these fields, the
// learner's continuity memory is written exactly once, the same way. The failure
// if that breaks is that continuity memory silently stops being written — no
// error, nothing visible until a later session opens without the learner's
// history.
//
// FAIL POSTURE — unchanged from the original blocks and load-bearing: every write
// is individually guarded and individually try/caught, because the SCORE is the
// canonical learner artifact and a memory failure must never break the response
// the learner is waiting on. This function never throws.
//
// AUDIT: `persisted` is still required. A memory write attached to a score that
// did not land would outlive a session the learner has no record of.

// ---------------------------------------------------------------------
// applyOutboundWrites({ fields, meta, sessionId, persisted, db, label })
//   -> Promise<{ memory, styleOps, fluencyGaps }>   (each: 'written'|'skipped'|'failed')
// ---------------------------------------------------------------------
// `fields`  — { memory_summary, learner_style_ops, fluency_gaps }, from A4
//             (standalone) or A5 (project). Any may be absent; absent is a no-op.
// `meta`    — the session meta: { projectId, userId, consent }.
// `label`   — who is writing, for logs ('score' or 'a5'). Purely diagnostic, but
//             it is how you tell in production which author actually wrote a
//             given session's memory.
async function applyOutboundWrites({
  fields, meta, sessionId, persisted, db, label = 'score',
} = {}) {
  const result = { memory: 'skipped', styleOps: 'skipped', fluencyGaps: 'skipped' };
  const f = fields || {};
  const m = meta || {};
  if (!persisted || !db) return result;

  // ---- (1) Project-scoped memory ----
  if (
    m.projectId
    && m.userId
    && f.memory_summary
    && typeof f.memory_summary === 'string'
    && f.memory_summary.trim().length > 0
  ) {
    try {
      await db.recordMemory({
        userId: m.userId,
        projectId: m.projectId,
        sessionId,
        memoryText: f.memory_summary,
        consent: !!m.consent,
      });
      result.memory = 'written';
    } catch (err) {
      result.memory = 'failed';
      console.error(`[${label}] project memory write failed session=${sessionId}:`, err.message);
    }
  }

  // ---- (1b) Durable learner-style ops (bug #91 / #163) ----
  // Fires on any close (project OR standalone) with a user — deliberately NOT
  // gated on projectId, unlike the two either side of it.
  if (
    m.userId
    && Array.isArray(f.learner_style_ops)
    && f.learner_style_ops.length > 0
  ) {
    try {
      await db.applyStyleNodeOps({
        userId: m.userId,
        sessionId,
        consent: !!m.consent,
        ops: f.learner_style_ops,
      });
      result.styleOps = 'written';
    } catch (err) {
      result.styleOps = 'failed';
      console.error(`[${label}] learner-style ops write failed session=${sessionId}:`, err.message);
    }
  }

  // ---- (1c) Route term/polish gaps to the Fluency queue (#195 item 7) ----
  // PROJECT sessions only: a project's fluency scope_id IS the projectId
  // (migration 036); a standalone session has no series worth queueing into.
  if (
    m.projectId
    && Array.isArray(f.fluency_gaps)
    && f.fluency_gaps.length > 0
  ) {
    try {
      await db.markFluencyNodesSharpenDue({
        scopeId: m.projectId,
        items: f.fluency_gaps,
      });
      result.fluencyGaps = 'written';
    } catch (err) {
      result.fluencyGaps = 'failed';
      console.error(`[${label}] fluency-gap routing failed session=${sessionId}:`, err.message);
    }
  }

  return result;
}

module.exports = { applyOutboundWrites };
