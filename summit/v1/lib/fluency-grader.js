// =====================================================================
// Fluency Mode — the DETERMINISTIC grader (shared-todo #283, ruling 2).
// PURE — no DB, no I/O, no model call.
// =====================================================================
// IN ONE LINE: normalize away the wrapper, then demand every CONTENT word of the
// canonical — Quizlet-style, so a learner who knows it isn't failed by punctuation.
//
// WHY THIS EXISTS: the live drill used to ask the model "did they get it?", and
// the model over-credited echoes (V-013), self-answered its own cue (V-016), and
// graded one node's answer against another node's canonical (V-010). None of that
// is possible here: grading is a string function of (learner text, THIS node's
// canonical_text), and it returns the same verdict every time it is called.
//
// SCOTT'S RULINGS THIS IMPLEMENTS
//   1. VERBATIM SCOPE — pass = the exact canonical form, for every node type.
//   2. MATCH TOLERANCE — silent-pass the wrapper (case, whitespace, punctuation,
//      minor typos, trivial grammar); STRICT on content words. A missing or wrong
//      content word is a MISS.
//
// THE ONE JUDGMENT CALL, made explicit: "content word" is defined by SUBTRACTION
// — everything that is not in STOP_WORDS. That is deliberate. A whitelist of
// important words would need authoring per node (Scott's job, and he has not
// authored one); a blacklist of throwaway words is material-independent and errs
// toward STRICT, which is the side ruling 2 names.
// =====================================================================
'use strict';

// The wrapper. Anything here may be missing, extra, or wrong without failing the
// rep. Deliberately SHORT — every word added here is a word the learner is no
// longer required to produce, so this list is a slow, Scott-facing decision, not
// a place to quiet down false misses.
// AUDIT: English-only. A non-English canonical grades every word as a content
// word — strictly correct but harsher than intended. Revisit if Summit takes
// non-English source material.
const STOP_WORDS = new Set([
  'a', 'an', 'the',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
  'do', 'does', 'did', 'has', 'have', 'had',
  'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as', 'into',
  'and', 'or', 'that', 'this', 'these', 'those', 'it', 'its',
  'which', 'who', 'whom', 'what',
]);

// Trivial grammar (ruling 2). Folded so "peoples" matches "people". Inflection
// ONLY, never derivation — folding "reversal"/"reversing" together would quietly
// accept a different word, which ruling 2 calls a miss.
function stemInflection(word) {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  // 'es' is only a plural marker after a SIBILANT (boxes, churches, bushes). Strip
  // it blindly and "peoples" becomes "peopl" while "people" stays "people" — the
  // two forms of the same word then stem APART, which is worse than not stemming.
  if (/(?:s|x|z|ch|sh)es$/.test(word) && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  return word;
}

// Strip the wrapper: lowercase, drop punctuation/diacritics, collapse whitespace.
// This is the ONLY place text is canonicalized — both sides of the comparison go
// through it, so a change here moves both at once and can never make the grader
// compare a normalized string to a raw one.
function normalize(text) {
  if (typeof text !== 'string') return '';
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')         // combining diacritics
    .toLowerCase()
    .replace(/[‘’“”]/g, "'") // smart quotes -> plain
    .replace(/[^a-z0-9'\s-]/g, ' ')          // punctuation -> space
    .replace(/[-']/g, '')                    // hyphens/apostrophes close up: "re-frame" -> "reframe"
    .replace(/\s+/g, ' ')
    .trim();
}

// The content words of a string, in order, inflection-folded.
function contentWords(text) {
  return normalize(text)
    .split(' ')
    .filter(Boolean)
    .filter((w) => !STOP_WORDS.has(w))
    .map(stemInflection);
}

// Levenshtein, capped. The cap short-circuits the DP for the common far-apart case.
function editDistance(a, b, cap) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > cap) return cap + 1;   // whole row already past the cap
    prev = cur;
  }
  return prev[b.length];
}

// The typo budget for ONE content word, by length. [SCOTT-tunable — Scott left
// "the exact edit-distance threshold for typos" to Taylor's default.]
// Short words get ZERO budget on purpose: at this length a one-character edit is
// usually a DIFFERENT word ("isles"/"idles", "Kedar"/"cedar"), which is exactly
// the content error ruling 2 says must miss — and it is V-010's own shape, so the
// cutoff is set to cover it rather than one notch below it.
function typoBudget(word) {
  if (word.length <= 5) return 0;
  if (word.length <= 9) return 1;
  return 2;
}

function wordMatches(expected, produced) {
  if (expected === produced) return true;
  const cap = typoBudget(expected);
  if (cap === 0) return false;
  return editDistance(expected, produced, cap) <= cap;
}

// -----------------------------------------------------------------------------
// gradeAnswer — the whole verdict, in one pure call.
//
//   canonicalText : THIS node's authored answer. The caller passes the canonical
//                   of the PINNED node and nothing else — that binding is what
//                   makes the V-010 cross-wire unrepresentable.
//   learnerText   : what they typed.
//
// Returns { pass, missing, extraneousOnly, expectedCount, ungradable }.
//   pass           — every content word of the canonical was produced.
//   missing        — the canonical content words they did NOT produce (feeds the
//                    reveal's compare-to-converge; never shown before the reveal).
//   extraneousOnly — true when they produced everything AND added more. Still a
//                    pass: ruling 2 is strict about ABSENCE, not about surplus.
//
// ORDER IS NOT REQUIRED. A learner who says the right things in a different
// order knows it; failing them there would be grading prose style, not recall.
// -----------------------------------------------------------------------------
function gradeAnswer(learnerText, canonicalText) {
  const expected = contentWords(canonicalText);
  const produced = contentWords(learnerText);

  // A canonical with no content words cannot be graded — the caller must never
  // reach here (the canonical-gate keeps such nodes out of the queue), so this is
  // a guard, not a path: report NOT-pass rather than vacuously passing everyone.
  if (expected.length === 0) {
    return { pass: false, missing: [], extraneousOnly: false, expectedCount: 0, ungradable: true };
  }

  // Greedy consume: each produced word is spent on at most one expected word, so
  // saying "coastlands coastlands" cannot cover "coastlands peoples".
  const unspent = produced.slice();
  const missing = [];
  for (const want of expected) {
    const at = unspent.findIndex((got) => wordMatches(want, got));
    if (at === -1) missing.push(want);
    else unspent.splice(at, 1);
  }

  const pass = missing.length === 0;
  return {
    pass,
    missing,
    extraneousOnly: pass && unspent.length > 0,
    expectedCount: expected.length,
    ungradable: false,
  };
}

// A learner turn that is not an attempt at all (blank, "idk", "no idea"). Ruling:
// NO PENALTY for a not-yet — the caller treats this as a miss with NO rep logged
// rather than as a wrong answer, so a shrug never damages the node's ledger.
const NON_ATTEMPT = /^\s*(idk|i dont know|i don't know|no idea|not sure|pass|skip|dunno|\?+)\s*$/i;
function isNonAttempt(learnerText) {
  if (typeof learnerText !== 'string') return true;
  if (!learnerText.trim()) return true;
  return NON_ATTEMPT.test(learnerText.trim());
}

module.exports = {
  gradeAnswer,
  normalize,
  contentWords,
  isNonAttempt,
  editDistance,
  typoBudget,
  wordMatches,
  stemInflection,
  STOP_WORDS,
};
