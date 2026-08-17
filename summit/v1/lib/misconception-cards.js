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
  name: 'pick_problem',
  description:
    'Choose which ONE of the supplied problems will expose this learner\'s stated belief, or '
    + 'report that none of them does. You may not name a problem that is not in the list.',
  input_schema: {
    type: 'object',
    properties: {
      problem_id: {
        type: 'string',
        description:
          'The id of the chosen problem, copied exactly from the supplied list. Use the empty '
          + 'string when no supplied problem discriminates on this belief.',
      },
      connection: {
        type: 'string',
        description:
          'ONE sentence, addressed to the learner, naming what will go wrong for them on that '
          + 'problem BECAUSE of the belief they stated. Never explain the correct approach and '
          + 'never give the answer. Empty string when problem_id is empty.',
      },
      explanation: {
        type: 'string',
        description:
          'The correction, 2-4 sentences, shown ONLY behind a "show me why" toggle after the '
          + 'learner has had the chance to attempt the problem. QUOTE what the learner actually '
          + 'said, say why that specific claim fails, and give the smallest concrete case where '
          + 'it breaks. Do NOT lecture the topic generally and do NOT restate the syllabus — a '
          + 'correction aimed at a belief the learner does not hold is worse than silence.',
      },
    },
    required: ['problem_id', 'connection', 'explanation'],
  },
};

function buildMatcherPrompt() {
  return [
    'You match a learner\'s stated misconception to a practice problem that will expose it.',
    '',
    'You are given: one principle, the belief this learner produced (in their own words, as read',
    'by the scorer), and a CLOSED LIST of problems. Each problem carries a "discriminates" note',
    'saying which wrong belief it punishes.',
    '',
    'Rules:',
    '- Choose at most one problem, by its exact id from the list.',
    '- If no problem in the list punishes THIS belief, return an empty problem_id. Saying "none"',
    '  is correct and expected; forcing the closest match is a failure, not a save.',
    '- Never name a problem that is not in the list. Never invent an id.',
    '- The connection sentence addresses the learner directly and says what will go wrong for',
    '  them, because of what they believe. It never states the correct approach, never gives the',
    '  answer, and never teaches. The learner finds out by attempting it.',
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
    if (looksLikeAbsence(gap.blurb)) continue;  // absence ≠ misconception
    if (looksLikeStrength(gap)) continue;       // a strength is not a card either

    // The matcher runs even when nothing is authored for this principle: the
    // problem half degrades to nothing, but the EXPLANATION is what Taylor asked
    // for on every misconception (2026-08-17), so it must not depend on catalog
    // coverage. The closed set is simply empty, and the model is told so.
    const problems = lookupProblems(materialId, gap.principle_id);

    let picked = null;
    let connection = '';
    let explanation = '';
    let matchStatus = problems.length === 0 ? 'no_coverage' : 'no_match';
    try {
      const resp = await callModelWithTool(
        buildMatcherPrompt(),
        [{ role: 'user', content: buildMatcherInput(gap, problems) }],
        PICK_PROBLEM_TOOL,
        {
          model: process.env.MISCONCEPTION_MATCHER_MODEL || 'claude-sonnet-4-6',
          max_tokens: 500,
          endpoint: 'misconception-match',
          sessionId,
        },
      );
      const block = resp && resp.content && resp.content.find((b) => b.type === 'tool_use');
      const out = (block && block.input) || {};
      explanation = String(out.explanation || '').slice(0, MAX_EXPLANATION_CHARS);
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

    cards.push(toCard(gap, picked, connection, matchStatus, explanation));
  }
  return cards;
}

function toCard(gap, problem, connection, matchStatus, explanation) {
  return {
    principle_id: gap.principle_id,
    principle: gap.name || null,
    belief: gap.blurb,                 // the Scorer's words, never rewritten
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
