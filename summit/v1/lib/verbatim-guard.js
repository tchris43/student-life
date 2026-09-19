'use strict';

// ── Verbatim-copy guard for the Decomposer ──────────────────────────────────
//
// THE BUG (Taylor, 2026-09-19): the carve sometimes reproduces an exam question out
// of the uploaded source WORD FOR WORD instead of decomposing it. The learner is
// handed the assessment item itself, and a professor who sees their own exam come
// back out of Summit will not upload to it again.
//
// WHY THIS IS CODE AND NOT A PROMPT EDIT. The prompt already forbids it, twice —
// `prompts/agent_decomposer.md:120` ("never a copy, so it never appears on the real
// exam") and `:253` ("no seed copies an assessment item verbatim"). Per CLAUDE.md's
// prompt rule: when a rule is already stated and the model ignored it, more prose is
// the one technique known NOT to work. So the guard is deterministic — it reads the
// source and the output and reports, as a fact, which long spans were copied.
//
// WHAT IT DOES NOT DO: it does not block, retry, or edit anything. It answers a
// question. What the pipeline does with a positive is a separate ruling.
//
// AUDIT: the expensive direction of a wrong threshold is OVER-matching. A guard that
// fires on the shared technical vocabulary a carve is required to use would flag
// every carve, and if a caller ever wires it to a retry loop that becomes an upload
// that never completes. Eight words is deliberately long; raise it, never lower it,
// without re-running tests/verify/decompose-no-verbatim-copy.test.js.

// Above this the comparison is skipped entirely rather than run slowly. A source
// this size is already split upstream (lib/decompose-runner split/map-reduce), and
// a guard that can stall an upload is worse than the bug it guards.
const MAX_COMPARE_CHARS = 400_000;

const DEFAULT_MIN_WORDS = 8;

// Words, with their offsets into the original string, so a reported span can be
// sliced back out of the SOURCE with its real punctuation and capitalisation
// intact — a log line naming the copied sentence is the whole point of reporting
// spans rather than a boolean.
function tokenize(text) {
  const out = [];
  const re = /\S+/g;
  let m = re.exec(text);
  while (m) {
    out.push({ word: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length });
    m = re.exec(text);
  }
  return out;
}

function normalize(text) {
  return String(text).toLowerCase().replace(/\s+/g, ' ');
}

/**
 * The verbatim spans of `sourceText` that also appear in `outputText`.
 *
 * Returns [{ text, words }], longest first, where `text` is the span as it reads in
 * the SOURCE. [] means nothing at or above the threshold was copied — which is also
 * what an unreadable input returns, because "cannot tell" must never be reported as
 * "copied" and must never throw.
 *
 * Spans are MAXIMAL and non-overlapping: a copied sentence is reported once, at its
 * full length, rather than as every window inside it.
 */
function findVerbatimSpans(sourceText, outputText, { minWords = DEFAULT_MIN_WORDS } = {}) {
  if (typeof sourceText !== 'string' || typeof outputText !== 'string') return [];
  if (!sourceText.trim() || !outputText.trim()) return [];
  if (sourceText.length > MAX_COMPARE_CHARS || outputText.length > MAX_COMPARE_CHARS) return [];
  if (!Number.isInteger(minWords) || minWords < 1) return [];

  const words = tokenize(sourceText);
  if (words.length < minWords) return [];
  // Padded with spaces so a probe can require whole-word boundaries at both ends —
  // without it, "the same cell" would match inside "…the same cellar…".
  const haystack = ` ${normalize(outputText)} `;

  const spans = [];
  let i = 0;
  while (i + minWords <= words.length) {
    // Is the minimum-length window at i present at all? Cheapest possible reject,
    // and it is the answer for the overwhelming majority of positions.
    const windowText = words.slice(i, i + minWords).map((w) => w.word).join(' ');
    if (!haystack.includes(` ${windowText} `)) {
      i += 1;
      continue;
    }

    // Present — extend it as far as it stays present, so the span reported is the
    // whole copied passage rather than its first eight words.
    let end = i + minWords;
    let matched = windowText;
    while (end < words.length) {
      const grown = `${matched} ${words[end].word}`;
      if (!haystack.includes(` ${grown} `)) break;
      matched = grown;
      end += 1;
    }

    spans.push({
      text: sourceText.slice(words[i].start, words[end - 1].end),
      words: end - i,
    });
    // Skip past the whole span: the windows inside it are the same copy, not
    // additional evidence.
    i = end;
  }

  return spans.sort((a, b) => b.words - a.words);
}

/** The same answer as a yes/no, for a caller that only needs the flag. */
function copiesVerbatim(sourceText, outputText, opts) {
  return findVerbatimSpans(sourceText, outputText, opts).length > 0;
}

module.exports = { findVerbatimSpans, copiesVerbatim, DEFAULT_MIN_WORDS };
