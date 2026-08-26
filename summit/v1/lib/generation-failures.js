// =====================================================================
// Recording the turns that didn't happen (shared-todo #282, migration 083).
// =====================================================================
// IN ONE LINE: when a generation fails and the learner sees "Something went wrong
// — try again", write one row saying what failed, so the next occurrence is
// diagnosable instead of invisible.
//
// THE FAILURE THIS EXISTS FOR: a live drill session on 2026-08-18 errored 3-4
// times in 40 minutes. Re-sending recovered each time. Afterwards there was
// nothing in the database to look at — message ids ran consecutive with no gap and
// no error row, because a failed generation was simply never written down. Four
// failures produced one accidental clue.
//
// ==== THIS IS AN INSTRUMENT, NOT A FIX ====
// #282 asks for two things: fix the root cause, and instrument it. This is the
// instrument, and it necessarily comes first — the root cause cannot be diagnosed
// from a database that does not record the failure. Shipping a fix first would
// mean guessing, and then having no way to tell whether the guess worked.
//
// ==== IT MUST NEVER MAKE THINGS WORSE ====
// Every function here is fire-and-forget and swallows its own errors. It runs
// inside catch blocks, on a request that is ALREADY failing, and the learner is
// waiting on the error response. A throw here would turn one failed turn into a
// crashed handler; a slow await would add the logging latency to an error the user
// is already staring at. So: never throw, never block, and never let a missing
// migration matter.
// =====================================================================
'use strict';

const { providerTag } = require('./llm-provider.js');

// Where a generation died. Coarse on purpose — the value has to be assignable from
// a catch block that often knows very little, and a taxonomy nobody can apply
// correctly is worse than four buckets everybody can.
const PHASE = {
  REQUEST: 'request',              // never got a stream back (auth, 4xx/5xx, connect)
  STREAM: 'stream',                // died mid-stream, after some or no output
  TOOL_DISPATCH: 'tool_dispatch',  // the model turn was fine; executing its tools failed
  PERSIST: 'persist',              // generated fine, could not be written down
};

// Pull whatever an Anthropic SDK error (or any thrown value) will give us. Written
// defensively because this runs on the unhappy path, where `err` is whatever
// happened to be thrown — including a string, or undefined.
function describeError(err) {
  if (err == null) return { errorName: null, errorMessage: null, statusCode: null };
  if (typeof err === 'string') return { errorName: 'string', errorMessage: err, statusCode: null };
  const status = err.status ?? err.statusCode
    ?? (err.response && err.response.status) ?? null;
  return {
    errorName: err.name || err.constructor?.name || null,
    // NOT truncated. The provider's own words are the entire point of the row, and
    // a message cut at 200 chars is exactly the kind of frugality that makes the
    // next incident undiagnosable all over again.
    errorMessage: typeof err.message === 'string' ? err.message : String(err),
    statusCode: typeof status === 'number' ? status : null,
  };
}

// -----------------------------------------------------------------------------
// recordGenerationFailure — one row, fire-and-forget.
//
// `deps.db` must expose insertGenerationFailure. Passing db in (rather than
// requiring it) keeps this module pure enough to unit-test without Supabase.
//
// Returns a promise that ALWAYS resolves, so a caller may await it or ignore it.
// Callers on the request path should ignore it: the learner is waiting.
// -----------------------------------------------------------------------------
function recordGenerationFailure(deps, {
  sessionId = null,
  userId = null,
  endpoint = null,
  agent = null,
  model = null,
  phase = null,
  error = null,
  attempt = null,
  systemPromptChars = null,
  meta = null,
} = {}) {
  try {
    const db = deps && deps.db;
    if (!db || typeof db.insertGenerationFailure !== 'function') return Promise.resolve(false);

    const { errorName, errorMessage, statusCode } = describeError(error);

    // Always log to the console too, even when the DB write works. Render's log
    // is the thing someone actually looks at during an incident, and a row nobody
    // knows to query is not much better than no row.
    console.error(
      `[GENERATION-FAILURE] endpoint=${endpoint || '?'} phase=${phase || '?'} `
      + `session=${sessionId || '?'} model=${model || '?'} status=${statusCode ?? '-'} `
      + `${errorName || ''}: ${errorMessage || ''}`,
    );

    return Promise.resolve(db.insertGenerationFailure({
      sessionId,
      userId,
      endpoint,
      agent,
      model,
      // Same convention as migration 077: NULL means Anthropic. Read from the
      // environment here rather than threaded through every call site, exactly as
      // db.js does for messages — one request is served by one provider.
      provider: providerTag(),
      phase,
      errorName,
      errorMessage,
      statusCode,
      attempt,
      systemPromptChars,
      meta,
    })).catch((e) => {
      // The migration may not be applied yet, or the DB may be the thing that is
      // down. Either way this is the last place that should escalate.
      console.error(`[GENERATION-FAILURE] could not be recorded: ${e && e.message}`);
      return false;
    });
  } catch (e) {
    console.error(`[GENERATION-FAILURE] recorder threw: ${e && e.message}`);
    return Promise.resolve(false);
  }
}

// What stands in for the assistant turn when a generation died before producing
// one, so the learner's question is still written down instead of vanishing.
//
// NOT '': recordChatExchange always inserts the PAIR, and an empty assistant
// message is re-sent on every later turn and rejected by Anthropic, which bricks
// the session permanently (probe-v2-aff5e753 msg 14680).
//
// It lives HERE, not in probe-v2.js, because db.countProbeExchanges must
// recognise these rows to keep them OUT of the scoring gate (Taylor ruled
// 2026-08-26). Two copies of the string in two files is exactly the drift that
// would put failed turns back into the count silently.
const TURN_FAILED_MARKER = '(No reply - this turn failed. The learner saw an error message here.)';

module.exports = { recordGenerationFailure, describeError, PHASE, TURN_FAILED_MARKER };
