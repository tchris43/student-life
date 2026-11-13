// ==== Move review — Scott's Session Review rules, shared by every path that grades move by move ====
// PUBLIC API
//   MOVE_KINDS, KIND_NAMES
//   candidateMoves(transcript)        -> [{ id, asked, said }]  one move per learner turn
//   shapeMoves(base, modelMoves)      -> moves with the review's rules enforced in code
//   evidenceFrom(moves, mode)         -> the shared evidence record (#136) for `mode`
// USED BY: lib/probe/modes/challenge/grade.js (today); the probe + project Session Review (item 7, next)
// TO CHANGE: MOVE_KINDS is Scott's (prototype/session-review). Any change to a kind,
//   its weight or its `held` flag is a SCORING change — Taylor rules first.
// ====
// Item 7 step S1 (2026-11-13): a PURE MOVE out of lib/probe/modes/challenge/grade.js
// (commit 21edfac). Nothing here changed behavior except that evidenceFrom now takes the
// mode instead of hard-coding 'challenge'; the challenge grader passes 'challenge'.
// What did NOT move (interview-specific): the prompt, the facts sheet, Jev's four areas
// and the verdict.
'use strict';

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
function evidenceFrom(moves, mode) {
  const items = [];
  for (const m of moves) {
    if (m.kind === 'process') continue;
    const status = MISSED_KINDS.has(m.kind) ? (m.self_corrected ? 'shown_with_help' : 'missed') : 'shown';
    items.push({ status, lane: 'syllabus', kind: m.kind, label: (m.correction_title || m.verdict || MOVE_KINDS[m.kind].label || m.kind).trim() || m.kind, said: m.said.slice(0, 500), extras: { move: m.id, stage: m.stage, key: m.key, true: m.true || undefined } });
  }
  return { mode, items };
}

module.exports = { MOVE_KINDS, KIND_NAMES, MISSED_KINDS, candidateMoves, shapeMoves, evidenceFrom };
