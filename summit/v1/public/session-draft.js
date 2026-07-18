// =============================================================================
// session-draft.js — best-effort "don't lose my last answer" draft persistence.
//
// Problem (2026-07-17, Taylor): a chat turn only persists to the server as a
// user+assistant PAIR at END-of-turn (db.js _writeExchange). If the learner
// submits an answer and leaves/refreshes before the assistant reply completes,
// the turn never persists and their answer is gone — on resume the agent
// re-asks the question they already answered ("going back a little").
//
// This module is the SAFE, client-only half of the fix: stash the pending
// answer in localStorage the moment it's sent, restore it into the composer on
// resume, and clear it once the turn completes. It does NOT touch the server
// persistence path (which has silently dropped transcripts 3× — migrations 033,
// 047 — and is the wrong place to take on risk for a UX recovery).
//
// Scope / limits (by design):
//   - Same-browser only (localStorage doesn't travel across devices). The
//     cross-device, transcript-complete version (persist the user turn
//     server-side at send-time) is the logged follow-up "Fix A".
//   - Best-effort: every op is try/wrapped so private-mode / quota / disabled
//     storage degrades to today's behavior, never throws into the chat flow.
//
// The only load-bearing decision here is shouldRestoreDraft (pure + exported for
// unit tests): a stash that already made it into the transcript (turn actually
// completed, but 'done' didn't clear it — e.g. a crash) must NOT be re-restored,
// or the learner sees a phantom answer they already sent.
// =============================================================================
(function (global) {
  'use strict';

  // Per-session key so resuming session B never surfaces session A's draft.
  const keyFor = (sessionId) => 'summitDraft:' + sessionId;

  // Save the pending answer. Caller passes ONLY real user input (never the
  // synthetic 'Begin.' / '[begin design]' kickoffs).
  function stashDraft(sessionId, text) {
    try {
      if (sessionId && typeof text === 'string' && text.length) {
        localStorage.setItem(keyFor(sessionId), text);
      }
    } catch (e) { /* private mode / quota — best-effort */ }
  }

  // Clear the pending answer once the turn is known-complete (SSE 'done').
  function clearDraft(sessionId) {
    try {
      if (sessionId) localStorage.removeItem(keyFor(sessionId));
    } catch (e) { /* best-effort */ }
  }

  // PURE decision: should a stashed draft be restored into the composer given
  // the transcript that just loaded? Restore UNLESS the draft is already the
  // last user message in the loaded history — that means the turn actually
  // persisted (answer was NOT lost), so restoring would duplicate it.
  //
  // Counter-example (what a wrong impl looks like): "return !!draftText" —
  // always restore whenever a stash exists — would re-inject an answer the
  // learner already sent whenever 'done' failed to clear. The last-user compare
  // is what prevents that.
  function shouldRestoreDraft(draftText, loadedMessages) {
    if (!draftText) return false;
    const msgs = Array.isArray(loadedMessages) ? loadedMessages : [];
    let lastUser = null;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i] && msgs[i].role === 'user') { lastUser = msgs[i].content; break; }
    }
    return lastUser !== draftText;
  }

  // Read + decide + self-heal in one call: returns the draft text to prefill, or
  // null. If a stale (already-persisted) draft is found, it's cleared so it
  // can't linger and mis-fire on a later load.
  function restoreDraft(sessionId, loadedMessages) {
    try {
      if (!sessionId) return null;
      const draft = localStorage.getItem(keyFor(sessionId));
      if (!draft) return null;
      if (shouldRestoreDraft(draft, loadedMessages)) return draft;
      localStorage.removeItem(keyFor(sessionId)); // stale — turn had completed
      return null;
    } catch (e) {
      return null;
    }
  }

  const api = { stashDraft, clearDraft, shouldRestoreDraft, restoreDraft, keyFor };

  // Dual export: CommonJS for the node unit test, window global for index.html.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.SummitDraft = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
