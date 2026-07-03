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
  coverageThreshold: 1.0,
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

// Score one speed item. Returns { correct, score, threshold } — the caller gates
// automaticity on `correct`.
//   - kind:'conceptual' (default) → directional full coverage of the target's
//     content tokens vs coverageThreshold (Scott #94 B: every load-bearing word).
//   - kind:'terminal' → strict near-exact key-match vs terminalThreshold (#94 D).
function checkSpeedItem(production, target, { kind = 'conceptual', config = DEFAULT_SPEED_CONFIG } = {}) {
  if (kind === 'terminal') {
    const threshold = config.terminalThreshold;
    const score = tokenOverlap(production, target);
    return { correct: score >= threshold, score, threshold };
  }
  const threshold = config.coverageThreshold;
  const score = targetCoverage(production, target);
  return { correct: score >= threshold, score, threshold };
}

module.exports = {
  checkSpeedItem,
  tokenOverlap,
  targetCoverage,
  normalizeTokens,
  stem,
  DEFAULT_SPEED_CONFIG,
};
