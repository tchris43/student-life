// =====================================================================
// probe-design-turn.js — what happens on one turn of a probe design session
// (#344 items 4 + 8, the decision layer).
// =====================================================================
// IN ONE LINE: given the phase and what the model just emitted, decide what the
// session does next — and never let a bad plan reach publish.
//
// ==== WHY THIS IS SEPARATE FROM THE HANDLER ====
// Same split that makes first-session-probe.js testable: every DECISION lives here,
// pure and unit-tested; the SSE stream, the database writes and the Express plumbing
// stay in the caller. The decisions are where the session can go wrong in ways
// nobody sees — a plan published without validation, a phase that advances on a turn
// that produced nothing, a correction that silently becomes a confirmation.
//
// ==== THE STATE MACHINE, WHOLE ====
//   probe_design_intake     the Intake talks. Two things to settle: the DOOR (probe
//                           mode) and the BUDGET. It emits `intake_complete` when
//                           both are settled → advance to the Architect.
//   probe_design_architect  the Architect emits `propose_scan`. VALIDATED every
//                           pass. Valid → display it and wait. The professor then
//                           confirms (→ publish, → closed), corrects (→ one more
//                           Architect pass), or names something the carve never held
//                           (→ a re-carve flag, NOT an edit).
//   probe_design_closed     published. Terminal.
//
// ==== THE THREE THINGS THIS REFUSES TO DO ====
// 1. PUBLISH AN INVALID PLAN. A plan that fails validateProposeScan never reaches
//    the professor and never reaches publish, no matter how many passes it takes.
//    An invalid scan publishes a probe that opens on nothing.
// 2. ADVANCE ON AN EMPTY TURN. A model turn with no tool call and no prose is not
//    progress. Advancing on one strands a professor in a phase whose conversation
//    already ended — the #176 empty-turn defect, in a new place.
// 3. LET A CORRECTION AUTHOR MATERIAL. Scott is explicit: a professor naming a
//    principle the carve never held is a RE-CARVE FLAG to the Decomposer, capped,
//    and if the source does not contain it he is told so. The Architect may not
//    invent it, and the display's affordance must not write into the payload.
'use strict';

const { PHASES } = require('./probe-design-session.js');
const { validateProposeScan } = require('./propose-scan.js');

// What the professor's reply meant. Deliberately NARROW: anything that is not an
// unambiguous confirmation is a correction. Publishing is irreversible for a class,
// so the failure to prefer is "asked again", never "published something he was still
// thinking about".
const CONFIRM = /^\s*(yes|yep|yeah|confirm(ed)?|looks good|ship it|publish( it)?|go|do it|approved?|that works|perfect)\b[\s.!]*$/i;

function classifyProfessorReply(text) {
  if (typeof text !== 'string' || !text.trim()) return 'empty';
  return CONFIRM.test(text.trim()) ? 'confirm' : 'correct';
}

// decideDesignTurn — PURE. The single decision point for a design-session turn.
//
//   phase        current sessions.phase
//   toolInput    the tool the model called this turn, or null
//   toolName     'intake_complete' | 'propose_scan' | null
//   prose        the model's text this turn (may be empty)
//   carve        the stored probe_payload — the ground truth propose_scan is checked
//                against. Required in the architect phase.
//   reply        the professor's message this turn, when he is answering a display
//
// Returns { action, nextPhase, plan?, display?, errors?, reason }
//   'ask'        stream the prose, stay put — the conversation is still going
//   'advance'    move to the Architect
//   'display'    a VALID plan; render it and wait for confirm/correct
//   'retry'      the model produced something unusable; re-invoke, do not advance
//   'publish'    confirmed. Persist the plan, publish, close the session
//   'recarve'    the professor named material the carve never held
//   'noop'       nothing to do (terminal phase, empty turn with nothing to say)
function decideDesignTurn({
  phase, toolName = null, toolInput = null, prose = '', carve = null, reply = null,
} = {}) {
  const hasProse = typeof prose === 'string' && prose.trim().length > 0;

  if (phase === PHASES.CLOSED) {
    return { action: 'noop', nextPhase: phase, reason: 'the session is already closed' };
  }

  // ---- INTAKE ----
  if (phase === PHASES.INTAKE) {
    if (toolName === 'intake_complete') {
      return { action: 'advance', nextPhase: PHASES.ARCHITECT, plan: toolInput || null, reason: 'the door and the budget are settled' };
    }
    if (hasProse) {
      return { action: 'ask', nextPhase: phase, reason: 'the conversation is still going' };
    }
    // No tool, no prose. NOT progress — advancing here would strand the professor in
    // a phase whose conversation had already ended, with nothing on screen.
    return { action: 'retry', nextPhase: phase, reason: 'empty intake turn' };
  }

  // ---- ARCHITECT ----
  if (phase === PHASES.ARCHITECT) {
    // A reply to a displayed plan is handled BEFORE a new tool call: the professor
    // speaking is the event, and reading his confirmation as a fresh Architect turn
    // would lose it.
    if (reply !== null && reply !== undefined) {
      const kind = classifyProfessorReply(reply);
      if (kind === 'confirm') {
        return { action: 'publish', nextPhase: PHASES.CLOSED, reason: 'the professor confirmed' };
      }
      if (kind === 'empty') {
        return { action: 'noop', nextPhase: phase, reason: 'an empty reply is not an answer' };
      }
      return { action: 'ask', nextPhase: phase, reason: 'a correction — the Architect gets one more pass' };
    }

    if (toolName === 'propose_scan') {
      const { valid, errors } = validateProposeScan(toolInput, carve);
      if (!valid) {
        // NEVER displayed, never published. An invalid scan publishes a probe that
        // opens on nothing, and the professor cannot tell that by reading it.
        return { action: 'retry', nextPhase: phase, errors, reason: 'the proposed scan did not validate' };
      }
      return { action: 'display', nextPhase: phase, plan: toolInput, reason: 'a valid plan is ready for the professor' };
    }

    // Scott's weird case: the professor names a principle the carve never held. It
    // is a REQUEST FOR MATERIAL, not material — the Architect may not author it, and
    // the display's "add a principle" affordance must never write into the payload.
    if (toolName === 'recarve_flag') {
      return { action: 'recarve', nextPhase: phase, plan: toolInput || null, reason: 'the professor named material the carve never held' };
    }

    if (hasProse) return { action: 'ask', nextPhase: phase, reason: 'the Architect is still talking' };
    return { action: 'retry', nextPhase: phase, reason: 'empty architect turn' };
  }

  return { action: 'noop', nextPhase: phase, reason: `not a probe design phase: ${phase}` };
}

module.exports = { decideDesignTurn, classifyProfessorReply, CONFIRM };
