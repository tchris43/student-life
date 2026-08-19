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

// Cap on the model's one sentence. Not cosmetic: an unbounded "connection" turns
// into an explanation, and the probe's whole posture is that it never explains.
const MAX_CONNECTION_CHARS = 300;
// The correction is allowed more room than the connection, but not much: past a
// few sentences it stops being a correction and becomes the lesson the learner
// was supposed to build.
const MAX_EXPLANATION_CHARS = 700;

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
      explanation: {
        type: 'string',
        description:
          'REQUIRED, ALWAYS. Never empty, and never conditional on problem_id. 2-4 sentences '
          + "correcting THIS learner's stated belief: quote what they said, name why that specific "
          + 'claim fails, and give the smallest concrete case where it breaks. Do NOT lecture the '
          + 'topic and do NOT restate the syllabus — a correction aimed at a belief the learner '
          + 'does not hold is worse than silence.',
      },
      belief_restated: {
        type: 'string',
        description:
          'ONE plain sentence, addressed to the learner as "You said...", stating the belief they '
          + 'hold. This REPLACES the scorer note in the report, which is written for a grader and '
          + 'reads like a grade ("produced cold with minimal elaboration"). Say what they believe, '
          + 'not how well they did. No hedging, no scoring vocabulary.',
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
    },
    required: ['explanation', 'belief_restated', 'problem_id', 'connection'],
  },
};

function buildMatcherPrompt() {
  return [
    "You do THREE things with a learner's stated misconception. None is optional.",
    '',
    '0. RESTATE. One plain sentence, second person, of what the learner believes: "You said the',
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

function buildMatcherInput(gap, problems) {
  const list = problems
    .map((p) => `- id: ${p.id}\n  title: ${p.title}\n  discriminates: ${p.discriminates}`)
    .join('\n');
  return [
    `PRINCIPLE: ${gap.name || gap.principle_id}`,
    '',
    "THE LEARNER'S BELIEF, as the scorer read it:",
    gap.blurb,
    '',
    'THE CLOSED LIST OF PROBLEMS:',
    list || '(none authored for this principle — return an empty problem_id)',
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
async function buildMisconceptionCards({ gaps, materialId, callModelWithTool, sessionId }) {
  if (!Array.isArray(gaps) || gaps.length === 0) return [];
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
    // A STRENGTH is shown nowhere: it is neither something to correct nor
    // something to build, and listing it pads the report the learner has to read.
    if (looksLikeStrength(gap)) continue;

    // The matcher runs even when nothing is authored for this principle: the
    // problem half degrades to nothing, but the EXPLANATION is what Taylor asked
    // for on every misconception (2026-08-17), so it must not depend on catalog
    // coverage. The closed set is simply empty, and the model is told so.
    const problems = lookupProblems(materialId, gap.principle_id);

    let picked = null;
    let connection = '';
    let explanation = '';
    let restated = '';
    let matchStatus = problems.length === 0 ? 'no_coverage' : 'no_match';
    try {
      const resp = await callModelWithTool(
        buildMatcherPrompt(),
        [{ role: 'user', content: buildMatcherInput(gap, problems) }],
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
      explanation = String(out.explanation || '').slice(0, MAX_EXPLANATION_CHARS);

      // ONE retry when the correction comes back empty. The explanation is the
      // half Taylor asked for, and an empty one is indistinguishable from a
      // matcher that never ran. The retry says so plainly rather than rewording
      // the whole prompt — the schema already declares it required.
      if (!explanation.trim()) {
        const retry = await callModelWithTool(
          buildMatcherPrompt(),
          [
            { role: 'user', content: buildMatcherInput(gap, problems) },
            { role: 'assistant', content: 'I returned no explanation.' },
            { role: 'user', content: 'The explanation is required and was empty. Write it now: quote what the learner said, name why that claim fails, and give the smallest case where it breaks. Two to four sentences.' },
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
        const rExplanation = String(rOut.explanation || '').slice(0, MAX_EXPLANATION_CHARS);
        if (rExplanation.trim()) {
          explanation = rExplanation;
          if (rOut.belief_restated) restated = String(rOut.belief_restated).slice(0, 240);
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
          connection = String(out.connection || '').slice(0, MAX_CONNECTION_CHARS);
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

    cards.push(toCard(gap, picked, connection, matchStatus, explanation, restated));
  }
  return cards;
}

function toCard(gap, problem, connection, matchStatus, explanation, restated) {
  return {
    principle_id: gap.principle_id,
    principle: gap.name || null,
    kind: 'misconception',
    // The Scorer's words, kept as the record of what was read. The REPORT shows
    // `belief` below — one plain sentence — because the note is written for a
    // grader ("produced cold with minimal elaboration") and reads like a grade.
    scorer_note: gap.blurb,
    belief: restated || gap.blurb,     // falls back to the note if the restatement failed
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
  looksLikeAbsence,
  looksLikeStrength,
  hasErrorLanguage,
  STRENGTH_SCORE_FLOOR,
  PICK_PROBLEM_TOOL,
  MAX_CONNECTION_CHARS,
  MAX_EXPLANATION_CHARS,
};
