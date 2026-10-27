// ==== Challenge grade — Scott's move-by-move review of one interview, plus the verdict ====
// PUBLIC API
//   grade(input, deps) -> reports   input: { transcript, payload, sessionId }
//                                   deps:  { callModelWithTool, validateReports?, getState, jevAsk }
//   EMIT_REVIEW_TOOL, MOVE_KINDS
// USED BY: lib/probe/modes/challenge/index.js (mode.grade, called by the engine's scoring)
// TO CHANGE: the wording below is PROMPT CONTENT — Taylor approves the exact text first.
// ====
// =====================================================================
// lib/probe/modes/challenge/grade.js — THE REVIEW (CM-09b, CM-10, CM-08; rulings #163, #164)
// =====================================================================
//
// IN ONE LINE: one model call reads the numbered transcript against the reference and
// classifies every candidate move (Scott's Session Review); code then enforces the
// review's rules (quotes must be exact, a wrong claim is never green, at most 3 key
// moments); Jev scores the four areas; verdict.js turns them into a verdict; and the
// moves become the shared evidence record (#136) the report and project seeder read.
//
// Ported from prototype/interview/template.html `scoreInterview` (:540), prompt word for
// word (ruling #164, item 3). Differences, all ruled:
//   - Jev gets only #152's four fields: the reference rides in `problem`, the moves in
//     `history`; `hints_used` is not sent (the hint penalty is applied here, in code).
//   - Jev down → this THROWS (#164 item 4): the engine's scoring retries and the
//     stranded-scoring sweep recovers. Never a verdict without area scores.
//   - The model answers through a forced tool (EMIT_REVIEW_TOOL) instead of free JSON,
//     so the engine's per-mode validator checks the shape before anything is stored.
//
// FIREWALL: the reference solution and key insight go to the grader and Jev only. The
// student's report carries `true` corrections the grader wrote, never the reference code.
// AUDIT: the prototype's per-move "[code]" block is dropped — editor snapshots are not in
// v1's transcript. The final code still reaches Jev's coding score.
// AUDIT: the student's editor contents are not in the transcript; the latest code comes
// from the saved interview state (takeTurn keeps it). A save that failed (#160) can
// leave it one turn stale.
// =====================================================================
'use strict';

const { AREAS, weightedVerdict } = require('./verdict.js');
const { checkEvidence } = require('../../evidence.js');

// Scott's move kinds (the prototype's MOVE_KINDS, unchanged).
const MOVE_KINDS = {
  owned: { label: 'Owned', desc: 'Said cold, with the mechanism named, not just the label.', w: 1, held: true },
  held: { label: 'Held', desc: 'Right, and it stood up when pressed.', w: 1, held: true },
  recovered: { label: 'Recovered', desc: 'Wrong or incomplete, then fixed by your own reasoning.', w: 0.8, held: true },
  honest_stop: { label: 'Honest stop', desc: 'Said "I don\'t know" instead of bluffing. Not a gap by itself.', w: 0.5, held: false },
  label_only: { label: 'Label only', desc: "A tool's name offered in place of what it does.", w: 0.4, held: false },
  slip: { label: 'Slip', desc: 'A sound move with one wrong detail: arithmetic, a name, one wrong item.', w: 0.7, held: false },
  unsure: { label: 'Unsure guess', desc: 'A hedged guess ("I think", "maybe") that turned out wrong. Worth firming up, never a misconception.', w: 0.4, held: false },
  wrong_turn: { label: 'Wrong turn', desc: 'A confident claim that is false, or a strategy that answers a different question.', w: 0, held: false },
  wall: { label: 'Wall', desc: 'Asked for one concrete thing, nothing came.', w: 0, held: false },
  clarify: { label: 'Good question', desc: 'A clarifying question about limits or edge cases.', w: 0.9, held: true },
  process: { label: 'About the interview', desc: "A message about the flow ('that's my answer', 'can we move on'), not about the problem. Not scored.", w: null, held: false },
};
const KIND_NAMES = Object.keys(MOVE_KINDS);

const str = { type: 'string' };
const EMIT_REVIEW_TOOL = {
  name: 'emit_review',
  description: 'Return the review of the practice interview.',
  input_schema: {
    type: 'object',
    required: ['did_well', 'work_on', 'areas', 'moves'],
    properties: {
      did_well: { type: 'array', items: str },
      work_on: { type: 'array', items: str },
      areas: { type: 'object', properties: { problem_solving: str, communication: str, coding: str, testing: str } },
      moves: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'kind'],
          properties: {
            id: str, stage: str, kind: str, verdict: str, correction_title: str, true: str,
            matters: { type: 'boolean' }, self_corrected: { type: 'boolean' },
            spans: { type: 'array', items: { type: 'object', properties: { text: str, tag: str } } },
            heard: { type: 'array', items: { type: 'object', properties: { quote: str, note: str, good: { type: 'boolean' } } } },
          },
        },
      },
    },
  },
};

function factsSheet(p) {
  return [`PROBLEM: ${p.title}\n${p.statement}`, `FUNCTION: ${p.function_name}(${(p.params || []).map((x) => x.name).join(', ')}) returns ${p.returns}`,
    `CONSTRAINTS: ${(p.constraints || []).join('; ')}`, `EXAMPLES: ${JSON.stringify(p.examples)}`,
    `CLARIFICATIONS YOU MAY ANSWER: ${(p.clarifications || []).map((c) => `Q: ${c.q} A: ${c.a}`).join(' | ')}`,
    `NEVER REVEAL (for your judgement only): key insight: ${p.key_insight}; approaches: ${JSON.stringify(p.approaches)}; optimal: ${JSON.stringify(p.optimal)}`].join('\n\n');
}

// One move per candidate message, with the interviewer line it answered.
function candidateMoves(transcript) {
  const out = [];
  let asked = '';
  for (const t of transcript || []) {
    if (t.role === 'assistant') asked = String(t.content || '');
    else if (t.role === 'user') out.push({ id: 'm' + (out.length + 1), asked, said: String(t.content || '') });
  }
  return out;
}

function reviewPrompt(problem, base) {
  const numbered = base.map((m) => `INTERVIEWER: ${m.asked}\n[${m.id}] CANDIDATE: ${m.said}`).join('\n\n');
  return [
    'You grade a practice technical interview. Grade against the REFERENCE, not your priors. Reply with ONLY one JSON object.',
    'REFERENCE:\n' + factsSheet(problem) + '\nReference solution:\n' + problem.reference_solution,
    'TRANSCRIPT (candidate turns numbered):\n' + numbered,
    `{"did_well": [2-4 short specific strengths, in plain words to the candidate], "work_on": [2-4 short specific things to work on], "areas": {"problem_solving": one sentence why, "communication": one sentence, "coding": one sentence, "testing": one sentence},
"moves": [one per [mN]: {"id", "stage": which part of the interview, "kind": ${KIND_NAMES.map((k) => '"' + k + '"').join(' | ')}, "spans": [{"text": EXACT substring of that turn, "tag": "carried" | "standing_in" | "hedge"}], "verdict": one plain line, "heard": [{"quote": EXACT substring, "note", "good": true ONLY if what it says is correct}], "correction_title": for wrong_turn and unsure, the truth in at most 12 words, "true": the correct answer with one tiny concrete example (required for wrong_turn, unsure, slip, label_only, wall; else ""), "matters": true if it would change their approach or answer, "self_corrected": true if they fixed it themselves later}]}`,
    "RULES: carried = CORRECT words that show understanding; standing_in = false words or a name with nothing under it; hedge = hedge words. A false claim is never carried. A hedged wrong claim is unsure, never wrong_turn. Slips (arithmetic, a name, one wrong item) are slip. Clarifying questions are clarify. A message only about the flow ('that is my approach', 'can we move on', 'I\'m finished', 'I don\'t want to') is process: never label_only, and not held against them. Thinking out loud is credited, not penalised. \"true\" must be a clean, checked statement with a correct example: work it out before writing, never think out loud inside it. Quote exactly.",
  ].join('\n\n');
}

// The review's rules, enforced in code on whatever the model returned.
function shapeMoves(base, modelMoves) {
  const by = Object.fromEntries((modelMoves || []).map((m) => [m && m.id, m]));
  const moves = base.map((b) => {
    const m = by[b.id] || {};
    const real = (q) => typeof q === 'string' && q.trim() && b.said.includes(q);
    return {
      ...b,
      stage: m.stage || '',
      kind: MOVE_KINDS[m.kind] ? m.kind : 'honest_stop',
      verdict: m.verdict || '',
      spans: (m.spans || []).filter((x) => x && real(x.text) && ['carried', 'standing_in', 'hedge'].includes(x.tag)),
      heard: (m.heard || []).filter((h) => h && real(h.quote)),
      correction_title: m.correction_title || '',
      true: m.true || '',
      matters: !!m.matters,
      self_corrected: !!m.self_corrected,
    };
  });
  for (const m of moves) { // a wrong claim is never green
    const bad = m.heard.filter((h) => !h.good).map((h) => h.quote);
    m.spans = m.spans.map((x) => (x.tag === 'carried' && bad.some((q) => q.includes(x.text) || x.text.includes(q))) ? { ...x, tag: 'standing_in' } : x);
    for (const q of bad) if (!m.spans.some((x) => x.text.includes(q) || q.includes(x.text))) m.spans.push({ text: q, tag: 'standing_in' });
  }
  const keys = moves.filter((m) => m.kind === 'wrong_turn' && m.matters && !m.self_corrected && m.correction_title && m.true).slice(0, 3).map((m) => m.id);
  moves.forEach((m) => { m.key = keys.includes(m.id); });
  let sum = 0; let n = 0;
  moves.forEach((m) => { const w = MOVE_KINDS[m.kind].w; if (w != null) { sum += w; n += 1; } m.standing = n ? Math.round(100 * sum / n) : null; });
  return moves;
}

// Moves → the shared evidence record (#136, ruling #164 item 6).
// honest_stop ("I don't know") is missed too (Taylor 2026-10-27), so it carries into a
// project; clarify and recovered stay shown.
const MISSED_KINDS = new Set(['wrong_turn', 'unsure', 'slip', 'label_only', 'wall', 'honest_stop']);
function evidenceFrom(moves) {
  const items = [];
  for (const m of moves) {
    if (m.kind === 'process') continue;
    const status = MISSED_KINDS.has(m.kind) ? (m.self_corrected ? 'shown_with_help' : 'missed') : 'shown';
    items.push({ status, lane: 'syllabus', kind: m.kind, label: (m.correction_title || m.verdict || MOVE_KINDS[m.kind].label || m.kind).trim() || m.kind, said: m.said.slice(0, 500), extras: { move: m.id, stage: m.stage, key: m.key, true: m.true || undefined } });
  }
  return { mode: 'challenge', items };
}

const pOf = (a) => (a && typeof a.noul === 'number' ? a.noul : null);

async function grade({ transcript, payload, sessionId }, deps) {
  const { callModelWithTool, validateReports, getState, jevAsk } = deps;
  const problem = payload;
  const base = candidateMoves(transcript);
  const state = getState ? await getState(sessionId) : null;
  const hints = (state && state.hints) || 0;
  const lastCode = (state && state.code) || '';

  const resp = await callModelWithTool(
    'You grade practice technical interviews.',
    [{ role: 'user', content: reviewPrompt(problem, base) }],
    EMIT_REVIEW_TOOL,
    { model: process.env.SCORER_MODEL || 'claude-sonnet-4-6', max_tokens: 8000, endpoint: 'challenge-grade', sessionId },
  );
  const block = resp && resp.content && resp.content.find((b) => b.type === 'tool_use');
  if (!block || !block.input) throw new Error('challenge grade: no tool_use block in response');
  if (validateReports && !validateReports(block.input)) throw new Error('challenge grade: output failed schema validation');
  const s = block.input;
  const moves = shapeMoves(base, s.moves);

  // Area scores from Jev, inside #152's four fields. A throw here fails the grade (#164 item 4).
  const qs = Object.fromEntries(AREAS.map((a) => [a.id, { type: 'noul', instructions: a.q + '?' }]));
  qs.rung_reached = { type: 'score', instructions: "Which rung did the candidate's final approach reach?", criteria: ['Wrong strategy', 'Correct but heavy', 'Correct and tight'] };
  const a = await jevAsk(qs, {
    stage: { id: 'review', label: 'Review', goal: 'Grade the finished interview against the reference.' },
    history: base.map((m) => ({ role: 'interviewer_then_candidate', content: `INTERVIEWER: ${m.asked}\nCANDIDATE: ${m.said}` })),
    problem: { title: problem.title, statement: problem.statement, reference: { approaches: problem.approaches, optimal: problem.optimal, solution: problem.reference_solution } },
    code: lastCode || undefined,
  });
  const areas = AREAS.map((x) => {
    let p = pOf(a[x.id]);
    // Hint penalty (#164 item 5): problem solving × max(0.5, 1 − 0.12 × hints).
    if (p != null && x.id === 'problem_solving') p *= Math.max(0.5, 1 - 0.12 * hints);
    return { id: x.id, label: x.label, w: x.w, p, why: (s.areas && s.areas[x.id]) || '' };
  });
  // Never a verdict without all four area scores (#164 item 4): a Jev reply that leaves
  // an area out would re-weight the verdict over the rest, so it fails the grade and the
  // engine's scoring retries.
  const missing = areas.filter((x) => x.p == null).map((x) => x.id);
  if (missing.length) throw new Error(`challenge grade: Jev returned no score for ${missing.join(', ')}`);
  const { overall, verdict, cap } = weightedVerdict(areas);
  const rung = a.rung_reached && typeof a.rung_reached.score === 'number' ? Math.round(a.rung_reached.score) : null;

  const review = { overall, verdict, cap, areas, rung, did_well: s.did_well || [], work_on: s.work_on || [], moves, code: lastCode, hints };
  return {
    student_report: review,
    // The professor's copy carries only what the class report shows (#164 item 15).
    prof_report: { verdict, overall, areas: areas.map(({ id, label, p }) => ({ id, label, p })) },
    principle_gaps: [],
    // Checked HERE, inside the engine's retry loop: a bad record must fail the grade (and
    // retry), never the persist after the scoring claim, where it would strand the session.
    evidence: checkEvidence(evidenceFrom(moves)),
    headline: verdict ? `${verdict}${overall != null ? ` (${overall})` : ''}` : null,
  };
}

module.exports = { grade, EMIT_REVIEW_TOOL, MOVE_KINDS, _shapeMoves: shapeMoves, _evidenceFrom: evidenceFrom, _candidateMoves: candidateMoves };
