// auto-continue.js — client-side auto-continuation logic.
// Pure functions, no DOM, no fetch — testable in Node.
//
// Two functions:
//   shouldAutoContinue    — decide whether to auto-continue BEFORE sending a message
//   buildContinuationState — build the new conversation state after auto-continue fires
//
// Loaded via <script src="/auto-continue.js"> in index.html (globals),
// and via require() in node:test for unit tests. Dual-export pattern at
// the bottom of the file handles both.

// AUDIT: Predictive pre-send check.
// Formula: existing + new + max_response + server_context >= server_cap.
// The max_response term is load-bearing — without it, a "tipover" exchange
// (current at 89%, next send + response pushes to 105%) would slip past.
// Comparison is >= (fires AT the cap) not > because chars are an approximation
// of tokens; erring early is safer than erring late.
function shouldAutoContinue({
  conversationHistory,
  newUserMessage,
  serverSideContextChars,
  serverCapChars,
  maxResponseChars,
}) {
  const existingChars = (conversationHistory || []).reduce(
    (sum, m) => sum + (typeof m.content === 'string' ? m.content.length : 0),
    0,
  );
  const newChars = newUserMessage ? newUserMessage.length : 0;
  const contextChars = serverSideContextChars || 0;
  const responseChars = maxResponseChars || 0;

  const projectedTotal = existingChars + newChars + contextChars + responseChars;
  return projectedTotal >= serverCapChars;
}

// AUDIT: Continuation state builder.
// When summaryText is present, produces a 2-entry conversationHistory so the
// new session picks up exactly where the old one left off — a user message
// prefixed with [CONTINUATION carrying the summary, and an assistant ack.
// When summaryText is empty/null (e.g. /api/session/continue-summary failed),
// returns an empty history + a non-null warning. The caller displays the
// warning so the user KNOWS context was lost — silent context loss is the
// failure mode we want to prevent.
const CONTINUATION_PREFIX =
  '[CONTINUATION — this session is a seamless continuation of a previous one. ' +
  'Here is the structured context from where we left off. Resume from exactly this point. ' +
  'Do NOT re-introduce yourself or re-ask what the learner is studying.]\n\n';

const CONTINUATION_ACK =
  "I'm with you — let's pick up right where we were. Go ahead.";

const CONTEXT_LOST_WARNING =
  'Context could not be preserved — starting a fresh session. ' +
  'Your previous progress and understanding were not carried over.';

function buildContinuationState({ summaryText }) {
  // AUDIT: Treat whitespace-only summaries as empty. `!summaryText` alone
  // would let '   ' or '\n' pass through, producing a [CONTINUATION prefix
  // with blank content — Claude would re-introduce itself despite the
  // instructions. Bug found via pre-debugging walkthrough 2026-04-22.
  if (!summaryText || !summaryText.trim()) {
    return {
      newHistory: [],
      warning: CONTEXT_LOST_WARNING,
    };
  }
  return {
    newHistory: [
      { role: 'user', content: CONTINUATION_PREFIX + summaryText },
      { role: 'assistant', content: CONTINUATION_ACK },
    ],
    warning: null,
  };
}

// Dual-export — browser gets globals, Node gets module.exports.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { shouldAutoContinue, buildContinuationState };
}
