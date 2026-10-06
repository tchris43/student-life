// session-id.js — is this string a safe Summit session id?
//
// Moved VERBATIM out of server.js on 2026-10-05 (refactor step 1) because the AI
// gateway needs it too (a token_usage row only carries a session id that passes
// this check). server.js and lib/ai-gateway.js both import it from here.
'use strict';

// AUDIT: sessionId comes from the client and is a UUID generated browser-side.
// We sanitize aggressively because it becomes a filename — anything outside
// [a-zA-Z0-9_-] is rejected to prevent path traversal.
function isValidSessionId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(id);
}

module.exports = { isValidSessionId };
