// ==== Jev de-identify — strip what names a learner before text leaves for Jev ====
// PUBLIC API
//   deidentify(text, { knownNames? }) → string
//     knownNames: the learner's own names (profile name, display name). Each full name
//     and each part of it is replaced with [NAME].
// USED BY: lib/jev.js stateFor() — every field the Jev door sends goes through here,
//   so no caller can forget it (#392 item 3).
// HIDES: the patterns, the common-word rule for names.
// =====================================================================
//
// IN ONE LINE: emails → [EMAIL], account ids (UUIDs) and 9-digit student ids → [ID],
// the learner's names and any "my name is X" → [NAME]. Everything else is left exactly
// as written, because Jev is judging the learner's ANSWERS.
//
// WHAT IT DOES NOT CATCH (honest floor): a classmate's or professor's name the learner
// types, a name with no "my name is"/"I'm" in front that is not in knownNames, a phone
// number, a street address. The scorer's own state carries only learner turns and the
// seed problem, and no session id is sent at all (lib/jev.js sends stage, history,
// problem, code — nothing else), which is stronger than a random one.
//
// AUDIT: names that are also everyday words ("Will", "Mark", "Grace") are only replaced
// when written capitalised, so "it will mark the node" survives. A learner who types
// their own name in lower case and whose name is on that list keeps it.
'use strict';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
// BYU-style student ids: exactly 9 digits, optionally 12-345-6789. Not 8, not 10.
const STUDENT_ID = /(?<![\d-])(?:\d{9}|\d{2}-\d{3}-\d{4})(?![\d-])/g;
// No "this is X": "this is Python" is an answer, not a name.
const SELF_INTRO = /\b([Mm]y name is|[Mm]y name's|[Ii]'m|[Ii] am)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/g;
// Words after "I'm" that are not names ("I'm Not sure" is rare, but "I'm Avery" is the target).
const NOT_A_NAME = new Set(['Not', 'Sure', 'Done', 'Stuck', 'Confused', 'Lost', 'Ready', 'Good', 'Fine', 'Okay', 'The', 'A', 'An', 'It', 'That', 'This', 'Going', 'Thinking', 'Pretty', 'So', 'Still', 'Just', 'Really']);
const COMMON_WORD_NAMES = new Set(['will', 'mark', 'may', 'june', 'april', 'grace', 'hope', 'faith', 'joy', 'rose', 'bill', 'pat', 'art', 'sky', 'summer', 'hunter', 'chase', 'dawn', 'max', 'ray', 'sue', 'rich', 'frank', 'guy', 'gene', 'ivy', 'jack', 'ben', 'don', 'dean', 'bob', 'nick', 'sam', 'rob', 'lee', 'case', 'page', 'cole', 'king', 'young', 'brown', 'white', 'black', 'green', 'long', 'short', 'little', 'love', 'node', 'tree', 'stack', 'hash', 'key', 'loop', 'list', 'set', 'map']);

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function _nameParts(knownNames) {
  const parts = new Set();
  for (const n of knownNames || []) {
    if (typeof n !== 'string') continue;
    const full = n.trim();
    if (full.length >= 2) parts.add(full);
    for (const p of full.split(/[\s,]+/)) if (p.length >= 2) parts.add(p);
  }
  // longest first, so "Jordan Pike" is replaced before "Jordan"
  return [...parts].sort((a, b) => b.length - a.length);
}

function deidentify(text, { knownNames = [] } = {}) {
  if (typeof text !== 'string' || !text) return text;
  let out = text.replace(EMAIL, '[EMAIL]').replace(UUID, '[ID]').replace(STUDENT_ID, '[ID]');
  for (const part of _nameParts(knownNames)) {
    // a full name made only of everyday words ("Will Mark") is common too
    const common = part.toLowerCase().split(/\s+/).every((w) => COMMON_WORD_NAMES.has(w));
    const cap = part.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    const re = common
      ? new RegExp(`(?<![\\w])${esc(cap)}(?![\\w])`, 'g')
      : new RegExp(`(?<![\\w])${esc(part)}(?![\\w])`, 'gi');
    out = out.replace(re, '[NAME]');
  }
  out = out.replace(SELF_INTRO, (m, lead, name) => (NOT_A_NAME.has(name.split(/\s+/)[0]) ? m : `${lead} [NAME]`));
  return out;
}

module.exports = { deidentify };
