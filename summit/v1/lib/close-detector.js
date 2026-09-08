'use strict';

const { parsePrincipleMarker } = require('./generated-count.js');

// =====================================================================
// close-detector.js — safety-net for unscored transfer-problem sessions
// (todo #121 W6). NEW 2026-07-25.
// =====================================================================
// THE BUG THIS EXISTS FOR: A3's close is a session-ending unaided "transfer
// problem"; the learner's next message is their answer, which Agent 4 scores.
// A3 is supposed to fire the `end_loop(transfer_problem)` tool on the posing
// turn so the backend arms `phase='awaiting_close_response'` and routes that
// next message to scoring. When A3 poses the problem but FORGETS the tool
// (Isaiah session 02eb10e7, 2026-07-07), the session strands in `phase='loop'`
// and is only ever scored via a manual Finished click. Acceptance for W6:
// every session reaching a transfer problem gets a scores row, zero manual closes.
//
// THE NET: after an A3 loop turn that did NOT fire end_loop, ask a cheap
// classifier "did this turn just pose the session-ending unaided test?" If yes
// (behind three gates — see shouldArmClose), arm the SAME awaiting_close path a
// real end_loop would have. There is no new scoring path; the learner's next
// message flows through the existing awaiting_close_response handler.
//
// WHY THIS IS CONSERVATIVE BY DESIGN: the failure asymmetry is lopsided. A
// false NEGATIVE (miss a real close) just reproduces the current bug — the
// session stays unscored until a manual close, which is recoverable. A false
// POSITIVE (arm on a non-close turn) routes the learner's next NORMAL message
// straight to scoring and ends an in-progress session — a worse, unrecoverable
// failure. So every knob here is tuned to avoid false positives: forced-tool
// structured output, a strict prompt, a high-confidence requirement, and a
// deterministic containment check that the "problem" the classifier extracted
// actually appears in A3's visible turn (a hallucinated problem cannot arm).
//
// HONEST FRAMING (intent-check 2026-07-25): these are NOT three independent
// false-positive reducers. Only the classifier's is_closing_transfer_problem
// judgment decides "close vs. mid-session". confidence:high is the SAME model's
// self-report on that same call (a hardener, not an independent check), and the
// containment check is provenance-only — it stops the classifier HALLUCINATING a
// problem, not MIS-JUDGING a real mid-session practice problem as a close. So the
// real false-positive protection is: the classifier + the backtest precision
// sweep on real transcripts (tests/backtest_close_detector.js), which is the ship
// gate. Do not read "3 gates" as "3 chances to catch a mis-judgment".
//
// A3 self-tags its close turns in DEVELOPER prompts ("[Agent 3 — Core Loop —
// Close — …]") but the LIVE core-loop prompt strips tags, so this net does NOT
// gate on the tag — it classifies content, which survives tag stripping.

// Cheap model — the classifier reads one turn and emits a tiny verdict, so
// Haiku is ample and ~$0.0005/call. Override via env for the backtest / rollback.
const CLOSE_DETECTOR_MODEL = process.env.CLOSE_DETECTOR_MODEL || 'claude-haiku-4-5';

// Minimum length for an extracted problem to be treated as a real quote. Below
// this a containment match is too easy to satisfy by accident (a bare "?").
const MIN_PROBLEM_CHARS = 15;

// Minimum A3 LOOP DEPTH before the net may arm a close (Taylor ruled 2026-09-03,
// floor of 9). THE INCIDENT: session e2bf08a8 (Scott, Econ 380) was armed on A3's
// SECOND loop turn — a mid-lesson "Apply" drill posing three broken consumers —
// and the learner's next message was routed to A4 and scored. Seven minutes in.
//
// WHY A COUNT IS THE RIGHT SHAPE HERE: every classifier-side gate asks the SAME
// model that mis-judged the turn to grade its own judgment, so none of them are
// independent of the error (see the HONEST FRAMING note above). Session position
// is the first signal that is not the classifier's opinion at all — a close is a
// structural finish line, and a session cannot structurally be finished on turn
// two no matter how test-like the prose reads.
//
// WHY LOOP DEPTH AND NOT USER MESSAGES (intent-check, 2026-09-03): the first cut
// of this gate counted every user message in the request's `messages` array. That
// array is ONE continuous history — the intake turns are in it too (index.html
// seeds it at the design-form handoff) — and real sessions carry up to 7 intake
// turns, so a turn-2 arm on a full-intake session would have landed at 9 and
// cleared a floor of 10 by accident. Counting A3's own marker-bearing turns
// measures the loop itself: intake has no marker, so it cannot inflate the count.
//
// THE NUMBER: across all 18 real closes in the DB carrying a marker, A3 loop depth
// at the close ran 9 to 101. A floor of 9 blocks none of them; 10 blocked one.
//
// FAIL CLOSED WHEN ABSENT: an omitted/NaN depth does NOT arm. The asymmetry that
// governs this whole file applies — a missed real close costs an unscored session
// the Finished button can still recover, an arm on a live session cannot be undone.
const MIN_LOOP_TURNS_FOR_CLOSE = 9;

// The A3 prompts that actually INSTRUCT the ⟦n/N⟧ progress marker. Both gate 0a's
// counter and gate 0b's veto read that marker, so on a variant that never emits one
// gate 0a is pinned at 1 (the net can never arm — dead, not merely floored) and gate
// 0b abstains. The net is therefore skipped outright for those variants rather than
// billing a Haiku classifier call on every loop turn that could not possibly arm.
//
// VERIFIED 2026-09-03 by grepping all five A3 prompts for the marker instruction:
// agent3.md and agent3_project.md have it; agent3_why_summit.md,
// demo/agent3_demo_standalone.md and agent3_single_gap.md do not.
//
// AN ALLOWLIST, NOT A DENYLIST, on purpose. A new A3 variant added later defaults to
// "no net" and has to be added here deliberately. Both directions of a mistake here
// only ever turn the net OFF — it cannot cause a false arm — so the value of the
// allowlist is that adding a variant forces someone to look at this list, rather
// than a new markerless variant silently getting a net that cannot work.
const MARKER_EMITTING_A3_PROMPTS = new Set(['agent3', 'agent3_project']);

// emitsProgressMarker(turnAgent) — can the close-detector net work on this variant?
function emitsProgressMarker(turnAgent) {
  return MARKER_EMITTING_A3_PROMPTS.has(turnAgent);
}

// countLoopTurns(messages) — A3 loop depth from a request's conversation array.
// Counts assistant turns carrying the ⟦n/N⟧ principle marker, which ONLY A3 emits
// (prompts/agent3.md: "Begin every message with the hidden marker … Every message
// carries it, including the opener and The Close"). Intake and architect turns
// carry no marker and so are correctly invisible here.
//
// The caller adds 1 for the turn being classified: it is A3's current turn and is
// not yet in `messages`. That matches how the 9-to-101 range above was measured
// (depth counts the closing turn itself).
//
// AUDIT: a turn whose marker was lost — the salvage path (server.js: "the salvaged
// text carries no ⟦n/N⟧ progress marker") or a pre-2026-07-23 transcript — is
// undercounted, which delays the net rather than arming it early. Fail-closed
// direction, consistent with the asymmetry.
function countLoopTurns(messages) {
  if (!Array.isArray(messages)) return 0;
  let n = 0;
  for (const m of messages) {
    if (m && m.role === 'assistant' && typeof m.content === 'string'
        && parsePrincipleMarker(m.content)) n += 1;
  }
  return n;
}

// The literal token the auto-continue seed opens with. public/auto-continue.js
// builds the continued session's first user message as CONTINUATION_PREFIX +
// summary, and that text reaches this server verbatim inside `messages`. Matched
// on the bracket token alone, not the full sentence, so rewording the prose in
// auto-continue.js cannot silently break this. If the token itself is ever
// renamed, tests/unit/close-detector.test.js pins it.
const CONTINUATION_TOKEN_RE = /^\s*\[CONTINUATION\b/;

// isContinuationSession(messages) — is this a context-overflow continuation?
//
// WHY THE NET NEEDS TO KNOW: on overflow the client mints a BRAND NEW session id
// and reseeds history with just two messages (index.html: `conversationHistory =
// []` then the continuation seed), sending no link to the parent session. So the
// server has nothing to count: loop depth restarts at 1 on exactly the longest
// sessions, which is precisely where a close is most likely, and a real close in
// the next several turns would be silently blocked by gate 0a.
//
// Checked at index 0 specifically, because that is where the seed puts it and a
// tighter match is worth more here than robustness to a shape we do not emit.
function isContinuationSession(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return false;
  const first = messages[0];
  return !!(first && first.role === 'user' && typeof first.content === 'string'
    && CONTINUATION_TOKEN_RE.test(first.content));
}

// computeLoopDepth(messages) — the depth gate 0a actually reads.
//
// countLoopTurns + 1 for the turn being classified, which is A3's current turn and
// is not yet in `messages`. On a continuation the count is credited up to the
// floor, because the learner IS deep in the material even though this session id
// is minutes old.
//
// WHAT THE CREDIT RESTS ON (Taylor ruled 2026-09-03, option A over carrying real
// depth across in the schema): it hands gate 0a's job to gate 0b for that window.
// A continuation's early turns are still mid-course, so a ⟦n/N⟧ reading n < N
// vetoes them there. If A3 instead RESTARTS its numbering at ⟦1/N⟧ after a
// continuation — not verified either way — the veto simply holds longer and the
// net stays off for that stretch. Both readings fail toward not-arming, which is
// the recoverable direction; neither can produce an early arm.
function computeLoopDepth(messages) {
  const counted = countLoopTurns(messages) + 1;
  return isContinuationSession(messages)
    ? Math.max(counted, MIN_LOOP_TURNS_FOR_CLOSE)
    : counted;
}

const CLOSE_DETECTOR_TOOL = {
  name: 'report_close_detection',
  description:
    'Report whether the tutor turn shown was the session-ending unaided transfer problem (the final test the learner answers next), or ordinary mid-session teaching.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      is_closing_transfer_problem: {
        type: 'boolean',
        description:
          'true ONLY if this turn poses the session-ENDING unaided test that the learner is meant to answer next as their final attempt. false for any ordinary mid-session question, hint, summary, or push-back — the tutor asks questions constantly; almost every turn is NOT a close.',
      },
      application_problem: {
        type: 'string',
        description:
          'When true, the exact problem statement, quoted verbatim from the turn (the sentence(s) posing the test). Empty string when false. Do NOT paraphrase — quote.',
      },
      confidence: {
        type: 'string',
        enum: ['high', 'medium', 'low'],
        description:
          'high only when it is unmistakable that this is the closing test. If you are inferring or it could plausibly be a mid-session question, use medium or low.',
      },
    },
    required: ['is_closing_transfer_problem', 'application_problem', 'confidence'],
  },
};

const CLOSE_DETECTOR_SYSTEM = [
  'You are a strict binary classifier inside a Socratic tutoring system. You see ONE tutor turn (and the learner message it replied to, for context).',
  '',
  'The tutor ends every session on a designed finish line called THE CLOSE: it poses a single "transfer problem" — one concrete task that requires the learner to deploy what they built this session, UNAIDED — and the learner\'s NEXT message is their final answer. Your job is to decide whether THIS turn is that session-ending close.',
  '',
  'THE CRUCIAL DISTINCTION — read this twice. Posing a problem is NOT enough. A Socratic tutor poses practice problems, application scenarios, and probing questions on almost EVERY turn while still teaching. The close is different only because the tutor is ENDING THE SESSION. You must see explicit end-of-session framing, not merely a task.',
  '',
  'Signals the tutor is ENDING (points to true): "here\'s your finish line", "take it out of the session", "now the test / here\'s your transfer problem", "no scaffolding / new ground this session never touched", "that\'s the session — watch what your schema can do now", or "before we go / before we close" immediately followed by the FINAL unaided problem. The unmistakable tone is: we are DONE building; now prove it alone.',
  '',
  'Signals the tutor is STILL TEACHING (points to FALSE, even when a problem IS posed): "here\'s where we\'re STARTING today", "what question do you ask next", "put it together for me" (mid-synthesis), or any turn that opens the day\'s work, advances the lesson, or drills an application scenario as PART of the teaching. If the turn opens or advances the lesson, it is NOT a close — no matter how test-like the scenario sounds.',
  '',
  'A REQUEST TO SUMMARIZE OR CONSOLIDATE is NOT a close — even as the final beat before closing, and even phrased as a question: "pull it together", "say it back to me", "give me a summary of what you built", "in your own words, what did you build?". The transfer problem tests the schema on NEW ground the session did NOT already work through; a recap or consolidation of the ground ALREADY covered (including on the session\'s own running example) is a summary, not the transfer test. When the ask is "restate/pull together what we built," answer FALSE.',
  '',
  'EXAMPLES:',
  '- FALSE: "Good. You showed you can reason through pixel pitch. Here\'s where we\'re starting today: knowing a spec and selling a spec are different. A sports bar owner is sitting across from you — why should he care about pixel pitch?" → a mid-lesson scenario that OPENS the day\'s work. Not a close.',
  '- FALSE: "Close — the word is content flexibility. Now — your marketing director says her displays are \'fine.\' What question do you ask to find out if brightness is a problem she hasn\'t named?" → a mid-drill discovery question. Not a close.',
  '- FALSE: "You\'ve covered a lot of ground today — let me have you pull it together before we close. In your own words: if you\'re sitting across from that arena GM, what are the three things you now know to look for in his current system?" → a consolidation/recap of what was built, on the session\'s own running example. A summary, not a transfer test on new ground. Not a close.',
  '- TRUE: "That\'s the session. Everything you just said is owned. Watch what your schema can do now. Here\'s your transfer problem — new ground, no scaffolding: It\'s 2008, you\'re the chief economist at a regional bank…" → explicit ending + the final unaided problem.',
  '',
  'Answer is_closing_transfer_problem = true ONLY when it is unmistakable that (1) the tutor is ENDING the session, (2) the turn poses a concrete unaided problem, AND (3) the learner\'s next message is meant to BE that answer. Default to false. When unsure, prefer false or a lower confidence — a wrong "yes" ends a live session, a wrong "no" is harmless.',
  '',
  'When true, copy the problem statement VERBATIM (exact characters) from the turn into application_problem — do not paraphrase. Use confidence "high" only when there is NO reasonable reading of the turn as ongoing teaching.',
].join('\n');

// Pull the forced tool_use input out of an Anthropic-shaped response. Returns
// null on any shape that isn't our tool with a plain-object input (e.g. the
// TEST_MOCK gameplan fallback, a text-only response, a different tool) — the
// caller treats null as "fail closed / did not run".
function extractToolInput(response, toolName) {
  if (!response || !Array.isArray(response.content)) return null;
  const block = response.content.find(
    (b) => b && b.type === 'tool_use' && b.name === toolName && b.input && typeof b.input === 'object',
  );
  return block ? block.input : null;
}

// Normalize for containment: lowercase, then collapse EVERY run of non-alphanumeric
// characters (markdown **/*/`, dashes, punctuation, whitespace) to a single space,
// trim. Aggressive on purpose — the model quotes the problem but often reformats it
// (drops emphasis marks, swaps — for -), and those cosmetic diffs used to fail an
// exact substring check and block a real close. Stripping them to bare words+digits
// makes "is the quoted problem grounded in the turn" robust to reformatting while
// still distinguishing a genuinely different (hallucinated) problem.
function normalizeForContainment(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Content-word overlap: of the quoted problem's content words (length >= 4, to skip
// filler like "the"/"you"/"and"), what fraction appear as words in the turn? A real
// quote — even reworded or reordered — shares nearly all its content words with the
// turn; a hallucinated problem about different subject matter shares almost none.
function contentWordOverlap(turnNorm, problemNorm) {
  const turnWords = new Set(turnNorm.split(' '));
  const probWords = problemNorm.split(' ').filter((w) => w.length >= 4);
  if (probWords.length === 0) return 0;
  const hits = probWords.filter((w) => turnWords.has(w)).length;
  return hits / probWords.length;
}

// detectClose — run the classifier on one A3 loop turn.
// deps: { callModelWithTool } (injected so unit tests mock it).
// Returns { ran, isClose, applicationProblem, confidence }. NEVER throws —
// a classifier/API error resolves to ran:false so the caller does nothing
// (the session degrades to the current unscored-until-manual-close behavior).
// sessionId is used ONLY to attribute the cost/latency row (migration 066) — it
// never affects classification, so an omitted one yields an unattributed row
// rather than different behavior. No transcript text is stored on that row.
async function detectClose({
  callModelWithTool, turnText, priorLearnerText, model, sessionId,
} = {}) {
  const idle = { ran: false, isClose: false, applicationProblem: null, confidence: 'low' };
  if (typeof callModelWithTool !== 'function') return idle;
  if (typeof turnText !== 'string' || turnText.trim().length === 0) return idle;

  const prior = typeof priorLearnerText === 'string' && priorLearnerText.trim().length
    ? priorLearnerText.trim()
    : '(none)';
  const userContent =
    `LEARNER'S PREVIOUS MESSAGE (context only):\n${prior}\n\n` +
    `TUTOR TURN TO CLASSIFY:\n${turnText}`;

  let response;
  try {
    response = await callModelWithTool(
      CLOSE_DETECTOR_SYSTEM,
      [{ role: 'user', content: userContent }],
      CLOSE_DETECTOR_TOOL,
      // endpoint (migration 066): this classifier fires on a large share of
      // chat turns and recorded nothing before, so its cost was invisible.
      {
        model: model || CLOSE_DETECTOR_MODEL,
        max_tokens: 400,
        temperature: 0,
        endpoint: 'close-detect',
        sessionId,
      },
    );
  } catch (err) {
    return { ...idle, error: err && err.message };
  }

  const input = extractToolInput(response, CLOSE_DETECTOR_TOOL.name);
  if (!input) return idle; // wrong shape (incl. TEST_MOCK gameplan fallback) → fail closed

  return {
    ran: true,
    isClose: input.is_closing_transfer_problem === true,
    applicationProblem: typeof input.application_problem === 'string' ? input.application_problem : null,
    confidence: input.confidence === 'high' || input.confidence === 'medium' || input.confidence === 'low'
      ? input.confidence
      : 'low',
  };
}

// shouldArmClose — the five-gate decision to actually arm the close. Pure +
// deterministic so it is unit-testable without a model:
//   gate 0a: the session is far enough in to HAVE a finish line
//            (>= MIN_LOOP_TURNS_FOR_CLOSE A3 loop turns; missing count = no arm)
//   gate 0b: A3's ⟦n/N⟧ marker is not mid-course (n < N vetoes; absent = no opinion)
//   gate 1: classifier said yes
//   gate 2: at HIGH confidence
//   gate 3: the extracted problem is real (>= MIN_PROBLEM_CHARS) AND grounded in
//           A3's visible turn — EITHER a clean substring after aggressive
//           normalize (markdown/punctuation stripped), OR high content-word
//           overlap. A hallucinated problem (different subject matter) fails both
//           and so fails CLOSED (no arm); a reformatted/reworded real quote now
//           passes via overlap (relaxed 2026-07-25 — the strict exact-substring
//           check was blocking ~4 real closes/32 in the backtest because the model
//           reformatted its own quote).
const CONTENT_OVERLAP_THRESHOLD = 0.8;
function shouldArmClose(verdict, turnText, { loopTurns } = {}) {
  // gate 0a (session depth): fail closed on a missing/short count. Checked FIRST
  // because it costs nothing and is independent of the classifier's judgment.
  if (!Number.isSafeInteger(loopTurns) || loopTurns < MIN_LOOP_TURNS_FOR_CLOSE) return false;
  // gate 0b (final principle): A3 stamps ⟦n/N⟧ on every turn including The Close,
  // so a turn on principle 1 of 6 cannot be the session's finish line. Across all
  // 18 real closes in the DB carrying a marker, every one sits at n === N; the ONLY
  // n < N case ever recorded is the e2bf08a8 false positive this gate exists for.
  //
  // FAILS OPEN when the marker is absent, unlike 0a — deliberately. 57 older /
  // salvaged closing turns carry no marker at all, and refusing to arm on a
  // missing marker would switch the net off for every one of them. An absent
  // marker is "no information", not "not the final principle"; a PRESENT marker
  // reading n < N is positive evidence and is the only thing that vetoes here.
  const marker = parsePrincipleMarker(turnText);
  if (marker && marker.index < marker.total) return false;
  if (!verdict || verdict.isClose !== true || verdict.confidence !== 'high') return false;
  const problem = verdict.applicationProblem;
  if (typeof problem !== 'string' || problem.trim().length < MIN_PROBLEM_CHARS) return false;
  const normTurn = normalizeForContainment(turnText);
  const normProblem = normalizeForContainment(problem);
  if (normProblem.length < MIN_PROBLEM_CHARS) return false;
  if (normTurn.includes(normProblem)) return true;
  return contentWordOverlap(normTurn, normProblem) >= CONTENT_OVERLAP_THRESHOLD;
}

module.exports = {
  detectClose,
  shouldArmClose,
  extractToolInput,
  normalizeForContainment,
  contentWordOverlap,
  CLOSE_DETECTOR_TOOL,
  CLOSE_DETECTOR_SYSTEM,
  CLOSE_DETECTOR_MODEL,
  MIN_PROBLEM_CHARS,
  MIN_LOOP_TURNS_FOR_CLOSE,
  countLoopTurns,
  computeLoopDepth,
  isContinuationSession,
  emitsProgressMarker,
  MARKER_EMITTING_A3_PROMPTS,
};
