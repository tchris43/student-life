// probe-resume-messages.js — rebuild the model-facing `messages` array when a
// learner refreshes mid-scan. Pure function, no DOM, no fetch — testable in Node.
//
// Loaded via <script src="/probe-resume-messages.js"> in probe.html (global), and
// via require() in node:test. Dual-export at the bottom handles both, same shape as
// session-resume.js and probe-report-rows.js.
//
// ── WHY THIS EXISTS (2026-08-28) ─────────────────────────────────────────────
// The 2026-08-27 walk killed a scan and no one could see why. A mid-scan refresh
// LOOKED like it resumed — the previous question was on screen — and then every
// send came back "(Something went wrong. Please try again.)". Retry failed.
// Re-refreshing failed. Taylor: "I think it is dead." It was, permanently, and
// re-pasting the professor's link resumed straight back into the same dead scan.
//
// It was NOT auth. Supabase auth_logs show every server-side GET /user returning
// 200 across the whole failure window, and `generation_failures` is empty for it —
// so the request never reached the probe handler at all. It died at a gate.
//
// THE MECHANISM, in one line: `/transcript` drops the user-role "Begin." opener
// (db.js getProbeTranscriptForOwner) but KEEPS its assistant reply, so the replay
// hands back [assistant, user, assistant, ...]. probe.html poured that straight into
// `messages`, and server.js's message-sequence validator answers a history that does
// not start with the learner with 400 `message_sequence_invalid`. Deterministic:
// the same bad array is rebuilt on every reload, which is exactly why refreshing
// never recovered it.
//
// THIS IS THE THIRD RECURRENCE OF THAT VALIDATOR BUG. index.html already carries two
// local patches for it (the design-form seed at index.html:480, the dangling-user pop
// at index.html:2926). Rather than write a third one-off, the repair lives here as a
// named contract: whatever the transcript looks like, what leaves this function is
// always a legal history.
//
// ── THE TWO REPAIRS, and why each is the shape it is ─────────────────────────
//
// 1. LEADING ASSISTANT TURN -> re-insert the hidden "Begin." opener.
//    NOT "drop the assistant turn". That opener is the Prober's framing of the whole
//    scan ("I'm going to scan your understanding across a few areas...") and the model
//    should still see it said that. Prepending "Begin." reconstructs byte-for-byte the
//    array an un-refreshed tab holds, because begin() pushes exactly that string and
//    the server strips exactly that string back out. Same move index.html:480 made for
//    the design form: seed the user side rather than delete the assistant side.
//
//    "Begin." is not shown to the learner in either path, so nothing new appears on
//    screen. It is also never persisted from here: persistProbeExchange writes only
//    messages[messages.length - 1], so a prepended opener cannot reach the DB.
//
// 2. CONSECUTIVE SAME-ROLE TURNS -> merge them into one turn, joined by a blank line.
//    Belt and braces, and it is not hypothetical: loadPriorTurns filters out any turn
//    whose content is empty, so a single legacy empty-assistant row (probe-v2 refuses
//    to write those NOW, but older rows exist — see the AUDIT at probe-v2.js's persist)
//    collapses two user turns together and 400s the session in exactly the same way,
//    from the other direction.
//
//    MERGE, NOT DROP. Dropping would silently delete something the learner actually
//    typed; merging keeps every word and only changes how it is bundled. The learner's
//    own pane still renders the turns separately — this repair applies ONLY to the
//    array the model is sent.
//
// ── WHAT THIS DELIBERATELY DOES NOT DO ───────────────────────────────────────
// It does not mint, end, or otherwise touch a session. It cannot: it takes an array
// and returns an array. Recovery here is "rebuild the history correctly and let the
// existing session continue", which is why it needs no ruling on disclosed_mode,
// student_share_level, or any consent state — it reads none of them.
//
// It also does not repair a TRAILING assistant turn, which is the normal resting
// state of a resumed scan (the learner is looking at a question they have not
// answered). sendTurn pushes their answer after this runs, so the array is legal at
// send time. A history that is still assistant-final at send time would mean the
// learner sent nothing, and sendTurn refuses empty input.

/**
 * Rebuild the model-facing history from a replayed probe transcript.
 *
 * @param {Array<{role: string, content: string}>} prior - turns from
 *        GET /api/probe/v2/:sessionId/result's sibling /transcript, already
 *        filtered by the caller to non-empty user/assistant turns.
 * @returns {Array<{role: string, content: string}>} a history that always starts
 *        with a user turn and never repeats a role. Empty in, empty out.
 */
function buildResumeMessages(prior) {
  if (!Array.isArray(prior)) return [];

  // Keep only well-formed, non-empty turns. The caller already filters, but this
  // module is the contract — it must hold on its own, including for a future caller
  // that forgets to.
  const turns = prior.filter((t) => t
    && (t.role === 'user' || t.role === 'assistant')
    && typeof t.content === 'string'
    && t.content.trim());

  if (turns.length === 0) return [];

  const out = [];
  // Repair 1. The stripped "Begin." goes back on the front so the history opens with
  // the learner, which is what both /api/chat and Anthropic require.
  if (turns[0].role !== 'user') out.push({ role: 'user', content: 'Begin.' });

  // Repair 2. Fold any run of same-role turns into a single turn.
  for (const t of turns) {
    const last = out[out.length - 1];
    if (last && last.role === t.role) {
      last.content = last.content + '\n\n' + t.content;
    } else {
      out.push({ role: t.role, content: t.content });
    }
  }
  return out;
}

// Dual-export — Node gets module.exports; the browser gets `buildResumeMessages` as a
// plain global, because a top-level `function` in a classic <script> already IS one.
// Deliberately NOT `window.buildResumeMessages = ...`: session-resume.js and
// probe-report-rows.js both export this way and both are typecheck-clean, and naming
// `window` in a file that also runs under node is what makes them not be.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { buildResumeMessages };
}
