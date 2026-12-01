// ==== answer-terms — a design-talk question may not state an answer the student has not given ====
// PUBLIC API
//   protectedTerms(carve, spec) -> string[]   words that appear ONLY in the answer side of the
//                                             carve (labels, step prompts and elements, model
//                                             answers, rubrics, canonicals) and nowhere the
//                                             student can see (the spec, the questions)
//   detect(reply, { protectedTerms, studentText }) -> string|null
//                                             the first protected word the reply uses that the
//                                             student never wrote, else null
// HIDES: tokenising, the common-word list, and plural folding.
// USED BY: lib/probe-legacy-view.js (computes the terms), lib/probe/modes/codereview/index.js
//   (builds the gate that lib/probe-chat.js runs before anything reaches the student).
// WHY CODE, NOT PROMPT: "never introduce a fact they did not say" is already in the prompt and
//   the model broke it (staging walk 2026-12-01); earlier prompt fixes failed the same way
//   (agent_fix_attempts feedback 46, 60), and removing the text is what held.
// HONEST LIMIT: catches a leaked WORD, not a leaked idea in other words. The Scorer still
//   discounts credit for anything the interviewer supplied. Risk register L52.
// ====
'use strict';

const COMMON = new Set(('the and for are but not you your with that this from have has had was were what which when where why how who ' +
  'does did can could would should will shall may might must into onto over under than then them they their there these those ' +
  'about after before between each every some any all one two three four five its it is be been being as at by in of on or to ' +
  'a an if so no yes up out off only also just more most less very like make makes made use used using get gets give gives ' +
  'say says said want need needs way ways thing things part parts step steps first second next last same other another ' +
  'code write written function functions program app does done doing say tell show shows name names number numbers ' +
  'input inputs value values case cases plan ' +
  // Ordinary interview words that happen to sit in the answer text; an interviewer must be free to say them.
  'appear ask because both call calling cannot change check choice direct directly find found hole keeping leaving ' +
  'mastery missing named never once output per problem produce read result return right simple space take test ' +
  'twice versu visible whose working identifie sets').split(/\s+/));

const tokens = (text) => String(text == null ? '' : text).toLowerCase().match(/[a-z0-9][a-z0-9_]*/g) || [];
const fold = (w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

function answerSide(carve) {
  const out = [];
  for (const u of Array.isArray(carve && carve.decomposition) ? carve.decomposition : []) {
    if (!u || typeof u !== 'object') continue;
    out.push(u.label);
    for (const s of Array.isArray(u.scoring_path) ? u.scoring_path : []) out.push(s.element, s.canonical);
    const seed = u.seed || {};
    out.push(seed.answer, seed.rubric);
    const cb = u.canonical_branch || {};
    out.push(cb.label, cb.reasoning, cb.canonical_text);
    for (const l of Array.isArray(u.leaves) ? u.leaves : []) out.push(l.label, l.canonical_text);
  }
  return out;
}
function questionSide(carve, spec) {
  const out = [spec, carve && carve.depth_target];
  for (const u of Array.isArray(carve && carve.decomposition) ? carve.decomposition : []) {
    if (!u || typeof u !== 'object') continue;
    out.push(u.open_question, u.seed && u.seed.problem);
    // A step's prompt is a question the interviewer may ask; it is the label, element and
    // model answer that state answers.
    for (const s of Array.isArray(u.scoring_path) ? u.scoring_path : []) out.push(s.prompt);
  }
  return out;
}

function protectedTerms(carve, spec) {
  const visible = new Set(questionSide(carve, spec).flatMap(tokens).map(fold));
  const found = new Set();
  for (const t of answerSide(carve).flatMap(tokens)) {
    const w = fold(t);
    if (w.length < 3 || COMMON.has(w) || COMMON.has(t) || visible.has(w)) continue;
    found.add(w);
  }
  return [...found].sort();
}

function detect(reply, { protectedTerms: terms, studentText } = {}) {
  if (!Array.isArray(terms) || !terms.length) return null;
  const said = new Set(tokens(studentText).map(fold));
  const blocked = new Set(terms);
  for (const t of tokens(reply)) {
    const w = fold(t);
    if (blocked.has(w) && !said.has(w)) return t;
  }
  return null;
}

module.exports = { protectedTerms, detect };
