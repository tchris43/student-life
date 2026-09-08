const { isFlagOn } = require('./feature-flags.js');  // one flag reader: 1/true/yes/on all mean on
// =============================================================================
// lib/fluency-upload.js — FLASHCARDS uploaded STRAIGHT INTO Fluency Mode.
//
// Taylor ruled 2026-08-10: an upload becomes its OWN fluency scope. It is never
// mixed into an existing project or standalone-session queue, so the drill's
// built-gate (fluency-drill.js:323-339, the #124 generation->exposure fix) stays
// exactly as-is for every scope that exists today.
//
// Taylor narrowed the feature 2026-08-19: the upload is a DECK OF FLASHCARDS the
// learner already wrote, not prose for the Decomposer to carve. That collapses
// the hard half of the problem — the cards ARE the nodes. There is no carve, no
// Master Decomposer call, no project. One line of the file becomes one leaf.
//
//   front :: back
//
// SCOPE OF THIS MODULE:
//   in  : a file buffer + filename
//   out : { scopeId, title, parsedText, charCount, truncated, cards[], skipped[] }
//         ready to persist to fluency_uploads (migration 071) and to mint as
//         fluency_nodes via db.writeFlashcardFluencyNodes.
//
// It does NOT import db.js or server.js — extractText is injected, so this stays
// importable and testable on its own.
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

// THE DELIMITER. '::' rather than a comma, a tab or an em-dash, all of which
// appear inside real card text: a comma is ordinary prose, a tab is invisible
// (and mangled by every copy-paste through a browser), and an em-dash is common
// in definitions. '::' is effectively never written by accident.
//
// WARNING: changing this silently re-reads every future upload. Decks already
// minted are unaffected (they are nodes now, not text), but Scott's written
// instructions name this exact delimiter — change both or neither.
const CARD_DELIMITER = '::';

// A line starting with this is a comment — lets Scott head a deck with a title
// or leave himself notes without them becoming cards.
const COMMENT_PREFIX = '#';

// Plain text only. The feature reads a LINE-STRUCTURED file; a PDF or a .docx
// round-trips through a text extractor that does not preserve line breaks
// reliably, so accepting them would promise a parse that silently produces one
// giant malformed card. Refusing at the extension is the honest failure.
// AUDIT: must stay a SUBSET of server.js READABLE_TEXT_EXTENSIONS (server.js:748).
// Those are the extensions extractText reads as raw utf-8; anything outside that
// list falls through to a binary extractor (or throws), so adding one here without
// adding it there turns a valid deck into "couldn't read that file".
// (Pointer updated 2026-08-31: the superset used to be TEXT_EXTENSIONS, but
// PILOT blocker #1 widened the raw-utf-8 set to include source-code files. This
// list stayed at three ON PURPOSE — a deck is LINE-STRUCTURED, and a .py file is
// not a flashcard deck. The subset invariant is pinned by
// tests/unit/extract-text-code.test.js.)
const ACCEPTED_EXTENSIONS = ['.txt', '.md', '.csv'];

// AUDIT: mirrors server.js MAX_TEXT_LENGTH (200000). If that constant moves this
// one must move with it; the endpoint passes the server's value as opts.maxChars
// and this stands only as the default.
const DEFAULT_MAX_CHARS = 200000;

// Hard cap on cards per deck. A deck past this is a copy-paste accident, not a
// study deck, and every card is a row + a drill-queue entry.
// AUDIT: cards beyond the cap are DROPPED and reported in `skipped`, never
// silently truncated — the endpoint surfaces the count to the learner.
const MAX_CARDS = 500;

// -----------------------------------------------------------------------------
// Entitlement — refuse at the handler head, before any side effect, exactly like
// isFluencyEntitled (fluency-drill.js:645).
//
// TWO flags, both required. FLUENCY_ENCODING_ENABLED is the existing Fluency
// entitlement; FLUENCY_UPLOAD_ENABLED is this feature's own kill switch. Uploaded
// nodes are the one place the built-gate gets relaxed, so it ships dark and gets
// its own switch rather than riding the mode-wide flag.
// -----------------------------------------------------------------------------
function isFluencyUploadEnabled() {
  return isFlagOn('FLUENCY_ENCODING_ENABLED')
    && isFlagOn('FLUENCY_UPLOAD_ENABLED');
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
// node_key for a card.
//
// WHY A SLUG OF THE FRONT AND NOT A SEQUENCE NUMBER. renderNodeItem
// (fluency-drill.js:271) renders `key`, kind, flags, retention and traces — it does
// NOT render the node's label. For a carved project that is fine: node_key IS the
// Decomposer's meaningful unit_id. A deck keyed `card_0001` would hand the drill
// agent a queue of opaque ids with no idea what any card asks. Slugging the front
// makes the key carry the question, so the shared render needs no change and every
// other scope's context stays byte-identical.
//
// The 6-hex suffix is what makes it unique: two different fronts can slug to the
// same string (punctuation-only differences, or both truncated at 60 chars), and
// node_key is UNIQUE per scope — a collision would silently drop a card on upsert.
// -----------------------------------------------------------------------------
function nodeKeyForCard(front) {
  const slug = String(front)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
    .replace(/_+$/g, '');
  const hash = crypto.createHash('sha256').update(String(front)).digest('hex').slice(0, 6);
  return `${slug || 'card'}_${hash}`;
}

// The single trunk every deck hangs from. The built-gate's trunk/leaf logic wants
// a parent, and a flat list of parentless nodes would all read as trunks.
// AUDIT: deliberately carries NO canonical_text, so the #267 canonical-gate
// excludes it from the drill queue on its own — the deck header is a container,
// never a thing to be drilled.
const DECK_TRUNK_KEY = 'deck';

// -----------------------------------------------------------------------------
// parseFlashcards — the whole format, in one function.
//
// Returns { cards, skipped } and NEVER throws: a malformed line is data about the
// learner's file, not an exception. The endpoint decides whether the result is
// good enough to keep (zero cards = refusal) and reports `skipped` back verbatim
// so Scott can fix the line instead of guessing why a card vanished.
// -----------------------------------------------------------------------------
function parseFlashcards(text) {
  const cards = [];
  const skipped = [];
  const seen = new Map();               // dedupe key -> the line that claimed it
  const lines = String(text || '').split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const line = lines[i].trim();
    if (!line) continue;                                   // blank lines separate freely
    if (line.startsWith(COMMENT_PREFIX)) continue;         // '# my deck title'

    const at = line.indexOf(CARD_DELIMITER);
    if (at === -1) {
      skipped.push({ line: lineNo, text: line, reason: 'no_delimiter' });
      continue;
    }
    // Split on the FIRST delimiter only: a '::' inside the answer is answer text,
    // not a second field. The front cannot contain one; that is the tradeoff.
    const front = line.slice(0, at).trim();
    const back = line.slice(at + CARD_DELIMITER.length).trim();
    if (!front || !back) {
      skipped.push({ line: lineNo, text: line, reason: 'empty_side' });
      continue;
    }

    // Dedupe on the front. node_key is UNIQUE per scope, so two cards asking the
    // same question would upsert over each other and the second answer would win
    // silently — the learner would see one card and never know the other existed.
    // First occurrence wins; the later one is reported.
    const dedupeKey = front.toLowerCase();
    if (seen.has(dedupeKey)) {
      skipped.push({
        line: lineNo, text: line, reason: 'duplicate_front', firstSeenLine: seen.get(dedupeKey),
      });
      continue;
    }
    if (cards.length >= MAX_CARDS) {
      skipped.push({ line: lineNo, text: line, reason: 'over_card_cap' });
      continue;
    }
    seen.set(dedupeKey, lineNo);
    cards.push({ front, back, line: lineNo, nodeKey: nodeKeyForCard(front) });
  }

  return { cards, skipped };
}

// -----------------------------------------------------------------------------
// cardsToNodes — deck -> the fluency_nodes rows, shaped for
// db.writeFlashcardFluencyNodes.
//
// kind: 'recall' on every card, and that is the point of the feature. A flashcard
// IS a recall item by construction — the learner wrote a question with one right
// answer, not a principle to be reasoned to. Marking them 'conceptual' (the default
// for an unmarked leaf) would make the drill ask them to DERIVE the back of a card,
// which is the wrong pose for a deck. Scott's #261 ruling names carrying the kind as
// half of the code contract.
// -----------------------------------------------------------------------------
function cardsToNodes({ deckTitle, cards }) {
  const nodes = [{
    nodeKey: DECK_TRUNK_KEY,
    parentNodeKey: null,
    type: 'trunk',
    label: deckTitle || 'Uploaded deck',
    canonicalText: null,      // see DECK_TRUNK_KEY — keeps the trunk out of the queue
    kind: null,               // branch-level: a trunk carries no kind (#249)
  }];
  for (const card of cards) {
    nodes.push({
      nodeKey: card.nodeKey,
      parentNodeKey: DECK_TRUNK_KEY,
      type: 'leaf',
      label: card.front,
      canonicalText: card.back,
      kind: 'recall',
    });
  }
  return nodes;
}

// -----------------------------------------------------------------------------
// prepareUpload — buffer + filename -> the deck to persist, or a thrown refusal.
//
// deps: { extractText } — lives in server.js today, injected so this module stays
// importable (and testable) on its own.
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
      `Flashcard decks have to be a plain-text file (${ACCEPTED_EXTENSIONS.join(', ')}), `
      + `one card per line. ${filename || 'That file'} isn't one of them.`,
    );
  }

  let text;
  try {
    text = await deps.extractText(buffer, filename);
  } catch (e) {
    // AUDIT: extractText throws on a corrupt/mislabeled file (a .exe renamed .txt
    // is the pre-demo dry-run case). That is the LEARNER's problem to fix, not a
    // server fault, so it becomes a refusal rather than a 500.
    throw refusal(`Summit couldn't read ${filename || 'that file'} — it may be corrupted or not really a text file.`);
  }

  // Boundary-aware truncation BEFORE parsing, so the stored text and the cards
  // minted from it can never disagree about where the deck ended.
  // Returns { text, truncated, ... } — always an object, never a bare string.
  const cut = truncateSourceAtBoundary(text, maxChars);
  const { cards, skipped } = parseFlashcards(cut.text);

  if (!cards.length) {
    // The single most likely failure: the right file, the wrong separator. Say the
    // separator rather than "no cards found" — the latter sends people in circles.
    throw refusal(
      `No flashcards found in ${filename || 'that file'}. Each line needs to look like `
      + `"question ${CARD_DELIMITER} answer" — one card per line.`,
    );
  }

  return {
    scopeId: newUploadScopeId(),
    title: titleFromFilename(filename),
    filename: String(filename),
    parsedText: cut.text,
    charCount: cut.text.length,
    truncated: Boolean(cut.truncated),
    cards,
    skipped,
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
  nodeKeyForCard,
  parseFlashcards,
  cardsToNodes,
  prepareUpload,
  UPLOAD_SCOPE_PREFIX,
  CARD_DELIMITER,
  COMMENT_PREFIX,
  ACCEPTED_EXTENSIONS,
  DEFAULT_MAX_CHARS,
  MAX_CARDS,
  DECK_TRUNK_KEY,
};
