// =====================================================================
// Fluency Mode — scope ownership gate (the IDOR fix). PURE-ish (deps.db only).
// =====================================================================
// The fluency handlers (drill + speed round) read/write by scope_id — a project
// OR a session — and listFluencyNodes filters by scope_id ONLY. Without an
// ownership check, any signed-in + entitled user could pass another user's
// projectId/sessionId and act on their data. This gate closes that: it must run
// at the head of every scoped handler, after the entitlement gate, before any
// scoped read/write.
//
//   - project scope → getProject(userId, projectId) filters by user_id, so a
//     null result means "not owned".
//   - session scope → the session row's user_id must equal the caller's.
// =====================================================================
'use strict';

async function ownsScope(deps, userId, scope) {
  if (!userId || !scope) return false;
  if (scope.projectId) {
    const project = await deps.db.getProject(userId, scope.projectId);
    return !!project; // getProject's .eq('user_id', userId) is the boundary
  }
  if (scope.sessionId) {
    const meta = await deps.db.getSessionMeta(scope.sessionId);
    return !!(meta && meta.userId === userId);
  }
  return false;
}

module.exports = { ownsScope };
