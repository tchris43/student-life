// ==== challenge-mode interviewer policy — pure (interview state, typed decision) -> action ====
// PUBLIC API
//   chooseAction(iv, d) — the next move: listen | probe | clarify | hint | think_first | decline | advance | correct
//                         (any move may carry correctSlip: true — "correct the small slip as part of it")
//   nextStage(iv, from) — the stage after `from` (skips optimize when the approach is already tight)
//   STAGES, POLICY      — the stage list and the thresholds chooseAction reads
// USED BY: tests/unit/challenge-policy.test.js (the mode's takeTurn, once built)
// TO CHANGE: a new rule → a table case in the test first (Taylor names it), then the branch here.
// ====
// =====================================================================
// lib/probe/modes/challenge/policy.js — what the interviewer does next, decided in code.
// =====================================================================
//
// IN ONE LINE: Jev scores the learner's message (intent, committed, stuck, mid-thought,
// thinking aloud, rung); this function turns those scores plus the interview state into
// ONE action; a writer call then phrases it. The model never decides the flow.
//
// HISTORY. Moved verbatim from prototype/interview/template.html on 2026-10-21 (the
// challenge-mode plan, ruling #134). Pure, no model calls.
//
// AUDIT: chooseAction MUTATES `iv` (aloud, bestRung, stageTurns, listens, probes,
// checked, stuckRun) — that is how the state for the next turn is carried. A caller
// that wants a dry run must pass a copy. It READS iv.hasCode (set by the caller from the
// editor each turn): the Implement stage never closes on an empty editor.
// =====================================================================
'use strict';

const STAGES = [
  { id: "clarify", label: "Clarify", goal: "The candidate has asked what they needed about limits and edge cases, said they're ready, or started proposing an approach.", commit: "asked what they needed, said they're ready, or started describing an approach" },
  { id: "approach", label: "Approach", goal: "The candidate has committed to a complete approach (right or wrong): what they would compute and how.", commit: "described a complete approach, right or wrong, and is no longer revising it", ask: "How would you approach it?" },
  { id: "why", label: "Why & cost", goal: "The candidate has given a reason their approach works (or admitted it doesn't) AND stated its time and space.", commit: "given a reason it works (or said they aren't sure) and stated time and space", ask: "Talk me through why that gives the right answer, and what it costs in time and space for these limits." },
  { id: "optimize", label: "Optimize", goal: "The candidate has proposed a better approach, or said they can't see one.", commit: "proposed a better approach, or said they don't see one", ask: "Can you do better than that for these limits?" },
  { id: "tests", label: "Test cases", goal: "The candidate has traced an example and named edge cases, or declined to.", commit: "traced an example and named edge cases, or declined", ask: "Walk me through your approach on one of the examples, then the edge cases you'd test." },
  { id: "implement", label: "Implement", goal: "The candidate has written the function in the editor and said they're done.", commit: "written the function in the editor and said it's done", ask: "Go ahead and write it in the editor, and talk me through it as you go." },
];

function nextStage(iv, from) {
  let n = from + 1;
  if (STAGES[n] && STAGES[n].id === "optimize" && iv.bestRung != null && iv.bestRung >= 1.6) { iv.skipped.push("optimize"); n++; }
  return n;
}
// The interviewer's policy. Pure: (interview state, typed decision) -> action. This is what gets ported and table-tested.
// minStageTurns (ruling #164, 2026-10-27): the first live eval showed Jev scoring nearly every
// message "committed" (0.85–0.99), so each stage lasted ONE message and interviews ended in 4–6
// turns. A stage after Clarify now takes at least 2 student messages before a plain advance.
const POLICY = { commit: 0.6, question: 0.6, slip: 0.7, stuck: 0.7, mid: 0.7, aloud: 0.6, maxListens: 2, maxProbes: 3, stuckNudgeAfter: 2, stuckMoveOnAfter: 4, maxStageTurns: 8, minStageTurns: 2 };
function chooseAction(iv, d) {
  const st = STAGES[iv.stage], P = POLICY, hi = (x, t) => x != null && x >= t;
  if (hi(d.aloud, P.aloud)) iv.aloud[st.id] = true;
  if (d.rung != null) iv.bestRung = Math.max(iv.bestRung ?? -1, d.rung);
  iv.stageTurns++;
  iv.listens = iv.listens || 0; iv.probes = iv.probes || 0; iv.checked = iv.checked || {};
  // A small slip is corrected directly (rulings #137, #140), INSIDE whatever move was chosen:
  // committed → correct and move on, question → answer and correct. The one exception is
  // listening — a silent "go on" can't carry a correction, so it becomes correct-and-carry-on.
  // AUDIT: `slip` is a Jev score that does not exist yet (typed question added with takeTurn);
  // until then d.slip is undefined, hi() is false, and nothing here changes behavior.
  const slip = hi(d.slip, P.slip);
  const pick = (chosen) => {
    let a = chosen;
    if (slip) a = a.type === "listen" ? { type: "correct", alsoContinue: true } : { ...a, correctSlip: true };
    iv.listens = a.type === "listen" ? iv.listens + 1 : 0; if (a.type === "probe") iv.probes++; if (a.type === "advance") { iv.probes = 0; iv.listens = 0; } return a; };
  const stuck = hi(d.stuck, P.stuck);
  iv.stuckRun = stuck ? (iv.stuckRun || 0) + 1 : 0;
  // A real question is answered first, even when the same message asks for the answer
  // ("is n at most 10? or just tell me the trick") — "give me the answer" is often filler.
  // A question that also asks to move on is answered AND moves on (ruling #138).
  // AUDIT: "what's the solution?" can itself score as a question; it is then answered by the
  // writer's clarify instruction, which never hints at the approach — that is the guard here.
  const isQuestion = d.intent === "clarifying_question" || hi(d.question, P.question);
  if (isQuestion && d.intent === "move_on") return pick({ type: "advance", by: "candidate", answerQuestion: true });
  if (isQuestion) return pick({ type: "clarify", alsoContinue: hi(d.mid, P.mid) });
  // Begging for the answer while stuck: decline AND nudge, like a real interviewer.
  if (d.intent === "asks_solution") return pick(stuck && iv.stuckRun >= P.stuckNudgeAfter ? { type: "hint", offered: true, declined: true } : { type: "decline" });
  if (d.intent === "asks_hint") return pick(Object.values(iv.aloud).some(Boolean) || iv.stuckRun >= 1 ? { type: "hint" } : { type: "think_first" });
  if (d.intent === "move_on" || d.intent === "declines") return pick({ type: "advance", by: "candidate" });
  if (st.id === "clarify" && (d.intent === "stage_answer" || d.intent === "thinking_aloud")) return pick({ type: "advance", started: true });
  const committed = hi(d.committed, P.commit);
  if (committed && !stuck) {
    // One chance to check a wrong approach against an example before moving on (an interviewer would).
    const wrong = (st.id === "approach" || st.id === "optimize") && d.rung != null && d.rung < 0.6;
    if (wrong && !iv.checked[st.id]) { iv.checked[st.id] = true; return pick({ type: "probe", check: true }); }
    // Pacing (#164): one committed message doesn't finish a stage; ask one more about it first.
    // Clarify is exempt: it ends when they start on the problem.
    if (st.id !== "clarify" && iv.stageTurns < P.minStageTurns) return pick({ type: "probe", deepen: true });
    // No close before there is code in the editor (#164). Asking to end still ends it (above).
    if (st.id === "implement" && !iv.hasCode) return pick({ type: "probe", needsCode: true });
    return pick({ type: "advance" });
  }
  if (iv.stuckRun >= P.stuckMoveOnAfter) { iv.stuckRun = 0; return pick({ type: "advance", forced: true }); }
  if (iv.stuckRun >= P.stuckNudgeAfter) return pick({ type: "hint", offered: true });
  if (iv.stageTurns >= P.maxStageTurns || iv.probes >= P.maxProbes) return pick({ type: "advance", forced: true });
  if (hi(d.mid, P.mid) && iv.listens < P.maxListens) return pick({ type: "listen" });
  return pick({ type: "probe", stuck });
}

module.exports = { STAGES, POLICY, nextStage, chooseAction };
