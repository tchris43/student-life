// =====================================================================
// Fluency Mode — speed-round correctness checker (Spec C, TD4). PURE — no DB,
// no I/O, no LLM. Deterministic + instant.
// =====================================================================
// The speed round scores the learner's TIMED production against the target they
// drilled: for a conceptual link, their stored sharp sentence; for a terminal/
// recall item, its stored answer.
//
// LEXICAL/normalized, NOT embedding. RULED by Scott (shared-todo #94, 2026-07-03,
// decision A): lexical match, not embedding. The target is the learner's SPECIFIC
// crystallized sentence and Scott's steer is TIGHT: accept close variants, REJECT a
// reworded paraphrase that keeps the gist but loses the precision. Embeddings score
// MEANING — they'd ACCEPT that paraphrase, fighting the strictness. Matching "close
// to a specific sentence" is a lexical problem.
//
// TIGHTNESS — RULED by Scott (#94, decision B): every load-bearing word must be
// present — NO dropped content words. Encoded for CONCEPTUAL links as DIRECTIONAL
// FULL COVERAGE: every content token in the target must appear in the production.
// The check is asymmetric on purpose — the ruling constrains the PRESENCE of the
// target's words, not the learner's verbosity, so extra words in the production
// don't fail it. Two jobs, split:
//   - NORMALIZE absorbs the trivial diffs that would annoy the learner (case,
//     punctuation, whitespace, tense/plurals, articles/filler, word order) — a
//     dropped ARTICLE/stopword is noise and never counts against coverage.
//   - COVERAGE (coverageThreshold, [SCOTT]/#50-tunable, default 1.0) enforces
//     "tight": a reworded paraphrase or a dropped CONTENT word is missing target
//     tokens → coverage < 1.0 → fails.
// TERMINAL/recall items keep a strict near-exact key-match (Scott #94 decision D).
//
// Correctness GATES speed (Scott ruling #3) — this decides `correct`; the caller
// (emit_speed_item) records latency only among correct items.
// =====================================================================
'use strict';

const DEFAULT_SPEED_CONFIG = {
  // Fraction of the TARGET's content tokens that must appear in the production for
  // a conceptual link. 1.0 = every load-bearing word present, no drops (Scott #94
  // decision B). Tunable [SCOTT/#50] — Scott can loosen later without a code change.
  //
  // SCOPE OF THAT RULING (#251, 2026-08-07): Scott set 1.0 when the target was the
  // learner's OWN crystallized sentence — a short phrase they converged on
  // themselves, where dropping a content word really does mean losing the link.
  // It stays 1.0 for those.
  coverageThreshold: 1.0,
  // The target for a CANONICAL-sourced item is different in kind: it is authored
  // prose from the source (~99 chars / ~15 content tokens in production), not the
  // learner's own compression. Holding that to 1.0 asks them to reproduce a
  // sentence they never wrote, verbatim, under a clock — every item would score
  // incorrect, every node would stay pinned in the not-automatic bucket, and the
  // round would silently stop measuring anything.
  //
  // SCOTT RULED (shared-todo #265, 2026-08-11) — the placeholder is retired.
  // canonicalCoverageThreshold (0.7) and the COVERAGE grader are gone for canonical
  // items. The speed round hands the learner a CUE and they WRITE the banked kernel
  // from memory, so it is graded NEAR-EXACT: ~95-100% of the target, tolerating only
  // trivial variance (a missing comma, punctuation, casing). Below that is WRONG.
  // There is no coverage fraction on this path any more.
  //
  // WHAT THIS ALSO RESOLVES: recall-vs-conceptual in the speed round. The whole round
  // is near-exact now, so a recall leaf gets the strict bar automatically — there is no
  // coverage grader left for it to fall through to. And it removes the tuned-threshold
  // problem: 0.7 was a number nobody had measured, which is why it needed an eval
  // before it could be trusted. 0.95 is a tolerance, not a tuned cut-point.
  canonicalNearExactThreshold: 0.95,
  terminalThreshold: 0.95, // near-exact overlap for terminal/recall key-match [SCOTT/#50]
};

// Articles / high-frequency function words dropped before matching, so a missing
// "the"/"is" never dings the learner. Content words carry the tightness.
const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'to', 'and', 'is', 'are', 'was', 'were', 'it', 'that',
  'this', 'in', 'on', 'at', 'as', 'for', 'with', 'by', 'be', 'has', 'have', 'or',
]);

// Crude, DETERMINISTIC inflection fold so "stands"/"standing"/"stood"-ish and
// plurals collapse. Only strips when ≥3 chars remain, so short words aren't
// mangled ("less" stays "less"). Not a real stemmer — the threshold + stopwords
// do most of the wiggle-room work; this just catches the common tense/plural case.
function stem(t) {
  const m = t.replace(/(ings|ing|ed|es|s)$/, '');
  return m.length >= 3 ? m : t;
}

// Normalize a string to a list of content tokens: lowercase, strip punctuation,
// fold inflections, drop stopwords. Order-independent (the caller uses a set).
function normalizeTokens(s) {
  if (typeof s !== 'string') return [];
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ') // punctuation → space
    .split(/\s+/)
    .filter(Boolean)
    .map(stem)
    .filter((t) => t && !STOPWORDS.has(t));
}

// Jaccard overlap of the two token sets ∈ [0,1]. Two empties → 1 (degenerate
// match); one empty → 0 (nothing to match against). Used for TERMINAL items.
function tokenOverlap(a, b) {
  const A = new Set(normalizeTokens(a));
  const B = new Set(normalizeTokens(b));
  if (A.size === 0 && B.size === 0) return 1;
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter += 1;
  return inter / (A.size + B.size - inter); // |A∩B| / |A∪B|
}

// Directional coverage: the fraction of the TARGET's content tokens that also
// appear in the production ∈ [0,1]. Asymmetric on purpose (Scott #94 B — presence,
// not verbosity): extra words in the production don't lower it. Degenerate cases:
// empty target → 1 (no load-bearing words required); empty production → 0 (a
// non-production covers nothing, matching F11's "times out → not-correct").
function targetCoverage(production, target) {
  const P = new Set(normalizeTokens(production));
  const T = new Set(normalizeTokens(target));
  if (T.size === 0) return 1;
  let covered = 0;
  for (const t of T) if (P.has(t)) covered += 1;
  return covered / T.size;
}

// -----------------------------------------------------------------------------
// nearExactMatch(production, target) → 0..1   (#265, Scott 2026-08-11)
// -----------------------------------------------------------------------------
// "Did they write THIS sentence?" — the grader for a banked canonical recalled from
// memory. Deliberately NOT built on normalizeTokens: that pipeline drops stopwords and
// stems, which is right for coverage ("did the load-bearing ideas appear?") and wrong
// here. Near-exact means the actual words, in the actual order — dropping "the" or
// accepting "stands" for "standing" is not the trivial variance Scott named. His list is
// exactly punctuation, casing and commas, so those are exactly what gets normalized away.
//
// Score = 1 − (token edit distance ÷ target length), so a 20-token kernel tolerates one
// slip at 0.95 and a short one tolerates none. Word-level rather than character-level on
// purpose: a single wrong WORD should cost the same whether the word is long or short.
//
// AUDIT: O(n·m). Targets are ~15 tokens (the production canonical_text length), so this
// is trivial. It is not a general-purpose diff — do not point it at prose.
function normalizeNearExact(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")      // curly → straight, so a smart-quote keyboard isn't a miss
    .replace(/[“”]/g, '"')
    .replace(/[^\p{L}\p{N}'\s]/gu, ' ')   // punctuation → space (commas, dashes, periods)
    .split(/\s+/)
    .filter(Boolean);
}
function nearExactMatch(production, target) {
  const P = normalizeNearExact(production);
  const T = normalizeNearExact(target);
  if (T.length === 0) return 1;           // nothing banked to match ⇒ vacuously satisfied
  if (P.length === 0) return 0;
  // Word-level Levenshtein, single-row DP.
  let prev = Array.from({ length: P.length + 1 }, (_, i) => i);
  for (let i = 1; i <= T.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= P.length; j += 1) {
      cur[j] = T[i - 1] === P[j - 1]
        ? prev[j - 1]
        : 1 + Math.min(prev[j - 1], prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return Math.max(0, 1 - prev[P.length] / T.length);
}

// Score one speed item. Returns { correct, score, threshold } — the caller gates
// automaticity on `correct`.
//   - kind:'conceptual' (default) → directional coverage of the target's content
//     tokens (Scott #94 B: every load-bearing word).
//   - kind:'terminal' → strict near-exact key-match vs terminalThreshold (#94 D).
//
// `source` picks WHICH coverage bar a conceptual item is held to, because the two
// sources hand it targets of different kinds (#251):
//   - 'sharp' (default) → the learner's own crystallized sentence → coverageThreshold
//   - 'canonical'       → the banked kernel, written from memory → NEAR-EXACT (#265)
// Defaulting to 'sharp' keeps every pre-#251 call site on Scott's original ruling.
function checkSpeedItem(production, target, { kind = 'conceptual', source = 'sharp', config = DEFAULT_SPEED_CONFIG } = {}) {
  if (kind === 'terminal') {
    const threshold = config.terminalThreshold;
    const score = tokenOverlap(production, target);
    return { correct: score >= threshold, score, threshold };
  }
  // ?? not ||: a deliberate 0 threshold (accept anything) must not fall through to
  // the strict bar. A config that omits the canonical key falls back to the strict
  // one — the safe direction is "too hard," never "free pass."
  // #265: a CANONICAL target is graded near-exact, not by coverage. Different grader,
  // not just a different number — coverage asks "did every content word appear
  // somewhere?", which a learner can satisfy by writing the words in any order, padded
  // with anything. Writing the banked kernel from memory means writing THAT SENTENCE.
  if (source === 'canonical') {
    const threshold = config.canonicalNearExactThreshold ?? 0.95;
    const score = nearExactMatch(production, target);
    return { correct: score >= threshold, score, threshold };
  }
  const threshold = config.coverageThreshold;
  const score = targetCoverage(production, target);
  return { correct: score >= threshold, score, threshold };
}

module.exports = {
  checkSpeedItem,
  nearExactMatch,
  tokenOverlap,
  targetCoverage,
  normalizeTokens,
  stem,
  DEFAULT_SPEED_CONFIG,
};
