// ── Misconception cards — the learner's belief + where it bites ─────────────
//
// A card is two halves with two different owners:
//   • THE BELIEF is the Scorer's, verbatim. It is per-learner and unanticipatable
//     ("you move the left pointer up by one"), and nothing here rewrites it.
//   • THE PROBLEM is human-authored (lib/misconception-catalog.js). The model
//     never invents one; it CHOOSES from the closed set authored for that
//     principle and writes one sentence connecting this learner's belief to it.
//
// The split is deliberate. Fabricating a problem is the failure a learner would
// notice and never forgive; mis-choosing among three real problems on the right
// principle costs them twenty minutes on something adjacent. So the model is only
// ever allowed to make the second kind of mistake.
//
// NO-MATCH IS A REAL OUTCOME. When the belief does not correspond to any authored
// problem, the matcher says so and the card ships belief-only. Forcing the nearest
// bucket is the label-fishing failure already logged against the Gap-Finder
// (agent_feedback, 2026-08-12/13) — the model reaches for a supplied label instead
// of reading what the learner said. A rising no-match rate is the signal that the
// catalog needs a new entry, which is how the catalog is meant to grow.
//
// FAIL-SOFT THROUGHOUT. Every failure — no catalog, model error, an invented
// problem id, a missing belief — degrades to belief-only or to no card. This runs
// AFTER the reports are persisted, so nothing in here can cost a learner their
// report. See lib/probe-v2.js: the scoring path throws; this must not.

const { lookupProblems } = require('./misconception-catalog');
// The SAME shortener the session rail uses (group A, 2026-08-26). Imported rather
// than reimplemented so the report and the rail can never disagree about what a
// concept is called. probe-spine.js has no requires of its own, so this cannot cycle.
const { conceptName } = require('./probe-spine');

// The closed set for decline_reason. Kept beside the tool that declares it so the
// two cannot drift; a value outside it is dropped rather than shown to a learner.
const DECLINE_REASONS = new Set(['had_it', 'answer_only', 'never_reached']);

// Cap on the model's one sentence. Not cosmetic: an unbounded "connection" turns
// into an explanation, and the probe's whole posture is that it never explains.
const MAX_CONNECTION_CHARS = 300;
// The correction is allowed more room than the connection, but not much: past a
// few sentences it stops being a correction and becomes the lesson the learner
// was supposed to build.
// Capped so the note pane never needs a scrollbar: the report is a dashboard, and
// a correction that runs past the panel is one the learner has to chase. Nine
// clamped lines at 14px is roughly this many characters (Taylor, 2026-08-20).
// Raised back to 1200 (Taylor, 2026-08-20: "I don't actually want to cap the
// explanation so short. Maybe we let it go longer but collapse?"). The report shows
// six lines and a control for the rest, so length is a reading decision rather than
// a layout constraint.
const MAX_EXPLANATION_CHARS = 1200;

// Cutting a correction mid-word is worse than a shorter one: the first live run
// ended cards on "...you can't w" and "...a memo table i". Trim back to the last
// sentence that fits; if none does, to the last whole word.
function trimClean(text, max) {
  const t = String(text || '').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (lastStop > max * 0.5) return cut.slice(0, lastStop + 1);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut) + '…';
}

const PICK_PROBLEM_TOOL = {
  name: 'explain_misconception',
  description:
    "Correct the learner's stated belief, and route them to a problem that will expose it if one "
    + 'is supplied. The correction is REQUIRED and never depends on whether a problem fits.',
  input_schema: {
    type: 'object',
    properties: {
      // ORDER MATTERS: the explanation is declared first because it is the job.
      // In the first live run (2026-08-17) every explanation came back empty —
      // the model read "empty string when problem_id is empty" on the connection
      // field and generalised it to the correction too, so a card with no
      // matching problem silently lost the only part the learner asked for.
      belief_short: {
        type: 'string',
        // Few-shot with contrastive pairs (prompt_engineering_source.md §2). The
        // rule "no grader vocabulary" was already STATED and ignored — the first
        // run produced "General rule replaced by manual case enumeration" — so
        // more prose is the one technique known not to work here. Examples are.
        description: [
          'A HEADLINE the learner recognises as their own thinking, at most 9 words.',
          'Say what they think IS TRUE, in the plainest words available — not a description of',
          "their behaviour, and not a grader's phrasing. Use the everyday word over the technical",
          'one wherever both work.',
          'Good: "You count base cases one size at a time" / "One index is enough to key the memo"',
          '  / "Exponential means dynamic programming applies"',
          'Bad: "General rule replaced by manual case enumeration" (describes behaviour)',
          '  / "Insufficient state representation in memoisation" (grader vocabulary)',
        ].join(' '),
      },
      belief_restated: {
        type: 'string',
        description: [
          'ONE plain sentence, addressed to the learner as "You said...", stating the belief they',
          'hold. This REPLACES the scorer note in the report, which is written for a grader and',
          'reads like a grade ("produced cold with minimal elaboration"). Say what they believe,',
          'not how well they did. No hedging, no scoring vocabulary.',
          'Write it the way you would say it to them out loud. Short. If it needs two clauses',
          'joined by "instead of" or "rather than", it is too long.',
        ].join(' '),
      },
      explanation: {
        type: 'string',
        description:
          'REQUIRED, ALWAYS. Never empty, and never conditional on problem_id. 2-4 sentences '
          + "correcting THIS learner's stated belief: quote what they said, name why that specific "
          + 'claim fails, and give the smallest concrete case where it breaks. Do NOT lecture the '
          + 'topic and do NOT restate the syllabus — a correction aimed at a belief the learner '
          + 'does not hold is worse than silence.',
      },
      quote: {
        type: 'string',
        // The report marks this sentence inside the transcript with a highlighter
        // and scrolls to it. A paraphrase would not be findable in the bubble, so
        // it must be COPIED, not written.
        description: [
          "The learner's OWN words that show this belief, copied VERBATIM from the numbered",
          'turns below - a contiguous run of their sentence, not a paraphrase and not your',
          'summary. It is highlighted inside their transcript, so an approximation cannot be',
          'found and will not render. Empty string only if no single turn shows the belief.',
        ].join(' '),
      },
      quote_turn: {
        type: 'string',
        description:
          'The id of the turn the quote came from, copied exactly from the [id] marker on that '
          + 'turn. Empty string when quote is empty.',
      },
      problem_id: {
        type: 'string',
        description:
          'The id of a problem from the supplied list that will expose this belief, copied exactly. '
          + 'Empty string when the list is empty or when nothing in it discriminates on this belief. '
          + 'Never name a problem that is not in the list.',
      },
      connection: {
        type: 'string',
        description:
          'ONE sentence, addressed to the learner, naming what will go wrong for them ON THAT '
          + 'PROBLEM because of the belief they stated. It hints at nothing and gives no answer — '
          + 'they find out by attempting it. Empty string when problem_id is empty.',
      },
      no_misconception: {
        type: 'boolean',
        // THE NULL EXIT. Without it this tool cannot say "nothing is wrong here":
        // every other field is required, so a matcher handed a gap the scorer
        // described as CORRECT ("Correct answer produced but only after the Prober
        // scaffolded the argument") has no move except to INVENT a belief. That is
        // what shipped in session probe-v2-49667e77. looksLikeAbsence() is the other
        // defense and it has been widened twice (2026-08-17, 2026-08-19) without
        // catching this shape - a closed keyword list cannot enumerate the Scorer's
        // phrasings, so the model needs a way to decline for itself.
        description: [
          'TRUE when the scorer note does not describe a WRONG BELIEF the learner asserted.',
          'Set it when the note says the answer was correct, when it records something the',
          'learner never produced or never reached, or when their words are correct FOR THE',
          'QUESTION THEY WERE ASKED. When true, leave every other field empty - the card is',
          'dropped and the principle is reported as a gap instead.',
          'Declining is a CORRECT and expected outcome, not a failure to find something.',
          'A correction aimed at a belief the learner does not hold is worse than silence.',
        ].join(' '),
      },
      // WHICH decline this is (Taylor, 2026-08-26). `no_misconception` is ONE
      // boolean covering THREE cases the description above lists, and the report
      // showed all three with one word. Taylor, reading his own report: "I would
      // rather know if it is because it was not probed or because I was correct."
      // The model already works the reason out - it is walked through all three in
      // buildMatcherPrompt - there was simply nowhere to write it. So this is
      // STRUCTURED OUTPUT (prompt_engineering_source.md section 8), an enum, NOT
      // more prose telling it to explain itself. The few-shot half was already
      // written: the three DECLINE examples below each named their own reason and
      // are now tagged with it rather than rewritten.
      //
      // THREE buckets, not two - Taylor ruled 2026-08-26. Two would force the mixed
      // rows ("Correct O(log n) stated. Halving derivation not produced.") into
      // had_it and rebuild the over-credit problem one level down. Three of the four
      // rows on session probe-v2-6fc4ccd3 are that middle case.
      //
      // AUDIT: deliberately NOT in `required`. A missing or unrecognised reason
      // falls back to the bare "no wrong belief" the report shipped on 2026-08-26,
      // so the worst case is today's behaviour rather than a wrong word in front of
      // a learner. Never add this to required without re-reading that.
      decline_reason: {
        type: 'string',
        enum: ['had_it', 'answer_only', 'never_reached'],
        description: [
          'ONLY when no_misconception is true; empty otherwise. WHICH of the three declines',
          'this is. The report shows the learner this, so read it off the scorer note rather',
          'than guessing:',
          'had_it - the note says they got it right.',
          'answer_only - they produced the answer or named the thing, but not the reasoning',
          'underneath it.',
          'never_reached - the note records something they never produced, or never got to',
          'at all.',
        ].join(' '),
      },
    },
    required: ['no_misconception', 'belief_short', 'explanation', 'belief_restated', 'quote', 'quote_turn', 'problem_id', 'connection'],
  },
};

function buildMatcherPrompt() {
  return [
    "You do THREE things with a learner's stated misconception. None is optional.",
    '',
    'FIRST, decide whether there IS a misconception. A misconception is something the learner',
    'ASSERTED that is FALSE. Not a weakness, not a silence, not a thing they never got to.',
    'If you cannot point to words of theirs that are wrong, set no_misconception TRUE, leave',
    'every other field empty, and stop. Declining is a correct answer; inventing a belief to',
    'fill the required fields is the failure.',
    'When you decline, ALSO set decline_reason to which of the three it is - the learner is',
    'shown that word, so it has to come off the note in front of you.',
    '',
    'The scorer note is your evidence, and it often describes NO misconception. Judge it',
    'against these, which are real notes:',
    '',
    '  Tell them apart with ONE question: what does the note say they DID?',
    '  A note recording a blank does not reach you - those are screened out before this',
    '  call - so if the note names ANYTHING they produced, never_reached is wrong.',
    '',
    '  DECLINE (had_it) - "Correctly identified 3 variables suffice and gave the',
    '    bounded-lookback reason." The answer, AND the reasoning under it.',
    '  DECLINE (had_it) - "Correct answer produced but only after the Prober scaffolded',
    '    the argument." It says the answer was CORRECT. Slow is not wrong.',
    '  DECLINE (answer_only) - "Correct direction logic and correct O(log n) runtime',
    '    stated. Halving derivation not produced." The answer, without the reasoning',
    '    under it. Note the shape - something correct, then something missing. That is',
    '    answer_only. It is NOT never_reached: they produced the answer.',
    '  DECLINE (answer_only) - "Recurrence produced implicitly but never written',
    '    formally." Produced counts, even when it is implicit.',
    '  DECLINE (never_reached) - "Did not engage with the closing problem." Nothing of',
    '    theirs about this principle exists to judge. If you can quote something they',
    '    produced about it, this is not the bucket.',
    '',
    '  CARD - "Named the symptom (same work over and over) but not the structural property."',
    '    They asserted a trigger for DP, and that trigger is wrong.',
    '  CARD - "Failed to transfer: claimed O(1) space for a 2D grid." They ASSERTED something',
    '    about the new problem and it is false.',
    '',
    'The last two pairs are the whole test: DID NOT PRODUCE IT on the new problem declines;',
    'SAID SOMETHING FALSE about it cards. Check the question above each turn before deciding -',
    'an answer that is correct for the question asked is never a misconception.',
    '',
    '0. NAME IT, then RESTATE IT. belief_short is a headline of at most 8 words naming the wrong',
    '   idea ("Base case counts 0, not 1") — it is what the learner reads first, and ten of them',
    '   have to be tellable apart at a glance. belief_restated is the sentence underneath.',
    '   One plain sentence, second person, of what the learner believes: "You said the',
    '   empty case counts 0 ways." The report shows THIS, not the scorer note you were handed —',
    '   that note is written for a grader and reads like a grade. Say the belief, not the grade.',
    '',
    '1. EXPLAIN. Correct the belief they actually stated. Quote their words, say why that specific',
    '   claim fails, and give the smallest concrete case where it breaks. Two to four sentences.',
    '   You write this EVERY time — whether or not a problem fits, whether or not the list below',
    '   has anything in it. An empty explanation is a failed response.',
    '   Never lecture the topic at large: if you are explaining the principle rather than their',
    '   sentence, stop. Correcting a belief the learner does not hold is worse than saying nothing.',
    '',
    '2. ROUTE, if you can. From the CLOSED LIST below, choose at most one problem that will expose',
    '   this belief, by its exact id. Each carries a "discriminates" note naming the wrong belief it',
    '   punishes. The list may be EMPTY — that is normal, and it changes nothing about step 1.',
    '   If nothing in the list punishes THIS belief, return an empty problem_id. Saying "none" is',
    '   correct and expected; forcing the closest match is a failure, not a save. Never invent an id.',
    '   The connection sentence says what will go wrong for them on that problem because of what',
    '   they believe — it never states the approach, never gives the answer, and never teaches.',
  ].join('\n');
}

function buildMatcherInput(gap, problems, learnerTurns) {
  const list = problems
    .map((p) => `- id: ${p.id}\n  title: ${p.title}\n  discriminates: ${p.discriminates}`)
    .join('\n');
  // The learner's own turns, so the quote can be copied rather than invented.
  // Capped: a long scan would otherwise dominate the call. Each turn is preceded
  // by the question it answered, UNLABELLED, so the answer is read in the context
  // it was given in. Only the LEARNER line carries an [id] and is quotable.
  const turns = (learnerTurns || [])
    .slice(0, 40)
    .map((t) => (t.asked
      ? `asked: "${String(t.asked).slice(0, 300)}"
[${t.id}] LEARNER: ${String(t.content).slice(0, 600)}`
      : `[${t.id}] LEARNER: ${String(t.content).slice(0, 600)}`))
    .join('\n');
  return [
    `PRINCIPLE: ${gap.name || gap.principle_id}`,
    '',
    "THE LEARNER'S BELIEF, as the scorer read it:",
    gap.blurb,
    '',
    'THE CLOSED LIST OF PROBLEMS:',
    list || '(none authored for this principle — return an empty problem_id)',
    '',
    "THE LEARNER'S OWN TURNS. Each is preceded by the question it answered, for context",
    'only - an answer that is CORRECT for the question asked is not a misconception, and',
    'gets no card. Copy the quote from ONE of the [id] LEARNER lines, verbatim, with its',
    '[id]. Never quote an "asked:" line - it has no [id] and will not render.',
    turns || '(no learner turns supplied — return an empty quote)',
  ].join('\n');
}

// A gap only becomes a card when the scorer described something the learner
// ASSERTED. A gap that records an absence ("no production", "could not name it")
// is not a misconception — a learner cannot hold a wrong belief about material
// they were never taught (Taylor, 2026-08-17) — and it gets no card at all.
// This is a cheap textual screen, deliberately conservative: it only rejects the
// phrases the Scorer actually uses for a blank.
// Widened 2026-08-17 after the first live run (session probe-v2-f67dd65b): the
// Scorer's most common way of recording a blank is to quote the learner saying
// so — "Clear gap. 'I am not sure.'" — which the original list sailed past, and
// the card layer then asked the matcher to find a problem for an absence.
const ABSENCE_MARKERS = [
  'no production',
  'did not engage',
  "didn't engage",
  'could not name',
  "couldn't name",
  'could not state',
  "couldn't state",
  'could not produce',
  'did not produce',
  'no schema present',
  'was not able to engage',
  'uncharted',
  'clear gap',
  // Widened again 2026-08-19 (session probe-v2-3a1f561d): ten principles produced
  // ten misconception cards and zero gaps, because the Scorer's other ways of
  // recording "nothing came back" sailed past the list. A card that corrects a
  // belief the learner never held is the failure this screen exists to prevent.
  'no response',
  'deflected',
  'did not independently produce',
  'did not name',
  'did not reach',
  'no attempt',
  'nothing produced',
  'i am not sure',
  "i'm not sure",
  'not sure',
];

function looksLikeAbsence(blurb) {
  const b = String(blurb || '').toLowerCase();
  if (!b.trim()) return true;
  return ABSENCE_MARKERS.some((m) => b.includes(m));
}

// A STRENGTH is not a card either. Same run: principles scored 72 ("produced
// cold") and 70 ("functional ownership") were handed to the matcher, which is
// both wasted spend and, if it ever matched, an insult — a learner told to go
// practise the one thing they demonstrably own.
//
// The screen is deliberately asymmetric: error language BEATS a high score,
// because the Scorer routinely writes a mixed blurb ("Recursive case produced
// correctly. Base case error: f(0) stated as 0 ways") where the error is the
// whole point and the score stays high. A high score alone is never enough to
// skip; it has to be a high score with nothing wrong recorded in the prose.
const STRENGTH_SCORE_FLOOR = 70;

const ERROR_MARKERS = [
  'error', 'wrong', 'incorrect', 'not quite', 'instead of', 'rather than',
  'stated as', 'believes', 'claimed', 'proposed', 'missing', 'absent',
  'confus', 'reversed', 'backwards', 'mixed up', 'off by',
];

function hasErrorLanguage(blurb) {
  const b = String(blurb || '').toLowerCase();
  return ERROR_MARKERS.some((m) => b.includes(m));
}

function looksLikeStrength(gap) {
  const score = typeof gap.score === 'number' ? gap.score : null;
  if (score === null || score < STRENGTH_SCORE_FLOOR) return false;
  return !hasErrorLanguage(gap.blurb);
}

// Builds cards for one scored probe.
//
//   gaps        [{ principle_id, name, blurb, score }]  — sessions.probe_principle_gaps
//   materialId  the probe material the scan ran on
//   callModelWithTool  injected (testability rule) — never imported here
//
// Returns [] rather than throwing, always.
async function buildMisconceptionCards({
  gaps, materialId, callModelWithTool, sessionId, transcript, principleHierarchy,
  // OFF unless the caller says otherwise -- see the DARK note at the decline branch.
  declineReason = false,
}) {
  // Only the learner's turns are QUOTABLE - a belief lives in what THEY said,
  // and the quote is highlighted inside their own bubble. But a bare answer is
  // not a belief: "O(n) and O(1)" is CORRECT when the question asked about SPACE
  // and wrong when it asked about time. Session probe-v2-49667e77 (2026-08-24)
  // shipped three cards that read space answers as time claims. So each learner
  // turn carries `asked` - the Prober question it answered - as CONTEXT only.
  //
  // AUDIT: `asked` is context, NEVER quotable. It is rendered without an [id] so
  // the quote verification below cannot resolve it. If a future edit gives it an
  // [id], the model can quote a question and the transcript highlight will
  // silently fail to render.
  const rows = Array.isArray(transcript) ? transcript : [];
  const learnerTurns = rows
    .map((t, i) => ({ t, prev: rows[i - 1] }))
    .filter(({ t }) => t && t.role === 'user' && typeof t.content === 'string')
    .map(({ t, prev }) => ({
      id: t.id,
      content: t.content,
      asked: (prev && prev.role === 'assistant' && typeof prev.content === 'string')
        ? prev.content : null,
    }));
  if (!Array.isArray(gaps) || gaps.length === 0) return [];
  // Concept tags written onto the carve at decompose time (lib/concept-tagger.js).
  // Absent on every carve made before the tagger shipped, which is exactly why
  // lookupProblems still falls back to the material key - see the dual-lookup note
  // in lib/misconception-catalog.js. An untagged carve behaves as it did before.
  const conceptsByPrinciple = {};
  for (const p of (Array.isArray(principleHierarchy) ? principleHierarchy : [])) {
    if (p && typeof p.id === 'string' && Array.isArray(p.concepts)) conceptsByPrinciple[p.id] = p.concepts;
  }
  const cards = [];
  for (const gap of gaps) {
    if (!gap || !gap.principle_id) continue;
    // An ABSENCE is not a misconception, but it IS worth showing — the report
    // lists these by name under "your gaps" so the learner sees what was never
    // produced, without the padding of a full card. No model call: there is no
    // belief to restate, nothing to correct, and no problem that would catch a
    // belief the learner does not hold.
    if (looksLikeAbsence(gap.blurb)) {
      cards.push({
        kind: 'gap',
        principle_id: gap.principle_id,
        principle: gap.name || null,
        scorer_note: gap.blurb,
        belief: null,
        problem: null,
        connection: null,
        explanation: null,
        score: typeof gap.score === 'number' ? gap.score : null,
        match_status: 'absence',
      });
      continue;
    }
    // A STRENGTH is now its own row (Taylor, 2026-08-20): the report shows what
    // HELD under questioning beside what did not. It costs no model call - there
    // is no belief to correct - and it is what makes "13 principles probed" true
    // on the page rather than a claim.
    if (looksLikeStrength(gap)) {
      cards.push({
        kind: 'held',
        principle_id: gap.principle_id,
        principle: gap.name || null,
        label: gap.name || null,
        scorer_note: gap.blurb,
        belief: null, quote: null, quote_turn: null,
        problem: null, connection: null, explanation: null,
        score: typeof gap.score === 'number' ? gap.score : null,
        match_status: 'held',
      });
      continue;
    }

    // The matcher runs even when nothing is authored for this principle: the
    // problem half degrades to nothing, but the EXPLANATION is what Taylor asked
    // for on every misconception (2026-08-17), so it must not depend on catalog
    // coverage. The closed set is simply empty, and the model is told so.
    const problems = lookupProblems(materialId, gap.principle_id, conceptsByPrinciple[gap.principle_id]);

    let picked = null;
    let connection = '';
    let explanation = '';
    let restated = '';
    let shortLabel = '';
    let quote = '';
    let quoteTurn = '';
    let matchStatus = problems.length === 0 ? 'no_coverage' : 'no_match';
    try {
      const resp = await callModelWithTool(
        buildMatcherPrompt(),
        [{ role: 'user', content: buildMatcherInput(gap, problems, learnerTurns) }],
        PICK_PROBLEM_TOOL,
        {
          model: process.env.MISCONCEPTION_MATCHER_MODEL || 'claude-sonnet-4-6',
          max_tokens: 800,
          endpoint: 'misconception-match',
          sessionId,
        },
      );
      let block = resp && resp.content && resp.content.find((b) => b.type === 'tool_use');
      let out = (block && block.input) || {};
      // THE DECLINE, honoured BEFORE anything else reads the fields. It has to
      // come first: the empty-explanation retry below treats blank fields as a
      // matcher that failed, so checking this later would bully a correct
      // decline into inventing the belief it just declined to invent.
      //
      // `kind: 'no_belief'`, NOT 'gap' (walk 2026-08-26, blocker 3). These two
      // outcomes are different and shipped under one word for weeks:
      //
      //   looksLikeAbsence above  -> the Scorer recorded a BLANK, by keyword.
      //   this branch             -> the MATCHER read the note and found nothing
      //                              false in it to correct.
      //
      // Both used to write kind:'gap' + match_status:'absence', and probe.html
      // renders every 'gap' as "nothing produced". Session
      // probe-v2-6fc4ccd3-b4c3-412d-910d-31639b650267 shipped FOUR rows saying
      // "nothing produced" for concepts the learner answered in his own words at
      // turns 17855/17857/17859 -- and the Scorer's own note on one of them read
      // "Correct answer stated." looksLikeAbsence returns FALSE on all four, so
      // every one of them came through here.
      //
      // THE WORD IS "no wrong belief", NOT "correct" (Taylor, 2026-08-26, ruling on
      // the intent-check). The first draft of this fix said "Correct" and would have
      // OVER-credited, which is the worse direction: the whole product claim is that
      // the probe finds what you do not know. PICK_PROBLEM_TOOL's own schema (:154)
      // tells the model to decline in THREE cases, not one:
      //   1. the answer was correct
      //   2. the learner never produced it or never reached it
      //   3. their words were correct FOR THE QUESTION THEY WERE ASKED
      // Only case 1 is "correct". Of the four walk rows only P7 ("Correct answer
      // stated") was unambiguously that; the other three read like "produced
      // implicitly but never written formally". "No wrong belief" is the one phrase
      // true of all three, and it is literally what this branch decided.
      //
      // AUDIT: this deliberately does NOT separate case 1 from case 2, which Taylor
      // asked for and which this branch CANNOT know -- the tool returns one boolean.
      // The finer split needs the matcher to report WHICH reason it declined for.
      // That is model-facing text, so it goes through the prompt process against the
      // replay rig in experiments/misconception/. Until then the scorer_note carried
      // on the card is the only place the difference survives.
      if (out && out.no_misconception === true) {
        // Unrecognised or absent => null => the report says the bare "no wrong
        // belief" it shipped on 2026-08-26. Validated against the enum HERE rather
        // than trusted, for the same reason problem_id is: a value outside the
        // closed set is a fabrication, and this one is shown to the learner.
        // DARK (Taylor, 2026-08-26). The wiring is proven; the model's JUDGMENT is
        // not. replay_decline_reason.js over the two walk sessions came back 5 of 6
        // WRONG -- it reads a note's negative clause and ignores the positive one,
        // so "Correct O(log n) runtime stated. Halving derivation not produced."
        // came back never_reached. Per the fix-flow rule for LLM-judgment fixes,
        // this ships behind a flag that is OFF, so deploy is not live: the reason
        // stays null and the report says the bare "no wrong belief" that shipped
        // earlier the same day. Flip `declineReason` on only when the replay passes.
        const reason = (declineReason && DECLINE_REASONS.has(out.decline_reason))
          ? out.decline_reason
          : null;
        cards.push({
          kind: 'no_belief',
          decline_reason: reason,
          principle_id: gap.principle_id,
          principle: gap.name || null,
          label: gap.name || null,
          scorer_note: gap.blurb,
          belief: null, quote: null, quote_turn: null,
          problem: null, connection: null, explanation: null,
          score: typeof gap.score === 'number' ? gap.score : null,
          match_status: 'no_misconception',
        });
        continue;
      }
      explanation = trimClean(out.explanation, MAX_EXPLANATION_CHARS);
      // ROOT CAUSE of the grader-note beliefs in session probe-v2-3a1f561d: the
      // field was added to the tool and the prompt, and never read off the first
      // response — only the retry path captured it, and the retry only fired when
      // the EXPLANATION was empty. Every card fell back to the scorer note.
      restated = trimClean(out.belief_restated, 240);
      // VERIFY the quote against the real turn before trusting it. The report
      // highlights this string inside the bubble; a paraphrase simply would not be
      // found and the mark would silently vanish, so a quote that is not actually
      // in the turn it names is dropped here instead of shipped.
      const rawQuote = String(out.quote || '').trim();
      const rawTurn = String(out.quote_turn || '').trim();
      if (rawQuote && rawTurn) {
        const turn = (learnerTurns || []).find((t) => String(t.id) === rawTurn);
        if (turn && String(turn.content).includes(rawQuote)) {
          quote = rawQuote;
          quoteTurn = rawTurn;
        }
      }
      shortLabel = trimClean(out.belief_short, 80);

      // ONE retry when the correction comes back empty. The explanation is the
      // half Taylor asked for, and an empty one is indistinguishable from a
      // matcher that never ran. The retry says so plainly rather than rewording
      // the whole prompt — the schema already declares it required.
      if (!explanation.trim() || !restated.trim()) {
        const retry = await callModelWithTool(
          buildMatcherPrompt(),
          [
            { role: 'user', content: buildMatcherInput(gap, problems, learnerTurns) },
            { role: 'assistant', content: 'I left a required field empty.' },
            { role: 'user', content: 'Both belief_restated and explanation are required and one was empty. belief_restated: ONE plain sentence starting "You said..." naming what the learner believes — this is what the report shows them, so it must not read like a grader note. explanation: quote what they said, name why that claim fails, give the smallest case where it breaks.' },
          ],
          PICK_PROBLEM_TOOL,
          {
            model: process.env.MISCONCEPTION_MATCHER_MODEL || 'claude-sonnet-4-6',
            max_tokens: 800,
            endpoint: 'misconception-match',
            sessionId,
          },
        );
        const rBlock = retry && retry.content && retry.content.find((b) => b.type === 'tool_use');
        const rOut = (rBlock && rBlock.input) || {};
        const rExplanation = trimClean(rOut.explanation, MAX_EXPLANATION_CHARS);
        if (rExplanation.trim() || (rOut.belief_restated || '').trim()) {
          if (rExplanation.trim()) explanation = rExplanation;
          if (rOut.belief_restated) restated = trimClean(rOut.belief_restated, 240);
          if (rOut.belief_short) shortLabel = trimClean(rOut.belief_short, 80);
          out = rOut; block = rBlock;
        }
      }
      const chosenId = typeof out.problem_id === 'string' ? out.problem_id.trim() : '';
      if (chosenId) {
        // CLOSED SET ENFORCEMENT. An id outside the authored list is exactly the
        // fabrication this design exists to prevent, so it is dropped rather than
        // trusted — the card degrades to belief-only and the reason is recorded.
        picked = problems.find((p) => p.id === chosenId) || null;
        if (picked) {
          matchStatus = 'matched';
          connection = trimClean(out.connection, MAX_CONNECTION_CHARS);
        } else {
          matchStatus = 'invented_id';
        }
      }
    } catch (err) {
      // A matcher failure must never cost the learner the belief half of the card.
      matchStatus = 'matcher_error';
      console.error(
        `[misconception-cards] matcher failed session=${sessionId} principle=${gap.principle_id}:`,
        err && err.message,
      );
    }

    cards.push(toCard(gap, picked, connection, matchStatus, explanation, restated, shortLabel, quote, quoteTurn));
  }
  // UNPROBED: in the material's hierarchy, absent from the Scorer's read. The
  // report distinguishes "you are fine here" from "we never asked", which a
  // score alone cannot. Derived rather than stored twice - the hierarchy belongs
  // to the material and can change under a re-decompose.
  //
  // THE LABEL IS NOT A NAME here either (walk 2026-08-26). Every OTHER card kind
  // takes its name from `gap.name`, which the Scorer writes short ("Memoized
  // runtime O(n)"). An unprobed row has no Scorer read at all, so it used to fall
  // back to the raw hierarchy label -- the Decomposer's ground truth, complete
  // with the answer. Session probe-v2-43daf5e5 printed, on the report:
  //   "Half-and-half approach: divide the data set in half and recurse on the
  //    relevant half (e.g., binary search, merge sort)"
  // Group A closed this on the rail (lib/probe-spine.js conceptName) and never
  // reached this surface. Post-scan, so it does not invalidate a diagnostic the
  // way the "Now:" heading did -- but it is the same leak and the same fix.
  // No name derivable => a positional "Area N", exactly as the rail says it.
  const seen = new Set(cards.map((c) => c.principle_id));
  const hierarchy = Array.isArray(principleHierarchy) ? principleHierarchy : [];
  for (let i = 0; i < hierarchy.length; i++) {
    const pr = hierarchy[i];
    if (!pr || !pr.id || seen.has(pr.id)) continue;
    const name = conceptName(pr.label) || `Area ${i + 1}`;
    cards.push({
      kind: 'unprobed',
      principle_id: pr.id,
      principle: name,
      label: name,
      scorer_note: null,
      belief: null, quote: null, quote_turn: null,
      problem: null, connection: null, explanation: null,
      score: null,
      match_status: 'unprobed',
    });
  }
  return dedupeByQuote(cards);
}

// ── ONE MOMENT, ONE NOTE (walk 2026-08-26, blocker 4) ────────────────────────
//
// Taylor: "The two gaps were the exact same thing. One of them says there is no
// problem to practice though."
//
// He was right, and the duplicate is NOT the matcher's fault. Session
// probe-v2-6fc4ccd3 filed ONE sentence -- turn 17851, "well it would be O(2^n)
// because there are n levels each with 2 options" -- under two principles the
// carve keeps separate: P2 (recurrence-solving) and P3 (asymptotic-notation).
// The Scorer is REQUIRED to emit one row per probed principle; that feeds the
// class gap map, and nothing here touches it. But the report then drew the same
// belief twice.
//
// WHY ONE COPY HAD NO PROBLEM, and why that is reassuring rather than alarming:
// each principle's candidate list is its own. P2's list held LC509 Fibonacci
// Number, which punishes exactly this belief -- matched. P3's list held only LC1
// Two Sum, which discriminates something else entirely, and the matcher DECLINED
// rather than force it. Both calls were correct. The match key is stable; the
// duplication is upstream of it.
//
// THE KEY IS THE QUOTE, not the principle. Two cards are the same note when they
// point at the same verbatim sentence in the same turn -- which is what the
// learner actually sees, since the report highlights that sentence in the
// transcript. Both halves are required: quote_turn alone would collapse two
// genuinely different beliefs stated in one long answer.
//
// AUDIT: this drops a card from the LEARNER'S report only. probe_principle_gaps
// is untouched, so the per-principle score, the lecture score and the professor's
// class map all still see both rows. If a future reader counts cards to derive
// coverage, it will now undercount by the number of collapsed duplicates.
function dedupeByQuote(cards) {
  const bestAt = new Map();   // key -> index in `out` of the copy we are keeping
  const out = [];
  for (const c of cards) {
    const turn = c && c.quote_turn ? String(c.quote_turn) : '';
    const quote = c && c.quote ? String(c.quote).trim() : '';
    // No quote => nothing to compare. Held, unprobed, correct and belief-only
    // cards all land here and are never deduped, which is right: an absence has
    // no moment to be a duplicate of.
    if (!turn || !quote) { out.push(c); continue; }
    const key = `${turn}\u0000${quote}`;
    if (!bestAt.has(key)) { bestAt.set(key, out.length); out.push(c); continue; }
    // KEEP THE ONE WITH SOMEWHERE TO GO. A card carrying a matched problem is
    // strictly more useful than the same belief with nothing attached, and it was
    // the copy whose catalog actually covered the belief.
    const at = bestAt.get(key);
    if (!out[at].problem && c.problem) out[at] = c;
  }
  return out;
}

function toCard(gap, problem, connection, matchStatus, explanation, restated, shortLabel, quote, quoteTurn) {
  return {
    principle_id: gap.principle_id,
    principle: gap.name || null,
    kind: 'misconception',
    // The headline the report leads with. Falls back to the principle name, which
    // is at least short — never to the scorer note, which is the thing the
    // headline exists to replace.
    label: shortLabel || gap.name || null,
    // The Scorer's words, kept as the record of what was read. The REPORT shows
    // `belief` below — one plain sentence — because the note is written for a
    // grader ("produced cold with minimal elaboration") and reads like a grade.
    scorer_note: gap.blurb,
    belief: restated || gap.blurb,     // falls back to the note if the restatement failed
    quote: quote || null,              // verbatim, verified present in quote_turn
    quote_turn: quoteTurn || null,     // messages.id - what the report scrolls to
    score: typeof gap.score === 'number' ? gap.score : null,
    problem: problem
      ? { id: problem.id, title: problem.title, url: problem.url }
      : null,
    connection: connection || null,
    // Shown only behind a "show me why" toggle. Summit never explains during a
    // probe; the report is a different surface, but the ORDERING still matters —
    // attempt first, correction second — so this is collapsed by default.
    explanation: explanation || null,
    // Recorded so the no-match rate (catalog coverage) and the invented-id rate
    // (matcher trustworthiness) are both measurable without an eval harness.
    match_status: matchStatus,
  };
}

module.exports = {
  buildMisconceptionCards,
  dedupeByQuote,
  DECLINE_REASONS,
  buildMatcherPrompt,
  looksLikeAbsence,
  looksLikeStrength,
  hasErrorLanguage,
  STRENGTH_SCORE_FLOOR,
  PICK_PROBLEM_TOOL,
  MAX_CONNECTION_CHARS,
  MAX_EXPLANATION_CHARS,
  trimClean,
};
