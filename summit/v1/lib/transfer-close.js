// ── Transfer close — picking the closing problem ────────────────────────────
//
// The scan ends with ONE unaided problem the learner commits an approach to.
// That commitment is the point: the first live run of the card layer (session
// probe-v2-f67dd65b, 2026-08-17) scored 9 principles and produced 1 card,
// because 8 of 9 Scorer blurbs described COVERAGE ("clear gap", "produced cold")
// rather than a belief the learner asserted. A scan collects self-report; a
// committed answer on unfamiliar ground produces a proposition that can be wrong.
//
// THE RULE (Taylor, 2026-08-17):
//   open with one seed → close with a DIFFERENT seed
//   only one seed exists → close with its first extension
//
// Nothing new is authored. The Decomposer already emits seeds (problem + answer +
// rubric) and per-seed extensions (condition + answer + rubric); the scan has
// never used the second seed or any extension. Reynolds' DFS material carries 2
// seeds and 6 extensions.
//
// FIXED, NOT AGENT-CHOSEN. Every learner on a material gets the same closing
// problem, so a professor sees one problem and N approaches — comparable — rather
// than N incomparable problems. This is the same closed-set posture as the
// misconception catalog: the model never invents the artifact, it only reads it.
//
const { lookupClosingProblem } = require('./misconception-catalog');

// AUDIT: `openingSeedIndex` is whichever seed the scan opened with. If the caller
// cannot determine it, 0 is assumed — which is right today (the Gap-Finder opens
// on the first seed) and would silently pick wrong if that ever changes. The
// selection is returned with its index so a caller can assert the two differ.

// Returns { problem, rubric, answer, source, seedIndex } or null when nothing
// usable exists. null is a legitimate outcome: the caller closes the scan the way
// it does today, with no transfer step.
//
// PRECEDENCE: an authored closing problem for this material wins over any seed.
// Seeds are the material's own comprehension questions ("derive the runtime, name
// the property"); an authored close can be a coding problem with constraints,
// which is what an interview actually asks for (Taylor, 2026-08-17, after the
// first close returned an essay question). Materials with nothing authored are
// untouched — that absence IS the switch, per material, rather than a global flag
// that would reshape the close for topics nobody checked.
function pickClosingProblem(payload, openingSeedIndex = 0, materialId = null) {
  const authored = lookupClosingProblem(materialId);
  if (authored && authored.problem) {
    return {
      problem: authored.problem,
      rubric: authored.rubric || null,
      answer: null,              // authored closes carry a rubric, not an answer key
      source: authored.style === 'coding' ? 'authored_coding' : 'authored',
      seedIndex: null,
    };
  }

  const seeds = payload && Array.isArray(payload.seeds) ? payload.seeds : [];
  if (seeds.length === 0) return null;

  // Preferred: a different seed. Deterministic — the first seed that is not the
  // one the scan opened with, never random, so the choice is reproducible for
  // every learner on this material.
  const otherIndex = seeds.findIndex((s, i) => i !== openingSeedIndex && s && s.problem);
  if (otherIndex !== -1) {
    const s = seeds[otherIndex];
    return {
      problem: buildProblemText(s),
      rubric: s.rubric || null,
      answer: s.answer || null,
      source: 'seed',
      seedIndex: otherIndex,
    };
  }

  // Fallback: the first extension of the opening seed. An extension keeps the
  // familiar setting and changes the constraint — weaker transfer than a fresh
  // problem, but it still forces a commitment, and it is already rubric'd.
  const opener = seeds[openingSeedIndex] || seeds[0];
  const ext = opener && Array.isArray(opener.extensions)
    ? opener.extensions.find((e) => e && e.condition)
    : null;
  if (ext) {
    return {
      problem: ext.condition,
      rubric: ext.rubric || null,
      answer: ext.answer || null,
      source: 'extension',
      seedIndex: openingSeedIndex,
    };
  }
  return null;
}

// A seed may carry a `code` block the problem statement refers to ("the naive
// recursive Fibonacci function below"). Dropping it would leave the learner
// staring at a reference to something that is not there.
function buildProblemText(seed) {
  const problem = String(seed.problem || '').trim();
  const code = typeof seed.code === 'string' ? seed.code.trim() : '';
  return code ? `${problem}\n\n${code}` : problem;
}

module.exports = { pickClosingProblem, buildProblemText };
