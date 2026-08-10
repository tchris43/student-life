// =============================================================================
// lib/fluency-upload.js — material uploaded STRAIGHT INTO Fluency Mode.
//
// Taylor ruled 2026-08-10: an upload becomes its OWN fluency scope. It is never
// mixed into an existing project or standalone-session queue, so the drill's
// built-gate (fluency-drill.js:323-339, the #124 generation->exposure fix) stays
// exactly as-is for every scope that exists today.
//
// SCOPE OF THIS MODULE — deliberately the upload half only:
//   in  : a file buffer + filename
//   out : a validated { scopeId, title, parsedText, charCount, truncated } row
//         ready to persist to fluency_uploads (migration 071)
//
// It does NOT create fluency nodes. What the drill should DO on a node the
// learner has never built is Scott's pedagogy call — shared-todo #261 — and the
// node-minting half waits on his answer plus Taylor's spec.
//
// It also does NOT import db.js or server.js. Both are claimed by the concurrent
// #258 pre-course cutover (see the gameplan collision flags), so every collaborator
// is injected and the wiring pass is a thin app.post + one db method.
// =============================================================================

const crypto = require('crypto');
const path = require('path');
const { truncateSourceAtBoundary } = require('./source-truncate');

// Namespace prefix for an upload's fluency scope id.
//
// AUDIT: fluency_nodes.scope_id is polymorphic free text — a project uuid for a
// project scope, a session_id for a standalone one (migration 036:74). This
// prefix is what makes a THIRD kind safe to add: 'fu_' cannot be produced by
// either existing minter, so no existing scope lookup can ever resolve to an
// upload scope, and no upload lookup can swallow a project. Changing this prefix
// after any upload exists orphans every node already minted under the old one.
const UPLOAD_SCOPE_PREFIX = 'fu_';

// Same extensions the chat/project upload paths accept, minus images: there is
// nothing to drill in a picture, and the vision path (server.js:2975) is a chat
// affordance with no fluency equivalent.
const ACCEPTED_EXTENSIONS = ['.txt', '.md', '.csv', '.pdf', '.docx', '.pptx'];

// AUDIT: mirrors server.js MAX_TEXT_LENGTH (200000) rather than importing it —
// server.js is claimed by a concurrent build. If that constant moves, this one
// must move with it; the wiring pass should pass the server's value in as
// opts.maxChars and let this stand only as the default.
const DEFAULT_MAX_CHARS = 200000;

// -----------------------------------------------------------------------------
// Entitlement — refuse at the handler head, before any side effect, exactly like
// isFluencyEntitled (fluency-drill.js:582).
//
// TWO flags, both required. FLUENCY_ENCODING_ENABLED is the existing Fluency
// entitlement; FLUENCY_UPLOAD_ENABLED is this feature's own kill switch. Uploaded
// nodes are the one place the built-gate gets relaxed, so it ships dark and gets
// its own switch rather than riding the mode-wide flag.
// -----------------------------------------------------------------------------
function isFluencyUploadEnabled() {
  return process.env.FLUENCY_ENCODING_ENABLED === '1'
    && process.env.FLUENCY_UPLOAD_ENABLED === '1';
}

// A scope id that is stable, readable in isolation, and un-collidable.
function newUploadScopeId() {
  return UPLOAD_SCOPE_PREFIX + crypto.randomUUID();
}

// True for a scope id this module minted. The drill's scope resolver needs this
// to route an 'fu_' scope to fluency_uploads instead of projects/sessions.
function isUploadScopeId(scopeId) {
  return typeof scopeId === 'string' && scopeId.startsWith(UPLOAD_SCOPE_PREFIX);
}

// Display label for the picker: the filename without its extension, trimmed.
// Falls back to the raw filename so a card is never blank.
function titleFromFilename(filename) {
  const base = path.basename(String(filename || ''), path.extname(String(filename || '')));
  const cleaned = base.replace(/[_-]+/g, ' ').trim();
  return cleaned || String(filename || 'Uploaded material');
}

// -----------------------------------------------------------------------------
// prepareUpload — buffer + filename -> the row to persist, or a thrown refusal.
//
// deps: { extractText, unusableSourceReason } — both live in server.js today and
// are injected so this module stays importable (and testable) on its own.
//
// Throws an Error carrying `.userMessage` for every case a learner can cause, so
// the endpoint can surface the reason verbatim instead of a bare 400. An error
// with no .userMessage is a genuine server fault and should 500.
// -----------------------------------------------------------------------------
async function prepareUpload({ buffer, filename }, deps, opts = {}) {
  const maxChars = opts.maxChars || DEFAULT_MAX_CHARS;

  if (!buffer || !buffer.length) {
    throw refusal('That file came through empty — try uploading it again.');
  }
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (!ACCEPTED_EXTENSIONS.includes(ext)) {
    throw refusal(
      `Fluency can read ${ACCEPTED_EXTENSIONS.join(', ')} files. `
      + `${filename || 'That file'} isn't one of them.`,
    );
  }

  let text;
  try {
    text = await deps.extractText(buffer, filename);
  } catch (e) {
    // AUDIT: extractText throws on a corrupt/mislabeled file (a .exe renamed
    // .pdf is the pre-demo dry-run case). That is the LEARNER's problem to fix,
    // not a server fault, so it becomes a refusal rather than a 500.
    throw refusal(`Summit couldn't read ${filename || 'that file'} — it may be corrupted or not really a ${ext.replace('.', '')} file.`);
  }

  // The scanned-PDF / no-text-layer guard. Routing through the SAME function as
  // the other two upload paths is deliberate (see its AUDIT at server.js:696):
  // before it existed, an image-only PDF produced a silently empty source.
  const unusable = deps.unusableSourceReason(text, filename);
  if (unusable) throw refusal(unusable);

  // Boundary-aware truncation, same helper the source pipeline uses, so a cut
  // lands on a heading/paragraph edge instead of mid-sentence.
  // Returns { text, truncated, ... } — always an object, never a bare string.
  const cut = truncateSourceAtBoundary(text, maxChars);

  return {
    scopeId: newUploadScopeId(),
    title: titleFromFilename(filename),
    filename: String(filename),
    parsedText: cut.text,
    charCount: cut.text.length,
    truncated: Boolean(cut.truncated),
  };
}

function refusal(userMessage) {
  const e = new Error(userMessage);
  e.userMessage = userMessage;
  return e;
}

module.exports = {
  isFluencyUploadEnabled,
  newUploadScopeId,
  isUploadScopeId,
  titleFromFilename,
  prepareUpload,
  UPLOAD_SCOPE_PREFIX,
  ACCEPTED_EXTENSIONS,
  DEFAULT_MAX_CHARS,
};
