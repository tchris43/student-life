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
  // UPLOADED FLASHCARD DECK (2026-08-19). A third scope kind, namespaced 'fu_'
  // by lib/fluency-upload.js so it can never collide with a project uuid or a
  // session id. Same boundary as the other two: the row's user_id must be the
  // caller's.
  // AUDIT: getFluencyUpload returns null on a DB error as well as on not-found,
  // so a read blip DENIES rather than grants — the safe direction, and the same
  // posture getSessionMeta already has above.
  if (scope.uploadId) {
    const upload = await deps.db.getFluencyUpload(scope.uploadId);
    return !!(upload && upload.userId === userId);
  }
  return false;
}

// =====================================================================
// The scope VOCABULARY — one definition, three kinds.
// =====================================================================
// Every scoped Fluency handler (drill, card mode, speed round) used to re-derive
// "exactly one of projectId / sessionId" with its own local two-way XOR, and each
// one resolved the scope id with its own `scope.projectId || scope.sessionId`.
// Adding a THIRD kind (uploaded flashcard decks, 2026-08-19) turned those copies
// into a hazard: a two-way XOR waves through {projectId, uploadId} because both
// are set and therefore "not equal", so a caller could name two scopes and let
// the first one silently win. Counting refuses that. It lives here, once, so a
// fourth kind is one edit rather than six.
const SCOPE_KEYS = ['projectId', 'sessionId', 'uploadId'];

function validScope(scope) {
  return SCOPE_KEYS.filter((k) => !!(scope && scope[k])).length === 1;
}

// The scope_id to read fluency_nodes by. Assumes validScope already passed —
// callers gate on it first, and an invalid scope returns null rather than
// guessing, so a missed gate surfaces as an empty read instead of the wrong deck.
function scopeIdOf(scope) {
  if (!validScope(scope)) return null;
  return scope[SCOPE_KEYS.find((k) => !!scope[k])];
}

module.exports = {
  ownsScope, validScope, scopeIdOf, SCOPE_KEYS,
};
