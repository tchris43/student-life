// =====================================================================
// seed-code-format.js — making code in a probe question survive the trip
// to the learner's screen (PILOT_SCOPE blocker #2, 2026-08-31).
// =====================================================================
// IN ONE LINE: a code-bearing seed arrives as a collapsed paragraph, so fence it
// before the Prober ever sees it.
//
// ==== WHY IT ARRIVES COLLAPSED ====
// public/probe.html renders every assistant turn through marked.parse(). Markdown
// treats consecutive non-blank lines as ONE paragraph: indentation is discarded and
// line breaks vanish. So an unfenced C listing reaches the learner as a single
// run-on sentence. The Prober reproduces its seed problem as written, so whatever
// the payload holds is what the learner reads.
//
// ==== TWO SEPARATE CAUSES, AND BOTH ARE LIVE ====
//  1. The seed schema HAS a dedicated `code` field (probe-v2.js DECOMPOSE_TOOL,
//     todo #122) and sealProberPayload — an allowlist — never forwarded it. The
//     Prober has therefore never once received it, while decomposition-view.html
//     has rendered a `.seed-code` block for it the whole time.
//  2. Every code-bearing seed in the live DB (os, malloclab, Concurrency_review)
//     leaves `code` empty and inlines the listing into `problem`, unfenced.
//     Forwarding the field alone fixes nothing that is actually stored today.
//
// So this handles both: forward-and-fence the field, and fence a listing found
// inline in the problem text.
//
// ==== WHY DETERMINISTIC, NOT A PROMPT RULE ====
// Prompt content is on the mandatory-stop list, and the same call was already made
// one function over: stripSeedInstructionTail (probe-v2.js) exists because three
// MEASURED prompt attempts failed (agent_fix_attempts 60/1, 60/2, 60/3) and only
// removing the text worked. Fencing is strictly safer than that precedent — it
// deletes nothing. Its worst failure is a prose paragraph rendered in monospace;
// the strip's worst failure was deleting part of the question.
//
// ==== THE HONEST FLOOR ====
// looksLikeCodeLine is a heuristic over LLM prose. It will miss a listing written
// in a language whose lines carry none of these markers (pseudocode in plain
// English, a bare SQL SELECT), and it deliberately refuses to fence a single
// isolated line. It raises the floor; the root fix is the Decomposer populating
// `code` (Scott's prompt, PILOT_SCOPE blocker #3), at which point path 1 carries
// everything and path 2 goes quiet on its own.
'use strict';

const FENCE = '```';

// Language keywords that OPEN a statement. Anchored to the start of the line so a
// sentence merely CONTAINING the word ("Explain if the base case is removed") is
// not caught — only a line that begins with it.
const CODE_OPENERS = /^\s*(?:def|class|struct|enum|union|typedef|public|private|protected|static|final|void|int|char|short|long|float|double|bool|boolean|string|unsigned|const|let|var|func|fn|function|return|if|else|elif|for|while|switch|case|break|continue|import|from|package|namespace|using|new|delete|try|catch|throw|throws|async|await|yield|lambda|end|do|then)\b/;

// Preprocessor / directive lines.
const CODE_DIRECTIVE = /^\s*#\s*(?:include|define|pragma|ifdef|ifndef|endif|import)\b/;

// A line made of nothing but structural punctuation — `}`, `);`, `],`. Never prose.
const PUNCT_ONLY = /^\s*[{}[\]();,:]+\s*$/;

// ASCII ART — a maze grid, a box diagram, a stack drawing. It is not code, but it
// has exactly the same failure: marked.parse() collapses it into a sentence, and a
// CS111 maze trace is meaningless once its rows are joined. Recognised by SHAPE:
// only wall/box characters, digits, uppercase letters and spaces, and no lowercase
// word — which is what keeps a markdown table row ("| State | 0 | 1 |", lowercase
// q0) and ordinary prose out. Three characters minimum so a stray "##" is not art.
const ASCII_ART = /^[#|+\-*.=_/\<>^v\s0-9A-Z]{3,}$/;
const HAS_ART_CHAR = /[#|+]/;

// Operators that essentially never appear in exam prose.
const CODE_OPERATORS = /(?:->|=>|==|!=|<=|>=|\+\+|--|\+=|-=|\*=|\/=|&&|\|\||::|<<|>>)/;

// A natural-language sentence: begins with a letter, ends in sentence punctuation,
// and runs to several words. This is the OVERRIDE — it fires before the code rules,
// so "If the base case is removed, what goes wrong?" stays prose despite opening
// with `if`. Lines carrying a statement terminator (`;`) or a brace are exempt from
// the override, because those are code even when they end in a period.
const SENTENCE = /^[A-Za-z][^\n]*[.!?]$/;

// A leading list marker — "(a) ", "1. ", "iii) ". Seed problems are FULL of these,
// and without stripping the marker the sentence override never fires: the line
// starts with a digit or a parenthesis instead of a letter, so a numbered PROSE list
// falls through to the indented-punctuation rule and gets fenced as code. That is
// the one false positive the live corpus actually produces — probe_materials 'os',
// the "1. P_parent calls fork(), creating P_child." sequence.
const LIST_MARKER = /^\(?[0-9a-zA-Z]{1,3}[).]\s+/;

function looksLikeCodeLine(line) {
  if (typeof line !== 'string') return false;
  const t = line.trim();
  if (!t) return false;

  if (PUNCT_ONLY.test(t)) return true;
  if (ASCII_ART.test(t) && HAS_ART_CHAR.test(t)) return true;
  if (CODE_DIRECTIVE.test(t)) return true;
  if (t.startsWith(';') || t.startsWith('//') || t.startsWith('/*')) return true;

  const hasStatementMarker = t.endsWith(';') || t.endsWith('{') || t.endsWith('}');

  // The prose override. A sentence that carries no statement marker is prose, full
  // stop — this is what keeps "The allocator calls free() on the block." out.
  const sentenceBody = t.replace(LIST_MARKER, '');
  if (!hasStatementMarker && SENTENCE.test(sentenceBody) && sentenceBody.split(/\s+/).length >= 4) return false;

  if (hasStatementMarker) return true;
  if (CODE_OPENERS.test(t)) return true;
  if (CODE_OPERATORS.test(t)) return true;

  // An INDENTED line that survived the prose override and carries code punctuation.
  // Indentation is itself signal here: a seed's prose is written flush-left, and a
  // listing's continuation lines are the ones that most need to keep their shape.
  if (/^\s{2,}/.test(line) && /[;{}()=<>*/[\]]/.test(t)) return true;

  return false;
}

function hasFence(text) {
  return typeof text === 'string' && text.includes(FENCE);
}

// fenceInlineCode — wrap each contiguous run of >= 2 code lines in a fence, in
// place. PURE. Adds delimiter lines and changes nothing else: every original
// character survives, indentation included.
//
// The RUN THRESHOLD is the safety property. A single line containing a brace is
// prose far more often than it is a listing ("the empty set is written {}"), so one
// line is never fenced on its own. A real listing is always several lines.
function fenceInlineCode(problem) {
  if (typeof problem !== 'string') return problem;
  // Already fenced → the author (or a previous pass) has said how this renders.
  // Never nest, never second-guess it.
  if (hasFence(problem)) return problem;

  const lines = problem.split('\n');
  const out = [];
  let i = 0;
  let fenced = false;

  while (i < lines.length) {
    if (!looksLikeCodeLine(lines[i])) { out.push(lines[i]); i += 1; continue; }
    let j = i;
    while (j < lines.length && looksLikeCodeLine(lines[j])) j += 1;
    if (j - i >= 2) {
      out.push(FENCE, ...lines.slice(i, j), FENCE);
      fenced = true;
    } else {
      out.push(...lines.slice(i, j));
    }
    i = j;
  }

  // Return the ORIGINAL string when nothing fenced, so a no-op is byte-identical
  // rather than a re-join that could normalise a line ending.
  return fenced ? out.join('\n') : problem;
}

// fenceBlock — wrap a whole snippet. No language tag: guessing one wrong is worse
// than none, and an untagged fence still renders as a code block everywhere.
function fenceBlock(code) {
  if (typeof code !== 'string' || !code.trim()) return null;
  if (hasFence(code)) return code;
  return `${FENCE}\n${code.replace(/^\n+|\n+$/g, '')}\n${FENCE}`;
}

// formatSeedForProber — the whole transform for one seed, applied at the moment the
// payload is formatted for the Prober. PURE; never mutates the input.
//
// Returns only the two fields it owns: the caller spreads them over the rest of the
// sealed seed. `code` is OMITTED, not emptied, when there is none — an empty string
// would announce that a snippet exists and was withheld, which is exactly the
// convention the answer-seal one function over relies on.
function formatSeedForProber(seed) {
  if (!seed || typeof seed !== 'object') return seed;
  const problem = fenceInlineCode(seed.problem);
  const code = fenceBlock(seed.code);
  return code === null ? { problem } : { problem, code };
}

module.exports = { looksLikeCodeLine, fenceInlineCode, fenceBlock, formatSeedForProber, hasFence };
