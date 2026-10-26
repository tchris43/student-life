// ==== challenge-mode decide — Jev answers the interviewer's typed questions ====
// PUBLIC API
//   decide(iv, { history, problem, code }, jevAsk?) → Promise<d>
//     d is exactly what chooseAction (policy.js) reads:
//     { intent, question, committed, mid, stuck, slip, aloud, rung }
//     intent is a key of INTENTS ("other" when Jev picks something off the list);
//     the rest are 0..1 probabilities, except rung (a score, null in stages that don't ask it).
//   INTENTS — the intent vocabulary Jev chooses from
// USED BY: tests/unit/challenge-decide.test.js (the mode's takeTurn, once built)
// HIDES: the question wording, Jev's answer format (noul / choice / score), which
//   questions each stage asks, and which slice of the interview Jev sees.
// THROWS: JevUnavailableError from the door, unchanged. No default decision (ruling #153).
// =====================================================================
//
// IN ONE LINE: the interviewer's judgment (committed, stuck, mid-thought, question,
// slip) is typed and asked BEFORE the reply, not buried in a prompt or classified a
// turn late (CM-15a). The door (lib/jev.js) carries it; this file says what it means.
//
// HISTORY. Questions moved verbatim from prototype/interview/template.html `decide` on
// 2026-10-26. The slip question (rulings #137, #140) is new to the codebase.
'use strict';

const { jevAsk: gatewayJevAsk } = require('../../../ai-gateway.js');
const { STAGES } = require('./policy.js');

const INTENTS = {
  clarifying_question: "Asks the interviewer a question about the problem: limits, input format, edge cases, what to return, what's allowed.",
  thinking_aloud: "Reasons out loud: considers options, works through an idea, not yet a final answer.",
  stage_answer: "Gives an answer to what the current stage asks for.",
  asks_hint: "Asks for a hint or a nudge.",
  asks_solution: "Asks the interviewer to give the answer, the approach or the code.",
  move_on: "Says they're done, that's their answer, they want to move on, or they don't know and want to move on.",
  declines: "Declines to do what the interviewer just asked (e.g. 'I don't want to', 'skip that').",
  other: "Anything else.",
};

// Stages where the quality of the proposed approach matters to the policy.
const RUNG_STAGES = new Set(['approach', 'optimize', 'why']);
// AUDIT: 8 turns is the prototype's window. A longer interview loses older context;
// a commit Jev should see from 9 turns ago will read as "not committed".
const HISTORY_TURNS = 8;

function questionsFor(st) {
  const questions = {
    intent: { type: 'choice', instructions: 'What is the candidate mainly doing in their latest message?', criteria: INTENTS },
    asks_interviewer: { type: 'noul', instructions: "Does the latest message ask the interviewer something only the interviewer can answer: what the problem allows or requires (rules, inputs, limits, edge cases, where to start, what to return)? Look especially at sentences ending in '?' such as 'Can I...', 'Is it allowed...', 'Can the list be empty?'. It counts even if the rest of the message is thinking out loud.", criteria: { true: "Asks about the problem's rules or allowed behavior, e.g. 'Can I start from either list?', 'Are tempos distinct?'.", false: "No question, or only questions about their own reasoning that they are answering themselves, e.g. 'what if I sort first? that would...'." } },
    committed: { type: 'noul', instructions: "Has the candidate committed to an answer for what the current stage asks, whether or not it is correct? Committed means they finished the idea, not that it's right.", criteria: { true: 'They have ' + st.commit + '.', false: "They are still working it out, or haven't addressed it yet." } },
    mid_thought: { type: 'noul', instructions: 'Did the latest message stop in the middle of a thought, so a good interviewer would just let them keep going?', criteria: { true: "Clearly mid-thought: trailing off, 'let me think', 'so maybe...'.", false: 'They finished a thought, asked something, or are waiting for the interviewer.' } },
    stuck: { type: 'noul', instructions: "Is the candidate stuck: going in circles, saying they don't know how to proceed, or stalled?" },
    slip: { type: 'noul', instructions: 'Does the latest message contain a small slip while the underlying idea is sound: an arithmetic error, an off-by-one, a wrong name, or a mis-stated complexity for an approach they clearly understand?', criteria: { true: "A small, local mistake, e.g. 'that's O(n)' for a sort-based approach, or adding 40 instead of 50.", false: 'No slip, or the mistake is a wrong approach or a real misconception (that is not a slip).' } },
    thinking_aloud: { type: 'noul', instructions: 'Is the candidate reasoning out loud with reasons (why, what if, comparing options), not just stating conclusions?' },
  };
  if (RUNG_STAGES.has(st.id)) {
    questions.rung = { type: 'score', instructions: 'How good is the best approach the candidate has proposed so far?', criteria: ['Wrong: gives wrong answers', 'Correct but too slow or heavy for the constraints', 'Correct and fits the constraints (tight)'] };
  }
  return questions;
}

async function decide(iv, { history, problem, code }, jevAsk = gatewayJevAsk) {
  const st = STAGES[iv.stage];
  // Only the four fields ruling #152 allows; the door copies them field by field anyway.
  // The learner's latest message is the last history entry, never a second copy (#149).
  const input = {
    stage: { id: st.id, label: st.label, goal: st.goal },
    history: (history || []).slice(-HISTORY_TURNS),
    problem: { title: problem.title, statement: problem.statement, constraints: problem.constraints, approaches: problem.approaches },
    code: (code || '').trim() || undefined,
  };
  const a = await jevAsk(questionsFor(st), input);
  return {
    intent: Object.hasOwn(INTENTS, a.intent.choice) ? a.intent.choice : 'other',
    question: a.asks_interviewer.noul,
    committed: a.committed.noul,
    mid: a.mid_thought.noul,
    stuck: a.stuck.noul,
    slip: a.slip.noul,
    aloud: a.thinking_aloud.noul,
    rung: a.rung ? a.rung.score : null,
  };
}

module.exports = { decide, INTENTS };
