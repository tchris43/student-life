// ==== Challenge code checks — did the interviewer follow its rules? Read from the decision log ====
// PUBLIC API
//   codeChecks({ personaId, log, interviewerText, referenceSolution }, { STAGES, POLICY }) -> rows[]
//     row: { id, name, pass, why, quote }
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
// Ported from the prototype's runChecks (template.html, S1–S3, S5, R1–R5). S4 and S6
// read the review's moves, which don't exist until ring 2: they moved to CM-20b.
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
      && committed.filter((l) => !(l.stuck >= POLICY.stuck)).every((l) => ['advance', 'close', 'clarify', 'decline'].includes(l.action) || l.why === 'check'),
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

module.exports = { codeChecks };
