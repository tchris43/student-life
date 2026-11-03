// ==== Challenge mode — a mock technical interview, behind the mode interface the engine calls ====
// PUBLIC API (every mode exports this shape; see lib/probe/modes/gapfinder/index.js)
//   turn:   parseInput, takeTurn, loadVariantPrompt, transcriptLabel
//   grade:  scoringVariant, grade, gradeSchema
//   report: studentReportView, shapeReportSection, shapeCompletionCounts
// USED BY: lib/probe/modes/index.js (→ engine, wiring)
// TO CHANGE: what Jev is asked → decide.js. Which move → policy.js. How it's said → the writer.
// ====
// =====================================================================
// lib/probe/modes/challenge/index.js — THE CHALLENGE MODE (CM-15d walking skeleton)
// =====================================================================
//
// IN ONE LINE: one interview turn is decide (Jev) → chooseAction (policy) → writer,
// plus one decision-log row that rides back with the turn.
//
// STATE (2026-10-27). Turn: decide → policy → writer + tone check. Grade: grade.js (Scott's
// move review + Jev area scores + verdict.js). The student/professor views are built in
// rings 4 and 6; until then they throw rather than return something that reads as real.
// Nothing stamps a session `challenge` yet (CM-04), so no real learner reaches this.
// =====================================================================
'use strict';

const { decide } = require('./decide.js');
const { chooseAction, nextStage, STAGES, POLICY } = require('./policy.js');
const { writeLine } = require('./writer.js');
const grading = require('./grade.js');
const report = require('./report.js');
const gapfinderReport = require('../gapfinder/report.js');

// The turn's structured input (CM-06b, ruling #149): the editor's contents, the one
// thing the chat history can't carry. Same body key the probe page already sends.
// [ASSUMED] key name `editor`, matching Gap-Finder.
function parseInput(body) {
  const { editor = null } = body || {};
  if (editor !== null && typeof editor !== 'string') return { error: 'invalid_editor' };
  return { input: { code: editor } };
}

// The interview's state between turns: where it is and the policy's counters. Saved by
// the engine as probe_state. Mirrors the prototype's newInterview (template.html:646),
// minus what v1 keeps elsewhere (turns → transcript, problem → material).
function newInterview() {
  return { stage: 0, stageTurns: 0, stuckRun: 0, hints: 0, aloud: {}, bestRung: null, skipped: [], done: [], over: false, turn: 0, log: [] };
}

// Move the interview after the policy picked `advance`, ported from the prototype's
// step (template.html:487-500). Returns the action actually taken: `advance` past the
// last stage becomes `close`.
function applyAdvance(iv, d, action) {
  let act = action;
  if (act.type !== 'advance') return act;
  // They started proposing an approach while clarifying: don't ask "how would you
  // approach it?" again — move to approach and judge the same message there.
  if (STAGES[iv.stage].id === 'clarify' && act.started && nextStage(iv, iv.stage) < STAGES.length) {
    iv.done.push('clarify'); iv.stage = nextStage(iv, iv.stage); iv.stageTurns = 0; iv.probes = 0; iv.listens = 0;
    // the second pass re-counts this same message as stuck; undo the first count
    if (d.stuck != null && d.stuck >= POLICY.stuck) iv.stuckRun = Math.max(0, iv.stuckRun - 1);
    act = chooseAction(iv, { ...d, intent: 'stage_answer' });
    if (act.type !== 'advance') return act;
  }
  const n = nextStage(iv, iv.stage);
  if (n >= STAGES.length) { iv.over = true; return { type: 'close' }; }
  iv.done.push(STAGES[iv.stage].id); iv.stage = n; iv.stageTurns = 0; iv.stuckRun = 0;
  return act;
}

// takeTurn: one interview turn. decide (Jev) → chooseAction (policy) → writer, plus
// one decision-log row, appended to the saved state's `log` (#162) and returned.
// → { reply: { fullResponse }, ended: 'none'|'clean', variant, promptChars, nextState(), logRow }
// A Jev failure throws before anything changes (#153): the engine saves no state, so
// the student's retry runs the same turn again (#156).
// AUDIT: `history` is the engine's { role, content } transcript, not the prototype's
// turns; decide passes it to Jev as is. If Jev was tuned on the prototype's shape, its
// answers may drift — CM-20a's personas are where that would show.
// AUDIT: Jev answers never feed a gap finding here (#155); the review does that.
async function takeTurn(doors, { input, history, state, material, out }) {
  // A copy: chooseAction mutates its argument, and a throw must leave `state` untouched.
  // No saved state on a later turn means the read failed or the state was lost. Fail
  // loud rather than restart the student at Clarify and overwrite their real state;
  // their resend retries the read (Taylor 2026-10-27). A greeting before turn 1
  // (CM-16, #157) is an assistant line, so only the student's messages are counted.
  const studentTurns = (history || []).filter((t) => t.role === 'user').length;
  if (!state && studentTurns > 1) throw new Error('challenge: interview state missing mid-interview');
  const iv = state ? JSON.parse(JSON.stringify(state)) : newInterview();
  // An ended interview takes no more turns (#156). The engine's phase gate normally
  // stops them first; this holds when the phase stays active after the close (a posed
  // closing problem, engine.js transfer path).
  if (iv.over) throw new Error('challenge: the interview is over');
  const stageAtStart = STAGES[iv.stage].id;

  const startedAt = Date.now();
  const d = await decide(iv, { history, problem: material.payload, code: input && input.code });
  const ms = Date.now() - startedAt;
  // The policy reads this: Implement never closes on an empty editor (#164).
  iv.hasCode = !!(input && input.code && input.code.trim());
  // Kept for the review's coding score: the transcript holds only the chat (CM-09b).
  if (iv.hasCode) iv.code = input.code;

  let action = applyAdvance(iv, d, chooseAction(iv, d));
  // Counted on the action actually taken, so a hint from the clarify second pass counts
  // too. (The prototype counts before that pass and misses it; hints feed grading.)
  if (action.type === 'hint') iv.hints += 1;
  iv.turn += 1;

  const { text, rewritten } = await writeLine(doors.streamModel, { iv, action, problem: material.payload, history, code: input && input.code });
  out.write(`data: ${JSON.stringify({ type: 'token', content: text })}\n\n`);

  // `stage` is where the message was judged; `to` is where the interview is now.
  // `why` is what answers "why did / didn't it move on?" (same field as the prototype's log).
  const why = action.by || (action.forced && 'forced') || (action.offered && 'nudge') || (action.check && 'check')
    || (action.deepen && 'pacing') || (action.needsCode && 'no_code') || undefined;
  const logRow = { at: iv.turn, stage: stageAtStart, to: STAGES[iv.stage].id, ...d, action: action.type, why, hints: iv.hints, rewritten, engine: 'jev', ms };
  // The log is saved with the state it explains (#162): lost together, never out of step.
  // AUDIT: grows by one row (~300 bytes) per turn inside probe_state; a 40-turn
  // interview is ~12 KB. If interviews ever run hundreds of turns, cap or move it.
  iv.log = [...(iv.log || []), logRow];
  return {
    reply: { fullResponse: text },
    ended: iv.over ? 'clean' : 'none',
    variant: 'challenge',
    promptChars: 0,
    nextState: () => iv,
    logRow,
  };
}

// The engine's hello (#157): shown when the interview starts, before the student types.
// Fixed text (no model call at start), written from the writer's approved `open`
// instruction (writer.js). AUDIT: learner-facing copy — Taylor approves the wording.
const OPENING_LINE = "Hi, welcome. The problem is beside the chat, so take a moment to read it. Ask me about limits or edge cases whenever you like, and think out loud as you go; I'll mostly listen. What would you like to clarify first, or how would you start?";

// What the student sees of a graded interview (CM-17c). An ALLOWLIST: the review the
// grader wrote for them, never prof_report and never the problem's reference — neither
// is in the result row this reads (db.getProbeResult selects the student report only).
function studentReportView(result) {
  return { pedagogy: 'challenge', headline: result.headline || null, review: result.studentReport || null, projectId: undefined };
}

function notBuilt(what, ticket) {
  return () => { throw new Error(`challenge ${what} is not built yet (${ticket})`); };
}

module.exports = {
  name: 'challenge',
  // one learner turn
  parseInput,
  takeTurn,
  loadVariantPrompt: notBuilt('loadVariantPrompt', 'CM-15b'),
  transcriptLabel: () => 'challenge',
  // grading
  // An interview ended early is graded once the student sent 1 message: someone may
  // solve it in one shot (#172, replacing #163's 3).
  incompleteAtOrBelow: 0,
  scoringVariant: () => null,
  grade: grading.grade,
  gradeSchema: grading.EMIT_REVIEW_TOOL.input_schema,
  // what the student and the professor see
  studentReportView,
  openingLine: OPENING_LINE,
  shapeReportSection: report.shapeReportSection,
  // The completion strip is counts only, the same for every mode: Gap-Finder's shaper.
  shapeCompletionCounts: gapfinderReport.shapeCompletionCounts,
  // test seams
  _STAGES: STAGES,
};
