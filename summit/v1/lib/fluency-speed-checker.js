// =====================================================================
// Fluency Mode — speed-round correctness checker (Spec C, TD4). PURE — no DB,
// no I/O, no LLM. Deterministic + instant.
// =====================================================================
// The speed round scores the learner's TIMED production against the target they
// drilled: for a conceptual link, their stored sharp sentence; for a terminal/
// recall item, its stored answer.
//
// LEXICAL/normalized, NOT embedding (engineering finding, flagged to Scott —
// supersedes the #81 "embedding" wording; awaiting Scott confirm). The target is
// the learner's SPECIFIC crystallized sentence and Scott's steer is TIGHT: accept
// close variants, REJECT a reworded paraphrase that keeps the gist but loses the
// precision. Embeddings score MEANING — they'd ACCEPT that paraphrase, fighting
// the strictness. Matching "close to a specific sentence" is a lexical problem.
//
// Two jobs, split:
//   - NORMALIZE absorbs the trivial diffs that would annoy the learner (case,
//     punctuation, whitespace, tense/plurals, articles/filler, word order) —
//     so they never reach the threshold.
//   - The THRESHOLD ([SCOTT]/#50-tunable config) judges only CONTENT tokens —
//     that's what enforces "tight": a reworded paraphrase has different content
//     tokens and fails.
//
// Correctness GATES speed (Scott ruling #3) — this decides `correct`; the caller
// (emit_speed_item) records latency only among correct items.
// =====================================================================
'use strict';

const DEFAULT_SPEED_CONFIG = {
  conceptualThreshold: 0.8, // content-token overlap to accept a conceptual link [SCOTT/#50]
  terminalThreshold: 0.95, // near-exact for terminal/recall key-match [SCOTT/#50]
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
// match); one empty → 0 (nothing to match against).
function tokenOverlap(a, b) {
  const A = new Set(normalizeTokens(a));
  const B = new Set(normalizeTokens(b));
  if (A.size === 0 && B.size === 0) return 1;
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter += 1;
  return inter / (A.size + B.size - inter); // |A∩B| / |A∪B|
}

// Score one speed item. kind: 'conceptual' (default) uses conceptualThreshold;
// 'terminal' uses the stricter terminalThreshold (near-exact key-match). Returns
// { correct, score, threshold } — the caller gates automaticity on `correct`.
function checkSpeedItem(production, target, { kind = 'conceptual', config = DEFAULT_SPEED_CONFIG } = {}) {
  const threshold = kind === 'terminal' ? config.terminalThreshold : config.conceptualThreshold;
  const score = tokenOverlap(production, target);
  return { correct: score >= threshold, score, threshold };
}

module.exports = {
  checkSpeedItem,
  tokenOverlap,
  normalizeTokens,
  stem,
  DEFAULT_SPEED_CONFIG,
};
