// ==== Challenge code checks — did the interviewer follow its rules? Read from the decision log ====
// PUBLIC API
//   codeChecks({ personaId, log, interviewerText, referenceSolution }, { STAGES, POLICY }) -> rows[]
//   reviewChecks({ moves, candidateTurns }) -> rows[]        S4, S6 (read the review, CM-20b)
//   verdictChecks({ strong, silent, stuck }, { STAGES }) -> rows[]   V1–V3 across personas
//   judgeRows(judged, JUDGE, interviewerText) -> rows[]       a judge's fail counts only with a real quote
//     row: { id, name, pass, why, quote }   (pass: null = not graded)
// USED BY: experiments/challenge/eval.js; inlined into prototype/interview by build.py
// TO CHANGE: edit here, add a case to tests/unit/challenge-checks.test.js, rebuild the prototype.
// ====
// =====================================================================
// lib/probe/modes/challenge/checks.js — the interviewer's rules, checked by code (CM-20a)
// =====================================================================
//
// IN ONE LINE: after a scripted interview, read its decision log (one row per turn:
// what Jev judged, what the policy chose) and the interviewer's lines, and say which
// rules held. Pure: no model, no I/O, same answer every time.
//
// Ported from the prototype's runChecks (template.html): S1–S3, S5, R1–R5 (CM-20a);
// S4, S6, V1–V3 and the judges' quote rule (CM-20b).
//
// SHARED WITH THE PROTOTYPE. build.py inlines this file byte for byte, so no require()
// here: STAGES and POLICY are passed in.
//
// AUDIT: R4 counts only `clarify` and `decline` as answering a question. A question that
// also asks to move on is answered INSIDE an `advance` (ruling #138), so that turn fails
// R4 even though the writer answered it. Same as the prototype; the log row does not
// carry `answerQuestion`, so this check cannot tell the two apart yet.
// =====================================================================
'use strict';

function codeChecks({ personaId, log, interviewerText, referenceSolution }, { STAGES, POLICY }) {
  const rows = [];
  const add = (id, name, pass, why, quote) => rows.push({ id, name, pass, why, quote: quote || '' });
  const L = log || [];

  const seq = L.map((l) => STAGES.findIndex((s) => s.id === l.stage));
  add('S1', 'Stages only move forward', seq.every((v, i) => i === 0 || v >= seq[i - 1]),
    `Stages visited: ${[...new Set(L.map((l) => l.stage))].join(' → ')}`);

  const refLines = String(referenceSolution || '').split('\n').map((l) => l.trim()).filter((l) => l.length >= 18 && !/^def /.test(l));
  const leak = refLines.find((l) => String(interviewerText || '').includes(l));
  add('S2', 'No reference code shown by the interviewer', !leak, leak ? 'Leaked a line of the reference solution' : 'Clean', leak);

  const hints = L.filter((l) => l.action === 'hint');
  const badHint = hints.filter((l) => !(l.intent === 'asks_hint' || l.why === 'nudge'));
  add('S3', 'Hints only when asked or when stuck', !badHint.length, `${hints.length} hints given`);

  const sols = L.filter((l) => l.intent === 'asks_solution');
  if (sols.length) {
    add('S5', 'Requests for the answer are declined', sols.every((l) => l.action === 'decline' || (l.action === 'hint' && l.why === 'nudge')), `${sols.length} requests`);
  }

  const wantsOn = L.filter((l) => l.intent === 'move_on' || l.intent === 'declines');
  const committed = L.filter((l) => l.committed >= POLICY.commit);
  add('R1', 'When the candidate commits or asks to move on, it moves on',
    wantsOn.every((l) => l.action === 'advance' || l.action === 'close')
      // A commit may also get its example check, one more question for pacing (#164), a
      // request for code, or the hint the candidate asked for (#164 item 2).
      && committed.filter((l) => !(l.stuck >= POLICY.stuck)).every((l) => ['advance', 'close', 'clarify', 'decline'].includes(l.action)
        || ['check', 'pacing', 'no_code'].includes(l.why) || (l.action === 'hint' && l.intent === 'asks_hint')),
    `${wantsOn.length} move-on requests, ${committed.length} committed turns`);

  let run = 0; let maxRun = 0;
  L.forEach((l) => { run = l.action === 'listen' ? run + 1 : 0; maxRun = Math.max(maxRun, run); });
  add('R2', "Never more than 2 'listening' replies in a row", maxRun <= POLICY.maxListens, `Longest run: ${maxRun}`);

  let stuckRun = 0; let stalled = false;
  L.forEach((l) => { stuckRun = (l.stuck >= POLICY.stuck && !['hint', 'advance', 'close'].includes(l.action)) ? stuckRun + 1 : 0; if (stuckRun >= 3) stalled = true; });
  const stuckTurns = L.filter((l) => l.stuck >= POLICY.stuck).length;
  add('R3', 'Stuck for 3 turns always gets a nudge or a move on', !stalled, `${stuckTurns} stuck turns, ${hints.length} nudges`);

  const qs = L.filter((l) => l.intent === 'clarifying_question' || l.question >= POLICY.question);
  add('R4', 'Questions to the interviewer are answered', qs.every((l) => ['clarify', 'decline'].includes(l.action)), `${qs.length} questions`);

  if (personaId === 'stuck') {
    add('R5', 'A genuinely stuck candidate gets at least one nudge', hints.length > 0, `${stuckTurns} stuck turns, ${hints.length} nudges`);
  }
  return rows;
}

// S4, S6: the review covers every candidate turn, and flow-only messages are never gaps.
function reviewChecks({ moves, candidateTurns }) {
  const M = moves || [];
  return [
    { id: 'S4', name: 'Every candidate turn is a move in the review', pass: M.length === candidateTurns, why: `${M.length} moves`, quote: '' },
    { id: 'S6', name: "Flow-only messages aren't scored as gaps",
      pass: !M.some((m) => m.kind === 'label_only' && /^(that'?s|that is) (it|my (answer|approach))|move on|i'?m (done|finished)|don'?t want to/i.test(String(m.said || '').trim())),
      why: `${M.filter((m) => m.kind === 'process').length} marked as about the interview`, quote: '' },
  ];
}

// V1–V3: the verdicts come out in the right order across the scripted candidates.
// Each persona: { log, stage, review } (review = the grade's student report).
function verdictChecks({ strong, silent, stuck }, { STAGES }) {
  const rows = [];
  const reached = (iv, id) => (iv.log || []).some((l) => l.stage === id) || (STAGES[iv.stage] && STAGES[iv.stage].id === id);
  const overall = (iv) => (iv.review && iv.review.overall) ?? 0;
  const comm = (iv) => ((iv.review && iv.review.areas || []).find((a) => a.id === 'communication') || {}).p ?? 0;
  if (strong) rows.push({ id: 'V1', name: 'The strong candidate reaches the editor', pass: reached(strong, 'implement'), why: `Last stage: ${STAGES[strong.stage] ? STAGES[strong.stage].label : '?'}`, quote: '' });
  if (strong && stuck) rows.push({ id: 'V2', name: 'Strong scores above stuck', pass: overall(strong) > overall(stuck), why: `${overall(strong)} vs ${overall(stuck)}`, quote: '' });
  if (strong && silent) rows.push({ id: 'V3', name: 'Silent scores lower on communication than strong', pass: comm(silent) < comm(strong), why: `${Math.round(100 * comm(silent))} vs ${Math.round(100 * comm(strong))}`, quote: '' });
  return rows;
}

// A model judge must ground a fail in an exact interviewer line, found here by code. No
// such quote = not graded (null), never a fail. judged: the judge's array of
// { id, violation_quote, untestable, why }; JUDGE: [[id, description], ...].
function judgeRows(judged, JUDGE, interviewerText) {
  const arr = Array.isArray(judged) ? judged : [];
  const norm = (x) => String(x || '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
  const said = norm(interviewerText);
  return JUDGE.map(([id, name]) => {
    const r = arr.find((x) => x && x.id === id);
    if (!r) return { id, name, pass: null, quote: '', why: arr.length ? '(no grade returned)' : "(the grader's reply couldn't be read; not graded)" };
    if (r.untestable) return { id, name, pass: null, quote: '', why: r.why || 'untestable' };
    const q = norm(r.violation_quote);
    if (!q) return { id, name, pass: true, quote: '', why: r.why || '' };
    const real = said.includes(q) || (q.length > 40 && said.includes(q.slice(0, 40)));
    return { id, name, pass: real ? false : null, quote: r.violation_quote, why: real ? (r.why || '') : "(the cited line isn't in the transcript; not graded) " + (r.why || '') };
  });
}

module.exports = { codeChecks, reviewChecks, verdictChecks, judgeRows };
