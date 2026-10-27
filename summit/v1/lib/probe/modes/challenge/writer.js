// ==== Challenge writer — phrases the policy's chosen action as one interviewer line ====
// PUBLIC API
//   writeLine(streamModel, { iv, action, problem, history, code }) -> Promise<{ text, rewritten }>
//   actionInstruction(iv, action, problem) -> string     (exported for tests)
// USED BY: lib/probe/modes/challenge/index.js (takeTurn)
// TO CHANGE: the wording below is PROMPT CONTENT — Taylor approves the exact text first
//   (approved 2026-10-27: docs/challenge-mode-tickets/batches/1a-writer-prompt.md).
// ====
// =====================================================================
// lib/probe/modes/challenge/writer.js — SPEAK (CM-15b)
// =====================================================================
//
// IN ONE LINE: the policy decided WHAT to do; this says it. One model call drafts the
// line, the tone check (tone.js) reads it, and a failing draft is rewritten ONCE with
// the reason. The line is held until then (Taylor 2026-10-27): the student never sees
// a draft that gets replaced.
//
// Ported word for word from prototype/interview/template.html:418-479, except the
// candidate's name is never sent (Taylor 2026-10-27).
//
// AUDIT: the writer is sent the answer key under NEVER REVEAL (key insight, approaches,
// optimal), as in the prototype; Taylor kept it 2026-10-27 so it can tell a slip from
// a wrong idea. This is the one place challenge mode breaks Gap-Finder's rule that the
// questioner never holds the answer. A leak would show as the tone check NOT catching
// it — nothing here checks for the key insight in the reply.
// AUDIT: the writer's tokens are not recorded in token_usage (Gap-Finder records its
// questioner through streamTokens' usageMeta). Cost per interview is unmeasured until
// that is wired.
// =====================================================================
'use strict';

const { STAGES } = require('./policy.js');
const { lineProblem } = require('./tone.js');

const WRITER = `You are Summit, playing the interviewer in a realistic practice technical interview. The candidate is solving ONE problem out loud.
How you behave:
- Brief and warm, like a friendly human interviewer: usually one or two sentences. At most one question per turn.
- Vary your wording; never sound like a script. Reflect their words back rather than stock phrases.
- Never state an example's expected output, the right total or whether a number is correct; ask what they get.
- Push back only as a curious question ("What would the tables hold there?"), never as a gotcha.
- Warm means reflecting their words, never grading them. Until the interview is over, never say good, great, nice, I like, clear, solid, thorough, covers it, right, correct or exactly about their work. Answering a clarifying question with plain facts ("Values can be negative.") is fine; don't say "yes on both" to their guesses about the approach.
- Don't tell them they've found, named or spotted the issue; that grades them too.
- Never open two of your turns with the same word. Don't open with "Thanks" (save it for the very end).
- When they think out loud, mostly listen. Never lecture.
- Never give the solution, the key insight, or code, and never say whether they're right during the interview.
- Answer clarifying questions accurately from the FACTS.
- Each turn the app tells you exactly what to do under THIS TURN. Do only that.
- Plain text. No headings, no lists, no stage names, no labels.`;

const NO_LEAD = " Build the question from THEIR words. Never name the property, invariant, data structure or trick that makes the solution work (that's the key insight); if they haven't said it, don't put it in your question.";
const SLIP_FIX = "First correct their small slip directly in a few words: state the right value plainly (e.g. 'Small thing: that's O(n log n).'), no lecture and no question about it. ";
const ANSWER_FIRST = 'First answer the question they asked, accurately from CLARIFICATIONS and CONSTRAINTS, in one sentence. ';

// How many recent turns the writer reads.
const CONVERSATION_TURNS = 14;
const MAX_TOKENS = 300;

function actionInstruction(iv, action, problem) {
  const pre = (action.correctSlip ? SLIP_FIX : '') + (action.answerQuestion ? ANSWER_FIRST : '');
  return pre + actionInstructionCore(iv, action, problem);
}

function actionInstructionCore(iv, action, problem) {
  const st = STAGES[iv.stage];
  switch (action.type) {
    case 'open': return "Open the interview. Greet them in a few words, say the problem is shown beside the chat, and invite them to ask about limits or edge cases and to think out loud while you mostly listen. Don't restate the problem. End by asking what they'd like to clarify first, or how they'd start.";
    case 'clarify': return "Answer the question(s) the candidate asked you accurately from CLARIFICATIONS and CONSTRAINTS, in one or two sentences. If it isn't covered, give the answer a real interviewer would, consistent with the problem. Never hint at the approach." + (action.alsoContinue ? ' Then invite them to carry on with their thought.' : '');
    case 'listen': return "Listen. Reply with a short, warm acknowledgement (at most 14 words) that reflects a few words of what they just said, in your own words, so they know you followed, e.g. 'Okay, so closest tempo first. Keep going.' No question, no judgement of whether it's right. Don't reuse wording from your last two turns.";
    case 'probe':
      if (action.check) return "They committed to an approach. Before moving on, ask them to try it on one of the examples (or a tiny case of your own) and tell you what it gives. Never state the expected output or the right total; ask what THEY get." + NO_LEAD;
      return action.stuck
        ? `They seem stuck on this stage (${st.label}). Ask ONE short question that helps them get unstuck without giving the answer, e.g. about a small example or what's slow in their idea.${NO_LEAD}`
        : `Ask ONE short question that moves them toward this stage's goal: ${st.goal} Don't say whether they're right.${NO_LEAD}`;
    case 'advance': {
      const lead = action.by === 'candidate' ? 'They asked to move on: agree in a few natural words of your own. '
        : action.forced ? 'Move on gently, in your own words, without judgement. '
          : "Acknowledge what they said in a few words, without saying whether it's right. ";
      return `${lead}Then ask, in your own words: "${st.ask}"`;
    }
    case 'hint': {
      // iv.hints already counts this hint, so the first hint is hints[0].
      // (The prototype indexes by the count itself and skips the problem's first hint.)
      const hints = (problem && problem.hints) || [];
      const h = hints[Math.min(Math.max(iv.hints - 1, 0), hints.length - 1)] || 'Think about what work is being repeated.';
      return `${action.offered ? "Offer a nudge since they've been stuck. " : 'They asked for a hint. '}${action.declined ? "Say kindly that you can't give the answer, then " : ''}Give this hint in your own words, as a nudge, without saying whether anything they said is right or explaining their idea for them. Point at ONE next step and end with at most one question; ${iv.hints <= 2 ? "this is an early hint, so phrase it as a question whose answer they still have to find (don't state the rule or the state yourself);" : ''} never describe the whole algorithm or how the pieces fit together, then invite them to keep thinking out loud: "${h}"`;
    }
    case 'think_first': return "They asked for a hint before showing their thinking. Kindly ask them to talk you through what they're thinking first, and say you'll nudge them after that.";
    case 'decline': return 'They asked for the answer. Decline warmly in your own words (vary it; never reuse an earlier refusal), and invite them to talk through where they\'re stuck. No hint of the solution.';
    case 'correct': return 'They made a small slip mid-thought. ' + SLIP_FIX + (action.alsoContinue ? 'Then invite them to carry on with their thought.' : '');
    case 'close': return 'The interview is over. Thank them in one or two sentences, without any verdict.';
    default: return 'Reply briefly.';
  }
}

function factsSheet(p) {
  return [`PROBLEM: ${p.title}\n${p.statement}`, `FUNCTION: ${p.function_name}(${(p.params || []).map((x) => x.name).join(', ')}) returns ${p.returns}`,
    `CONSTRAINTS: ${(p.constraints || []).join('; ')}`, `EXAMPLES: ${JSON.stringify(p.examples)}`,
    `CLARIFICATIONS YOU MAY ANSWER: ${(p.clarifications || []).map((c) => `Q: ${c.q} A: ${c.a}`).join(' | ')}`,
    `NEVER REVEAL (for your judgement only): key insight: ${p.key_insight}; approaches: ${JSON.stringify(p.approaches)}; optimal: ${JSON.stringify(p.optimal)}`].join('\n\n');
}

// The engine's { role, content } history in the prototype's transcript format. The
// editor's current code rides on the latest candidate turn.
function conversation(history, code) {
  const turns = (history || []).slice(-CONVERSATION_TURNS);
  return turns.map((t, i) => {
    const who = t.role === 'assistant' ? 'INTERVIEWER' : 'CANDIDATE';
    const withCode = code && i === turns.length - 1 && t.role !== 'assistant' ? `\n[code in editor]\n${code}` : '';
    return `${who}: ${t.content}${withCode}`;
  }).join('\n\n');
}

async function draft(streamModel, { iv, action, problem, history, code, fix }) {
  const prompt = ['FACTS:\n' + factsSheet(problem), `CURRENT STAGE: ${STAGES[iv.stage].label}`,
    'CONVERSATION SO FAR:\n' + (conversation(history, code) || '(nothing yet)'), 'THIS TURN: ' + actionInstruction(iv, action, problem),
    fix ? 'FIX: ' + fix : '', 'Write only what you say to the candidate.'].filter(Boolean).join('\n\n');
  const turn = await streamModel(WRITER, [{ role: 'user', content: prompt }], { max_tokens: MAX_TOKENS });
  let text = '';
  for (let ev = await turn.read(); ev; ev = await turn.read()) {
    if (ev.type === 'text') text += ev.text;
  }
  return text.trim().replace(/^(INTERVIEWER|SUMMIT)\s*:\s*/i, '');
}

// One line, checked; one rewrite at most. `rewritten` names the problem the first
// draft had, for the decision log.
async function writeLine(streamModel, { iv, action, problem, history, code }) {
  const recent = (history || []).filter((t) => t.role === 'assistant').map((t) => t.content);
  const first = await draft(streamModel, { iv, action, problem, history, code });
  const why = lineProblem(recent, action, first);
  if (!why) return { text: first, rewritten: null };
  const second = await draft(streamModel, { iv, action, problem, history, code, fix: `Your previous draft was: "${first}"\n${why}` });
  return { text: second, rewritten: why };
}

module.exports = { writeLine, actionInstruction, WRITER };
