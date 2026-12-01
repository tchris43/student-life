// ==== Coding review — write the move-by-move review (batch 2026-11-27 items 4 + 4b) ====
// PUBLIC API
//   writeReview({ problem, recording, fileName, moves, sessionId }, deps?) -> review
//     problem:   the assignment text (the material's), shown to the model as data
//     recording: readRecording's result (for [moment m:ss] snapshots)
//     moves:     candidateCodeMoves(recording, fileName) — the stored moves
//     deps:      { callModelWithTool } — tests pass a fake; default is lib/ai-gateway
//     -> { moves: [{ ...stored move, kind, label, what, why, whyParts, matters, key }],
//          keyMoments: [id ≤3], went_well: [{ text, moves:[id] }], do_better: [...],
//          not_handled: [string ≤3], kinds: CODE_KINDS, model, writtenAt }
//   CODE_KINDS, EMIT_CODE_REVIEW_TOOL
// THROWS when the model gives no review, or twice cites a made-up moment, or twice says
//   whether the code works. The caller (reviewUpload in index.js) catches and stores a
//   failed marker; it never shows a half-checked review.
// HIDES: the prompt (prompts/agent_code_review.md), the tool schema, the model call, retries.
// USED BY: lib/coding-review/index.js reviewUpload.
// =====================================================================
//
// WHY IT IS SHAPED THIS WAY (docs/handoff/coding-review-prompt-draft.md, Taylor approved
// the prompt wording 2026-11-27 18:26 / 18:30): code cuts the moves and owns every fact —
// the code before/after, the moment, the pause. The model only labels each move by id and
// writes the "why" and the "do better". So the model cannot invent code or a moment:
// moves are mapped over the STORED list, invented ids are dropped.
//
// Reuses Scott's Session Review shape (move by move, key moments ≤3) with Taylor's three
// changes: code move kinds, NO numbers (every kind has weight null → no standing), NO Jev.
//
// PROMPT CONTENT: prompts/agent_code_review.md is Taylor's approved text, word for word.
//   Any wording change goes back to Taylor (prompt-edit rule). CODE_KINDS are the draft's
//   eight [ASSUMED — Scott's call, shared to-do #395].
// AUDIT: [ASSUMED] an unlabeled or unknown-kind move defaults to 'built_up' (the draft says
//   "a neutral default kind, as shapeMoves does"; built_up is the plainest of the eight).
// AUDIT: the "no guesses about the student" check (STATE_WORDS / ACTIVITY_GUESS) is Taylor's
//   2026-12-01 ruling, code-only; it is narrow and will miss paraphrases.
// AUDIT: [ASSUMED] the "never says whether it works" check is a word list (draft item 3).
//   A word like "error" in "error message" will also trigger one retry. Cheap, and loud.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { resolveMoments } = require('./moments.js');

const CODE_KINDS = {
  outlined: { label: 'Laid out the shape', desc: 'Wrote the skeleton first — function names, signatures, comments or `pass` — before the details.' },
  built_up: { label: 'Built on it', desc: 'Extended code that was already there, in small additions.' },
  chose_structure: { label: 'Chose a structure', desc: 'Picked how the data is held (a dict, a list, a counter, a class).' },
  rewrote: { label: 'Rewrote', desc: 'Replaced a block wholesale instead of editing it.' },
  revised: { label: 'Revised own code', desc: 'Changed something written moments earlier (a rename, a fixed condition, a moved line).' },
  edge_case: { label: 'Handled an edge', desc: 'Added code for an empty, boundary or unusual input.' },
  checked: { label: 'Checked it', desc: 'Added or changed prints, asserts or test calls to see what the code does.' },
  tidied: { label: 'Tidied', desc: 'Renamed, reformatted, comments only — no change in what the code does.' },
};
const KIND_NAMES = Object.keys(CODE_KINDS);
const DEFAULT_KIND = 'built_up';

const str = { type: 'string' };
const point = { type: 'object', required: ['text', 'moves'], properties: { text: str, moves: { type: 'array', items: str } } };
const EMIT_CODE_REVIEW_TOOL = {
  name: 'emit_code_review',
  description: 'Return the move-by-move review of how the program was written.',
  input_schema: {
    type: 'object',
    required: ['moves', 'went_well', 'do_better', 'not_handled'],
    properties: {
      moves: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'kind', 'what', 'why', 'matters'],
          properties: { id: str, kind: { type: 'string', enum: KIND_NAMES }, what: str, why: str, matters: { type: 'boolean' } },
        },
      },
      went_well: { type: 'array', items: point },
      do_better: { type: 'array', items: point },
      not_handled: { type: 'array', items: str },
    },
  },
};

const PROMPT_PATH = path.join(__dirname, '..', '..', 'prompts', 'agent_code_review.md');
let _prompt = null;
const reviewPrompt = () => (_prompt ??= fs.readFileSync(PROMPT_PATH, 'utf8'));

// Draft item 3: the review never says whether the code works.
const WORKS_WORDS = /\b(correct(ly)?|incorrect|pass(es|ed|ing)|bugs?|buggy|broken|wrong|errors?)\b/i;

// Taylor 2026-12-01: pauses and leaving the editor are facts with times, nothing more — never a
// guess at what the student was doing or feeling. Narrow on purpose: it must NOT refuse the
// approved suggestions about the CODE ("maybe the first version was hard to extend").
//   (1) a state word about the student; (2) a hedge followed within a few words by an activity
//   ("probably reading the test output", "perhaps away from the keyboard").
const STATE_WORDS = /\b(stuck|distracted|rushed|confused|frustrated|struggl(?:ed|ing)|gave up|lost interest|bored|tired)\b/i;
const ACTIVITY_GUESS = /\b(probably|likely|perhaps|presumably|seems? to have been|might have been|may have been)\W+(?:\w+\W+){0,3}(reading|thinking|checking|testing|running|debugging|looking|waiting|away|resting|planning|searching|googling|copying)\b/i;
const guessesAboutStudent = (t) => STATE_WORDS.test(t) || ACTIVITY_GUESS.test(t);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function modelInput(problem, moves) {
  const kinds = KIND_NAMES.map((k) => `- ${k}: ${CODE_KINDS[k].label} — ${CODE_KINDS[k].desc}`).join('\n');
  const mv = moves.map((m) => [
    `<move id="${m.id}" moment="${m.at}" pause_before_s="${m.pause_before_s}"${m.unrecorded_edits ? ' unrecorded_edits="true"' : ''}>`,
    '<before>', esc(m.before), '</before>',
    '<after>', esc(m.after), '</after>',
    '</move>',
  ].join('\n')).join('\n');
  return [
    `Kinds (use these exact names for \`kind\`):\n${kinds}`,
    `<problem>\n${esc(problem || '')}\n</problem>`,
    `<moves>\n${mv}\n</moves>`,
  ].join('\n\n');
}

// Shape the model's answer onto the STORED moves. Returns { review, problems: [why it can't ship] }.
function shape(input, { moves, recording, fileName }) {
  const by = new Map((input.moves || []).filter((m) => m && typeof m.id === 'string').map((m) => [m.id, m]));
  const ids = new Set(moves.map((m) => m.id));
  const problems = [];
  const texts = [];
  const resolve = (text) => {
    const r = resolveMoments(String(text || ''), recording, fileName);
    if (!r.ok) problems.push(`made-up moment ${r.rejected.join(', ')}`);
    return r.parts;
  };
  const out = moves.map((b) => {
    const m = by.get(b.id) || {};
    const kind = CODE_KINDS[m.kind] ? m.kind : DEFAULT_KIND;
    const what = typeof m.what === 'string' ? m.what : '';
    const why = typeof m.why === 'string' ? m.why : '';
    texts.push(what, why);
    return { ...b, kind, label: CODE_KINDS[kind].label, what, why, whyParts: resolve(why), matters: !!m.matters };
  });
  const keyMoments = out.filter((m) => m.matters).slice(0, 3).map((m) => m.id);
  out.forEach((m) => { m.key = keyMoments.includes(m.id); });
  const points = (list) => (Array.isArray(list) ? list : []).filter((p) => p && typeof p.text === 'string' && p.text.trim()).slice(0, 3)
    .map((p) => { texts.push(p.text); return { text: p.text, parts: resolve(p.text), moves: (p.moves || []).filter((id) => ids.has(id)) }; });
  const went_well = points(input.went_well);
  const do_better = points(input.do_better);
  const not_handled = (Array.isArray(input.not_handled) ? input.not_handled : []).filter((s) => typeof s === 'string' && s.trim()).slice(0, 3);
  texts.push(...not_handled);
  const said = texts.find((t) => WORKS_WORDS.test(t));
  // Name the sentence, not just the word: staging 2026-12-01 failed on "correct" with no way to
  // tell a verdict from a harmless use ("the correct order").
  const guess = texts.find(guessesAboutStudent);
  if (guess) problems.push(`guesses what the student was doing or feeling (in: ${guess.slice(0, 160)})`);
  if (said) problems.push(`says whether the code works ("${said.match(WORKS_WORDS)[0]}" in: ${said.slice(0, 160)})`);
  return { review: { moves: out, keyMoments, went_well, do_better, not_handled }, problems };
}

async function writeReview({ problem, recording, fileName, moves, sessionId }, deps = {}) {
  const callModelWithTool = deps.callModelWithTool || require('../ai-gateway.js').callModelWithTool;
  const model = process.env.CODE_REVIEW_MODEL || process.env.SCORER_MODEL || 'claude-sonnet-4-6';
  const messages = [{ role: 'user', content: modelInput(problem, moves) }];
  let lastProblems = [];
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const resp = await callModelWithTool(reviewPrompt(), messages, EMIT_CODE_REVIEW_TOOL,
      { model, max_tokens: 6000, endpoint: 'code-review', sessionId });
    const block = resp && Array.isArray(resp.content) && resp.content.find((b) => b && b.type === 'tool_use');
    if (!block || !block.input || !Array.isArray(block.input.moves)) throw new Error('code review: no review in the model response');
    const { review, problems } = shape(block.input, { moves, recording, fileName });
    if (!problems.length) return { ...review, kinds: CODE_KINDS, model, writtenAt: new Date().toISOString() };
    lastProblems = problems;
    console.error(`[code-review] attempt ${attempt} refused session=${sessionId}: ${problems.join('; ')}`);
  }
  throw new Error(`code review: refused twice — ${lastProblems.join('; ')}`);
}

module.exports = { writeReview, CODE_KINDS, EMIT_CODE_REVIEW_TOOL, WORKS_WORDS };
