// Headless project decompose — shared-todo #256 (pipeline re-order, Scott 2026-08-07).
//
// WHAT THIS IS
// The Master-Decomposer, run at PROJECT CREATION, from the source alone, before any
// learner conversation exists. Scott's #256: "the Decomposer must run BEFORE anyone
// speaks to the learner, reading the source alone, blind to any mastery standard."
// Today the carve happens inside the design chat handler — after Intake, on a session
// whose transcript already contains the learner's standard — which is exactly the
// standard-dependent carve #256 reverses (it un-wires contract #197).
//
// WHY A SEPARATE MODULE rather than making handleDesignChat run headless (Taylor ruled
// 2026-08-10): that handler needs a session, a phase, an SSE stream and a transcript,
// and it carries the #187 cost-loop guard, the #255 re-commit guard and the map-reduce
// state machine. None of that applies here, and restructuring it would put all of it at
// risk to buy nothing. This module reuses the shared pieces — the context builder, the
// chunk planner, the #258 validator, the atomic db writes — and owns a plain loop.
//
// THE FALLBACK IS WHAT MAKES THIS SAFE. The in-handler decompose gate is untouched: if
// this background run never happens, dies mid-way, or loses its process to a deploy, the
// Architect stage still decomposes on demand exactly as it does today. So this is a WARM
// START, not a promise the system has to keep. Nothing here is allowed to throw into the
// caller — the worst outcome is the pre-#256 behavior.
//
// LATENCY (the reason it runs at creation): chunks run back-to-back IN THIS PROCESS, with
// no browser round-trip between them. Chunks stay SEQUENTIAL on purpose — each one is
// handed the skeleton of what earlier chunks produced, which is what lets it write
// depends_on against a unit from a chapter it never read. Running them concurrently would
// make cross-chunk dependencies inexpressible; the fix for that is a global index pass
// (shared-todo #262), not removing the carry-forward.
'use strict';

const crypto = require('node:crypto');   // #273 — hashing the source the attempt budget was reset for
const { planChunks } = require('./source-truncate.js');
// #285 — the standing leaf keep/reject pass. Inert unless LEAF_TRIAGE_ENABLED=1
// AND prompts/agent_leaf_triage.md exists (Scott authors it).
const { triageDecomposition } = require('./leaf-triage.js');
const {
  buildDesignContextBlock,
  RECONCILE_INSTRUCTION,
  loadDesignPrompt,
} = require('./curriculum-designer.js');

// Shared with server.js and the diff rig (lib/decompose-tool-schema.js, 2026-08-14).
// The name and description used to be literals here and in curriculum-designer.js;
// a comparison harness that sent a slightly different description would be measuring
// its own drift and reporting it as a prompt effect.
const {
  DECOMPOSE_SOURCE_TOOL_NAME,
  DECOMPOSE_SOURCE_TOOL_DESCRIPTION,
} = require('./decompose-tool-schema.js');

// The turn's only user message. DELIBERATELY content-free: the source, the chunk window
// and the carry-forward all arrive through the system context block, and there is no
// transcript to draw on. This is the standard-blindness of #256 made structural rather
// than promised — there is no learner conversation in scope to leak a mastery standard
// from, so no prompt wording has to hold that line.
const DECOMPOSE_USER_MESSAGE = 'Decompose the source material in your context now.';

// In-process guard against a double fire (create + an immediate retry, or two requests
// racing on one project). Not a distributed lock and not trying to be one — on a
// multi-instance deploy two instances could still both run, and the loser's write is an
// idempotent overwrite of the same carve, not corruption. The real protection against
// wasted work is the already-decomposed check below.
const _inFlight = new Set();

// -----------------------------------------------------------------------------
// FAILURE BUCKETS (#263) — the single source of truth for what a reason MEANS.
// -----------------------------------------------------------------------------
// Taylor ruled these 2026-08-11. Deliberately in JS and not in the database (see
// migration 075's header): the sort is a product ruling about what a learner is shown,
// and it should be movable without a migration and a backfill.
//
//   transient  — retry. The server auto-retries twice before the learner sees anything;
//                after that they get a button.
//   actionable — the learner must change their material. NEVER auto-retried, and never
//                given a retry button, because retrying cannot help.
//   internal   — our config bug. NEVER given a retry button: retrying loops forever.
//                Taylor called this the bucket he most wanted right — it is the
//                difference between a learner clicking retry twice and thirty times.
const TRANSIENT_REASONS = new Set([
  'model_failed',          // Anthropic 429 / overloaded / network
  // A carve whose model stream went silent past MODEL_STREAM_IDLE_TIMEOUT_MS and was
  // aborted. Transient for the same reason 'model_failed' is: a stalled stream is a
  // network event, not a statement about the learner's material, and the next draw
  // usually completes.
  'model_timeout',
  'process_lost',          // a deploy took the process mid-carve (synthesized, not returned)
  'precheck_read_error',
  'source_read_error',
  'store_failed',
  'no_tool_call',
  'empty_decompose',
  // MOVED FROM actionable → transient, Taylor ruled 2026-08-14, on measurement.
  //
  // The bucket encodes one claim: "retrying cannot help." That was believed of an
  // invalid payload because the gate rejecting it looked like a statement about the
  // learner's material. It is not — it is usually a statement about the Decomposer's
  // sampling. Measured the same day on project de4deae2 (econ v7, 5,619 chars): the
  // SAME published prompt on the SAME bytes returned nothing twice and then produced
  // a clean 8-unit carve on the third draw. Production that day: 5 ready, 2 failed,
  // 1 succeeded only on its third attempt.
  //
  // While this sat in `actionable`, econ v6 and V3 both died on attempt ONE and their
  // learner was told to change a file that was fine, with no retry offered — the exact
  // outcome the actionable bucket exists to produce, aimed at the wrong cause.
  //
  // COST OF BEING WRONG THIS WAY: up to two extra Opus carves on material that really
  // is malformed. COST OF THE OLD SETTING: a paying learner blocked at upload and told
  // it was their fault. Taylor took the first.
  //
  // AUDIT: this makes a genuinely-malformed source cost 3 full carves before failing.
  // 'truncated' deliberately stays ACTIONABLE — that one IS a statement about the
  // material (it is too big), and retrying it really cannot help.
  'decomposition_invalid',
]);
const ACTIONABLE_REASONS = new Set([
  'truncated',             // blew the output cap — genuinely about the material's size
]);
const INTERNAL_REASONS = new Set([
  'no_prompt',
  'validator_unwired',
  'flag_off',
  'context_failed',
  'bad_arguments',
  'no_model_dep',
]);

// Reasons that are NOT failures and must never write a 'failed' status.
const NON_FAILURE_REASONS = new Set([
  'already_decomposed',    // someone else already stored a carve — that is success
  'no_source',             // a source-less project is a legitimate shape (AC2 design)
  'already_in_flight',     // another run owns it; that run writes the status
  'precheck_read_error_skip', // reserved; see AUDIT below
]);

// bucketForReason — 'transient' | 'actionable' | 'internal'.
//
// AUDIT: an UNKNOWN reason falls to 'internal', not 'transient'. An unenumerated
// reason means a code path nobody classified — that is our bug, and the safe failure
// is "tell the learner it's on us" rather than handing them a retry button that may
// loop forever on something retrying cannot fix. The cost of being wrong this way is a
// recoverable support ticket; the other way is a learner clicking retry thirty times.
function bucketForReason(reason) {
  if (TRANSIENT_REASONS.has(reason)) return 'transient';
  if (ACTIONABLE_REASONS.has(reason)) return 'actionable';
  return 'internal';
}

// How long a 'running' row may sit un-updated before we call it process loss. The carve
// is a sequence of forced 32k Opus calls and a long source can legitimately run for
// several minutes with no write between chunks, so this is deliberately generous — a
// too-short value would report a HEALTHY run as dead and let a learner start a second
// one on top of it.
const STALE_RUNNING_MS = 15 * 60 * 1000;

// How often a live run rewrites its own row (migration 101). Every write refreshes
// decompose_updated_at, which is the clock the staleness check above reads — so this
// is not a second liveness signal, it is the FIRST one. Before it, the only writes a
// run made were at its start and its end, and a 296-second Opus call in between looked
// exactly like a dead process.
//
// 30s is chosen against the model call, not the DB: it is the longest gap that still
// gives four beats inside a two-minute verdict. Ten heartbeats per typical carve is
// ten single-row UPDATEs, which is nothing next to a $0.45 model call.
const HEARTBEAT_MS = 30 * 1000;

// How long the carve's model stream may go COMPLETELY SILENT before it is abandoned
// (2026-09-04). An idle timeout, not a call ceiling — the distinction is load-bearing:
//
//   * The Anthropic SDK already applies a 600000ms REQUEST timeout by default
//     (BaseAnthropic.DEFAULT_TIMEOUT), so a 10-minute call ceiling here would have been
//     a no-op dressed as a fix.
//   * That request timer is cleared the moment RESPONSE HEADERS arrive, before the SSE
//     body streams (client.js fetchWithTimeout clears it in a finally around the fetch).
//     A stream that opens and then stalls is unbounded under it — and that is the shape
//     of the 2026-09-04 hang on project 650df0e5: attempt 2 wrote 'running', spent an
//     attempt, produced no token_usage row, and was never heard from again. A missing
//     usage row proves the call never COMPLETED (the row is written after finalMessage
//     resolves); it does NOT prove the call was never made, and those two need opposite
//     fixes.
//
// So this measures SILENCE BETWEEN STREAM EVENTS, which Anthropic keeps non-silent with
// periodic pings even during long thinking. 90 seconds is generous by a wide margin
// against a healthy call — the successful carve measured on 2026-09-04 ran 296 seconds
// end to end and was never quiet for anything close to this — while cutting a genuinely
// dead stream in a minute and a half instead of never.
//
// WORST-CASE WAIT — settled 2026-09-08, see MAX_TIMEOUT_ATTEMPTS below. A stalling
// endpoint no longer costs the full MAX_AUTO_ATTEMPTS; it stops after two.
//
// RAISED 90s -> 180s AND MADE CONFIGURABLE (Taylor 2026-09-11, shared-todo #361).
//
// WHAT THE ROWS SHOWED. Scott could not carve Isaiah 53 across 19 attempts. Every
// failure was `model_timeout` at 301-316 SECONDS of model time (decompose_diag.
// timings_ms.model on projects 69298385, 32423447, ee7a1110, 3635c086) — while a
// carve that SUCCEEDED on 2026-09-10 (project 2767e9e2) ran 343,811ms. So nothing
// was hitting a ceiling: the watchdog was aborting live generations. Subtract the
// 90s window and real streaming stopped at ~210-225s, four times, tightly clustered.
//
// MEASURED AND SETTLED, 2026-09-11. The comment above this one asserted that the
// periodic pings keep a healthy stream non-silent, so 90s of total quiet had to mean a
// DEAD stream. THAT ASSUMPTION IS FALSE, and it is what made this bug so hard to see.
//
// A real Isaiah 53 carve was run against the 180s window and SUCCEEDED — 5 units, 8
// links, 187.9s of model time, 5,748 stream events — and its longest single silence was
// 117,496 ms. Just under two minutes with no SSE frame at all, in the middle of a call
// that was working perfectly. The old 90s window would have aborted that exact call.
// So Opus 5 on a long forced-tool turn really does go quiet for minutes at a stretch,
// the pings do not arrive throughout, and the 301-316s cluster was simply where the
// generation reached its longest think and the watchdog was waiting with a knife.
//
// THE MARGIN IS THINNER THAN IT LOOKS. 117s of the 180s budget is already gone on a
// carve that went well — only ~63s of headroom on the one sample we have. If a denser
// source turns up and stalls again, the evidence to raise this further is
// decompose_diag.stream.max_gap_ms, NOT another guess.
//
// Do not read a green run as "solved" without checking decompose_diag: `stream` says how
// close a SUCCESS came to the limit, `stalls` says where a FAILURE gave up.
//
// WHAT IT COSTS THE LEARNER — the honest number, corrected 2026-09-11 after the first
// draft of this comment counted only the idle windows and forgot the streaming in front
// of them. An aborted attempt is streamed-time PLUS the window, so at the measured ~210s
// of streaming an attempt goes from ~300s to ~390s. Two attempts plus the 30s backoff:
//
//     before   2 x (210 + 90)  + 30  = ~10.5 minutes
//     after    2 x (210 + 180) + 30  = ~13.5 minutes
//
// Three extra minutes on a scheduled run, not the "3 to 6" the first draft claimed.
// MAX_TIMEOUT_ATTEMPTS is what keeps that bounded at all, and whether 13.5 minutes is
// still an acceptable wait is a live question on the row — see the AUDIT there.
//
// Env-overridable so this can be tuned against a real stall without a deploy — the whole
// point of the experiment is that the right number is not yet known.
//
// CLAMPED, because the two ways an operator gets this wrong both present as bugs rather
// than as configuration errors:
//   * `DECOMPOSE_IDLE_TIMEOUT_MS=180` — the seconds-for-milliseconds slip anyone tuning
//     "180" would make — would arm a 180ms watchdog, abort every carve almost instantly,
//     report model_timeout, and block uploads at the 409 gate looking EXACTLY like the
//     bug this change exists to fix.
//   * A value in the tens of minutes re-creates the 2026-09-04 unbounded hang through a
//     perfectly legal-looking number.
// Out-of-range and unparseable values fall back to the default and say so loudly. Falling
// back rather than throwing is deliberate: a typo in a Render env var must not take the
// carve out entirely, and an unbounded stream is the hang this timer exists to end.
const DEFAULT_MODEL_STREAM_IDLE_TIMEOUT_MS = 180 * 1000;
const MIN_MODEL_STREAM_IDLE_TIMEOUT_MS = 30 * 1000;
const MAX_MODEL_STREAM_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const MODEL_STREAM_IDLE_TIMEOUT_MS = (() => {
  const rawEnv = process.env.DECOMPOSE_IDLE_TIMEOUT_MS;
  if (rawEnv === undefined || rawEnv === '') return DEFAULT_MODEL_STREAM_IDLE_TIMEOUT_MS;
  const raw = Number(rawEnv);
  const ok = Number.isFinite(raw)
    && raw >= MIN_MODEL_STREAM_IDLE_TIMEOUT_MS
    && raw <= MAX_MODEL_STREAM_IDLE_TIMEOUT_MS;
  if (!ok) {
    console.error(
      `[decompose-runner] DECOMPOSE_IDLE_TIMEOUT_MS=${JSON.stringify(rawEnv)} is outside `
      + `${MIN_MODEL_STREAM_IDLE_TIMEOUT_MS}-${MAX_MODEL_STREAM_IDLE_TIMEOUT_MS}ms `
      + `(is it in seconds?) — using ${DEFAULT_MODEL_STREAM_IDLE_TIMEOUT_MS}ms`,
    );
    return DEFAULT_MODEL_STREAM_IDLE_TIMEOUT_MS;
  }
  return raw;
})();

// The SHORT window, used only for a row that has proven it comes from a heartbeating
// process (migration 101: decompose_diag.hb >= 1). The 15 minutes above is generous
// because a healthy carve used to be SILENT for minutes at a time — there was no write
// between chunks, so "quiet" and "dead" looked identical and the window had to be sized
// for the longest legitimate silence. A heartbeat removes that ambiguity: a live run
// now rewrites its row every HEARTBEAT_MS, so quiet for two minutes means dead.
//
// Sized at SIX missed beats, not one: a failed status write is swallowed by design
// (db.js never throws from setProjectDecomposeStatus), so a Supabase write outage looks
// from the outside exactly like a dead process — the run is fine, its evidence is not.
// One blip must not be enough to declare a running $0.45 carve dead and let the learner
// start a second one on top of it.
//
// Widened from four beats to six on 2026-09-08 (Taylor's call). Four covered a single
// dropped write; six covers a ~2.5-minute write outage, which is the realistic shape of
// the event — Supabase degradations last minutes, not seconds. The cost of being wrong
// is asymmetric and that is what sizes this: reaping LATE costs a learner one extra
// minute of spinner, while reaping EARLY costs a duplicate $0.45 Opus call charged to
// their $10 monthly cap AND abandons a carve that was about to succeed. Three minutes
// is still five times faster than the fifteen this replaces for the case it exists for.
//
// AUDIT: this is opt-in BY EVIDENCE, never by a version flag. A row with no `hb` keeps
// STALE_RUNNING_MS — which covers every row written before migration 101 deployed, and
// every row written by an older instance during a rolling deploy. A mixed fleet
// therefore cannot false-reap: the worst case is the old 15-minute wait.
const STALE_RUNNING_HEARTBEAT_MS = 6 * HEARTBEAT_MS;

// Total attempts the SERVER will make on its own: the initial run plus two retries.
const MAX_AUTO_ATTEMPTS = 3;

// ...except for a STALLED STREAM, which gets two attempts, not three (Taylor's call,
// 2026-09-08 — this is the "how long may a learner wait" decision the idle timeout
// deliberately left open).
//
// The retry ladder above is sized for a 429: a rate limit retried at 30s almost always
// clears, so spending a third attempt on it is worth the money. A 'model_timeout' is a
// different animal wearing the same 'transient' label. It means the stream OPENED and
// then went silent for ninety seconds — the request was accepted and the generation
// died mid-flight. Nothing about waiting 30 more seconds makes that likelier to work,
// and the evidence for retrying it at all is much weaker than for a 429.
//
// The cost side is what decides it. Every attempt is a fresh ~$0.45 Opus call billed to
// the learner's $10 monthly cap, and since #263 there is no mid-run persistence — a
// retry restarts from chunk 0 and repays the whole thing. Three attempts against a
// persistently stalling endpoint is ~$1.35 and ~6 minutes, which is 13% of a
// subscriber's month spent proving a provider is down.
//
// So: stop at two, and hand the learner the retry button instead. Worst case becomes
// ~$0.90 and ~3.5 minutes, and the third attempt still EXISTS — it is just the
// learner's to spend deliberately rather than the server's to spend on their behalf.
// MAX_TOTAL_ATTEMPTS still bounds what those presses can cost.
//
// AUDIT: this is keyed to the reason, not to the bucket. 'model_timeout' stays in the
// transient bucket on purpose — it must keep presenting as failed_retryable so the
// learner GETS that button. Widening this to the whole bucket would take 429 down to
// two attempts too, which is the opposite of the 2026-08-11 ruling.
const MAX_TIMEOUT_ATTEMPTS = 2;

// Total attempts a PROJECT gets across every entry point, learner presses included
// (shared-todo #273 residue, Taylor ruled 2026-08-17). MAX_AUTO_ATTEMPTS bounds ONE
// scheduled run; nothing bounded the learner pressing retry, and each press starts a
// fresh 3-attempt run of forced 32k Opus calls. That is where Scott's measured 6-12
// attempts came from — 2-4 presses, not a runaway auto-retry — and server.js named the
// gap out loud rather than closing it ("NO ceiling on total spend across repeated
// presses over time").
//
// Nine is three presses' worth: enough for a genuine rate-limit blip to clear, not
// enough to bleed money. It is a LIFETIME figure, which is only survivable because
// scheduleProjectDecompose resets the counter when new source lands — see the reset
// there. Without that reset this constant bricks a project on one bad PDF.
//
// AUDIT — KNOWN LIMIT, ruled acceptable rather than missed (Taylor 2026-08-17). The cap
// counts ATTEMPTS, not calls or tokens, and those diverge: one attempt on a chunked
// source is a model call PER CHUNK plus a reconcile turn, each at max_tokens 128000. So
// nine attempts is ~nine calls on a short document and several times that on a long one,
// which means the ceiling is loosest exactly where each attempt costs the most.
//
// Kept in attempts deliberately: it is the unit the learner experiences (a press is a
// press) and the unit Scott reported in, and re-denominating it in calls or tokens means
// threading a spend counter through the run — real work on a boundary nobody has measured
// yet. THE HONEST NEXT STEP is to read what a carve actually costs
// (token_usage WHERE endpoint='decompose-runner') and pick the number from data, rather
// than lowering 9 on a guess and making it too tight for the common small-source case.
const MAX_TOTAL_ATTEMPTS = 9;

// -----------------------------------------------------------------------------
// createRunDiag — the run's own account of itself (migration 101).
// -----------------------------------------------------------------------------
// WHY THIS EXISTS. On 2026-09-04 a learner's carve failed, retried, and hung, and
// afterwards the row could say only `failed / process_lost` — which is not an
// observation but the verdict the stale reaper synthesizes when a row stops moving.
// Two things were unknowable and both mattered more than the verdict:
//
//   1. WHY THE FIRST ATTEMPT FAILED. It completed a 296-second, $0.445 Opus call and
//      was rejected. The reason existed in memory and was discarded: the retry wrapper
//      passes suppressFailedStatus while attempts remain — correctly, because AC3 says
//      the learner must not see a retry button mid-retry — and that suppression drops
//      the REASON along with the status. `last_attempt_reason` keeps it. It is written
//      on a row whose status stays 'running', so nothing the learner sees changes.
//
//   2. WHERE THE SECOND ATTEMPT STOPPED. `phase` answers it. Before this the run wrote
//      exactly twice, at start and at end, so every one of the dozen steps between them
//      was the same blank.
//
// EVERY WRITE IS FIRE-AND-FORGET AND GUARDED. Diagnostics may never fail a carve, so
// nothing here is awaited by the run and nothing here throws. After the run start they
// carry onlyIfStatus:'running', so a diagnostic write can never resurrect a row the
// reaper already flipped to 'failed' or stamp over a completed 'ready'.
//
// AUDIT: this object is a mutable in-memory mirror of a JSONB column and the two can
// drift — a swallowed write leaves the DB a beat behind. That is intended: the column
// is for a human reading the row after a failure, and being one phase stale is worth
// vastly more than being absent. Nothing routes on it except `hb`.
// `heartbeatMs` is injectable for one reason: without it, nothing can prove the
// heartbeat FIRES. `hb` is the only diagnostic field anything routes on — it is what
// shortens process-loss detection from 15 minutes to 2 — so a heartbeat that silently
// never ticked would leave every row on the long window and the change would be inert
// in exactly the way that looks like it works.
function createRunDiag({
  deps, projectId, logger = console, now = () => Date.now(), heartbeatMs = HEARTBEAT_MS,
}) {
  const startedMs = now();
  const state = {
    run_started_at: new Date(startedMs).toISOString(),
    attempt: 0,
    phase: 'precheck',
    phase_started_at: new Date(startedMs).toISOString(),
    chunk: null,
    last_attempt_reason: null,
    timings_ms: {},
    hb: 0,
  };
  let phaseStartedMs = startedMs;
  let hbTimer = null;
  // Set once the run has written its 'running' row. Before that there is no row to
  // guard against and no attempt committed, so the early phases (precheck, source,
  // context-prep) are tracked in memory only and cost the database nothing.
  let live = false;

  function snapshot() {
    const snap = {
      ...state,
      chunk: state.chunk ? { ...state.chunk } : null,
      timings_ms: { ...state.timings_ms },
    };
    // Copied, not shared: the snapshot is handed to a detached write that may serialise
    // it after a later attempt has already pushed onto the live array.
    if (Array.isArray(state.stalls)) snap.stalls = state.stalls.map((s) => ({ ...s }));
    return snap;
  }

  // The only writer. `extra` carries whatever status transition this write rides on;
  // a bare call is a heartbeat-shaped refresh of the running row.
  function flush(extra = {}) {
    if (!live && !extra.status) return;
    const payload = live && !extra.status
      ? { status: 'running', reason: null, onlyIfStatus: 'running', diag: snapshot() }
      : { ...extra, diag: snapshot() };
    // Deliberately not awaited anywhere. writeStatus already swallows, but the
    // detached .catch is what makes an unhandled rejection impossible if that ever
    // changes — this module runs outside any request and an escaped rejection here
    // can take the process down.
    Promise.resolve()
      .then(() => writeStatus(deps, projectId, payload, logger))
      .catch(() => {});
  }

  return {
    snapshot,
    // Close out the previous phase's timing and open a new one. Timings ACCUMULATE per
    // phase name, so a chunked run reports total time in 'model' across every chunk
    // rather than only the last one's.
    phase(name, chunk = null) {
      const t = now();
      state.timings_ms[state.phase] = (state.timings_ms[state.phase] || 0) + (t - phaseStartedMs);
      phaseStartedMs = t;
      state.phase = name;
      state.phase_started_at = new Date(t).toISOString();
      state.chunk = chunk;
      flush();
    },
    // Called with the status write that commits an attempt, so the attempt number in
    // the diagnostics and `projects.decompose_attempts` are incremented by ONE write
    // and cannot disagree.
    attemptStarted(n, extra) {
      state.attempt = n;
      live = true;
      flush(extra);
      return snapshot();
    },
    // MAKES A REUSED CARVE VISIBLE (migration 103). A cache hit produces a finished
    // carve with NO model call, and therefore no token_usage row — which is precisely
    // the signature migration 101's prose assigns to "the call never completed". Two
    // opposite situations with the same fingerprint is the ambiguity that whole column
    // exists to remove, so a reused carve says so on its own row. Rides the terminal
    // 'ready' write like every other diag field; nothing routes on it.
    cacheHit(sourceHash) {
      state.cache_hit = true;
      state.cache_source_hash = sourceHash || null;
    },
    // ANSWERS QUESTION 1. Recorded whether or not the failure is about to be shown.
    attemptFailed(reason) {
      state.last_attempt_reason = reason || null;
    },
    // ANSWERS QUESTION 3, added 2026-09-11 (shared-todo #361): WHEN did the stream go
    // quiet? `timings_ms.model` is total time to abort, which is streamed-time PLUS the
    // idle window, so it cannot distinguish a stream that died at 3s from one that died
    // at 210s — and that is the whole difference between a broken connection and a
    // generation being cut off mid-flight. Written from the watchdog's own callback, so
    // the numbers are the watchdog's, not a reconstruction.
    //
    // Not flushed on its own: it rides the next write, which on this path is always the
    // backoff phase flush or the failed-status write a beat later. A stall that somehow
    // never reaches one is a stall whose row says 'running' until the reaper takes it,
    // and the reaper's verdict is the louder signal anyway.
    //
    // AN ARRAY, NOT A SLOT. Each attempt stalls separately, and the question this whole
    // instrument exists to answer is whether independent attempts stall at the SAME
    // streamed_ms — four aborts clustered at 301-316s is what said the watchdog was
    // cutting off live generations rather than catching dead ones. One slot per run
    // would keep only the last sample and throw away the comparison.
    //
    // Capped at MAX_TIMEOUT_ATTEMPTS + 1 so a pathological run cannot grow the JSONB
    // column without bound; the cap is one wider than the ladder can produce, so under
    // every real policy nothing is dropped.
    // THE LONGEST SILENCE A COMPLETED CALL SURVIVED, recorded whether it succeeded or
    // failed. `stalls` above can only ever describe a failure, which means a green carve
    // tells you nothing about whether the idle window was doing any work — and a window
    // you can only learn about from failures of a FLAKY step is a window you can never
    // tune. One successful run with max_gap_ms on it settles what a dozen ambiguous
    // failures cannot: above 90000 and the old window would have killed this exact call.
    //
    // Last write wins across attempts, deliberately: unlike a stall (where comparing
    // attempts is the whole point) the useful reading here is the call that finished.
    streamStats(info) {
      if (!info) return;
      state.stream = {
        max_gap_ms: info.maxGapMs ?? null,
        events: info.events ?? null,
        streamed_ms: info.streamedMs ?? null,
        idle_ms: info.idleMs ?? null,
      };
    },
    stall(info) {
      if (!info) return;
      if (!Array.isArray(state.stalls)) state.stalls = [];
      if (state.stalls.length >= MAX_TIMEOUT_ATTEMPTS + 1) return;
      state.stalls.push({
        attempt: state.attempt,
        streamed_ms: info.streamedMs ?? null,
        events: info.events ?? null,
        idle_ms: info.idleMs ?? null,
        at: new Date(now()).toISOString(),
      });
    },
    // ANSWERS QUESTION 2. A live run rewrites its row on a timer, so silence becomes
    // evidence instead of ambiguity.
    startHeartbeat() {
      if (hbTimer) return;
      hbTimer = setInterval(() => {
        state.hb += 1;
        flush();
      }, heartbeatMs);
      // Same posture as the debounce timer and the retry backoff: a carve never holds
      // the process open. AUDIT: this means the LAST heartbeat before a shutdown may
      // not fire, so the row can read up to HEARTBEAT_MS staler than the run truly was.
      // Harmless — it only makes a dead run look dead marginally sooner.
      if (typeof hbTimer.unref === 'function') hbTimer.unref();
    },
    stopHeartbeat() {
      if (hbTimer) clearInterval(hbTimer);
      hbTimer = null;
    },
    // Observable ONLY so a test can assert the timer is gone. An unref'd interval does
    // not show up in process.getActiveResourcesInfo(), so a leaked heartbeat is
    // invisible from outside — and a leaked heartbeat keeps refreshing
    // decompose_updated_at on a row nobody is working, which is the precise
    // "looks alive, is dead" state this whole change exists to remove.
    isBeating() { return hbTimer !== null; },
    // The terminal write. Carries the final phase timings alongside the outcome, which
    // is what makes "where did the 296 seconds go" answerable from the row alone.
    finish(name, extra) {
      const t = now();
      state.timings_ms[state.phase] = (state.timings_ms[state.phase] || 0) + (t - phaseStartedMs);
      phaseStartedMs = t;
      state.phase = name;
      state.phase_started_at = new Date(t).toISOString();
      state.timings_ms.total = t - startedMs;
      return snapshot();
    },
  };
}

// -----------------------------------------------------------------------------
// deriveDecomposeState — the raw status row → the state the frontend codes against.
// -----------------------------------------------------------------------------
// Called by the project read path. Pure, so it is unit-testable without a database.
//
//   { status, reason, attempts, updatedAt }  +  { hasSource, hasMasterGameplan }
//     → { state, reason, attempts, canRetry }
//
// `now` is injectable for the stale-'running' test.
function deriveDecomposeState(row, { hasSource, hasMasterGameplan }, now = Date.now()) {
  const attempts = (row && row.attempts) || 0;
  const reason = (row && row.reason) || null;
  const base = { reason, attempts, canRetry: false };

  // A designed project is out of scope entirely (AC2). Every project created before
  // #256 has a master_gameplan and no carve; gating those would lock out every
  // existing learner on the deploy that ships this.
  if (hasMasterGameplan) return { ...base, state: 'ready', reason: null };
  // No source = nothing to carve. Source-less design is a legitimate shape, so this
  // is 'ready' (i.e. not gated), not 'not_started'.
  if (!hasSource) return { ...base, state: 'ready', reason: null };

  const status = row && row.status;
  if (status === 'ready') return { ...base, state: 'ready', reason: null };

  // The lifetime spend ceiling (#273 residue, Taylor 2026-08-17). Applied ONLY where a
  // state would otherwise hand back a retry button, because the button is the thing that
  // spends: every press is a fresh run of forced 32k calls.
  //
  // `>=`, never `===`. The counter is a non-atomic read-modify-write (db.js:2265-2269)
  // and the two 'running' writers disagree on whether they increment, so it can step past
  // the exact boundary; an equality check would let a project sail through the ceiling it
  // overshot.
  //
  // AUDIT: deliberately NOT applied to 'not_started', to the actionable/internal buckets,
  // or to an out-of-scope project. not_started's canRetry is the only thing that rescues a
  // learner whose debounce timer was unref'd away by a deploy — capping it turns a lost
  // timer into a permanent lockout, which is the failure this ceiling exists to prevent,
  // arriving from the other side. The other two buckets already refuse retries for a
  // better reason than "out of tries", and saying "exhausted" would misdescribe a problem
  // the learner can actually fix by changing their material.
  const exhausted = attempts >= MAX_TOTAL_ATTEMPTS;

  if (status === 'running') {
    const age = row.updatedAt ? now - new Date(row.updatedAt).getTime() : 0;
    // Migration 101. A row that has heartbeat AT LEAST ONCE came from a process that
    // rewrites it every HEARTBEAT_MS, so its silence is evidence rather than ambiguity
    // and it can be called dead in minutes instead of a quarter of an hour. A row with
    // no `hb` — everything written before 101 deployed, and anything an older instance
    // writes during a rolling deploy — keeps the long window, so a mixed fleet can only
    // ever be SLOWER to reap, never wrong to.
    const heartbeats = (row.diag && Number(row.diag.hb)) || 0;
    const staleAfter = heartbeats >= 1 ? STALE_RUNNING_HEARTBEAT_MS : STALE_RUNNING_MS;
    // AC7 — process loss. A 'running' row nobody will ever finish must present as
    // retryable, not as a spinner that never resolves. This is the ONLY detector for
    // a deploy that landed mid-carve; the run left no other trace.
    //
    // Freshness is checked BEFORE the ceiling on purpose: a HEALTHY carve that has spent
    // its attempts is still running, and reporting it as exhausted would show a retry-less
    // dead end over work that is actually in progress.
    if (age > staleAfter) {
      if (exhausted) return { ...base, state: 'failed_exhausted', reason: 'process_lost' };
      return { ...base, state: 'failed_retryable', reason: 'process_lost', canRetry: true };
    }
    return { ...base, state: 'running' };
  }

  if (status === 'failed') {
    const bucket = bucketForReason(reason);
    if (bucket === 'transient') {
      if (exhausted) return { ...base, state: 'failed_exhausted' };
      return { ...base, state: 'failed_retryable', canRetry: true };
    }
    if (bucket === 'actionable') return { ...base, state: 'failed_actionable' };
    return { ...base, state: 'failed_internal' };
  }

  // No status at all, but there IS a source and no design yet. Either the debounce
  // timer has not fired, or a deploy unref'd it away before the run ever started
  // (scheduleProjectDecompose calls handle.unref()) — in which case there is no
  // row-level trace whatsoever. Both present as 'not_started'; the read path is what
  // decides whether to kick one off. Retryable so the learner is never dead-ended by
  // the second case.
  return { ...base, state: 'not_started', canRetry: true };
}

// -----------------------------------------------------------------------------
// reapStaleRunning — persist what deriveDecomposeState already worked out.
// -----------------------------------------------------------------------------
// Shared-todo #274 (Scott, 2026-08-12): "a run stuck in decompose_status=running never
// times out, recovers, or surfaces. Nothing flips a hung 'running' to failed for retry."
//
// Most of that ask was already answered by the read path: deriveDecomposeState has
// treated a 'running' row older than STALE_RUNNING_MS as process loss since #263, and
// hands the learner a retry button. What was missing is the WRITE. The judgement was
// re-made from scratch on every read and never recorded, so `projects.decompose_status`
// held 'running' forever — which is what anyone querying the table sees, and it reads
// exactly like a watchdog that does not exist. Scott's V8 observation ("~15 min hung")
// is that row.
//
// A LAZY REAPER, NOT A SWEEP JOB. There is no scheduler here, and the one timer this
// system does own (scheduleProjectDecompose's debounce) is already a known loss on
// deploy — deriveDecomposeState's process-loss branch exists to clean up after it.
// Adding a background sweep would add a second thing to lose. Reaping on the read that
// already computed the answer costs one conditional UPDATE, only on the reads that
// found a dead row, and cannot itself be lost.
//
// THE FLIP IS STATE-PRESERVING, WHICH IS WHY IT IS SAFE. 'process_lost' is a TRANSIENT
// reason, so derive(status='failed', reason='process_lost') returns the same
// failed_retryable / failed_exhausted the stale-'running' branch returns. Nothing the
// learner sees changes; the row simply stops lying. If anyone ever moves 'process_lost'
// out of TRANSIENT_REASONS, that equivalence breaks silently — there is a test pinning it.
//
// NO ATTEMPT INCREMENT. The attempt was already counted at run start (that is the whole
// reason the counter increments on 'running' rather than on the outcome), so counting it
// again here would charge one dead run twice and bring the lifetime ceiling down early.
//
// Fire-and-forget: never awaited by a request, never throws, and its result is never
// read back. A reap that fails changes nothing — the next read derives the same answer
// and tries again.
function reapStaleRunning({ projectId, row, derived, deps, logger = console }) {
  // Reap ONLY the synthesized process-loss verdict. `reason === 'process_lost'` on a
  // row whose stored status is 'running' is the unique signature of the staleness
  // branch; every other failed_* state came from a real reported outcome that was
  // already written by the run itself.
  const isSynthesizedLoss = row && row.status === 'running'
    && derived && derived.reason === 'process_lost';
  if (!isSynthesizedLoss) return;
  if (!deps || !deps.db || typeof deps.db.setProjectDecomposeStatus !== 'function') return;

  Promise.resolve()
    .then(() => deps.db.setProjectDecomposeStatus(projectId, {
      status: 'failed',
      reason: 'process_lost',
      // The guard that makes this safe to fire at all — see db.js. A carve that
      // completed between the read and this write leaves the row at 'ready', the
      // condition fails to match, and the completed work survives.
      onlyIfStatus: 'running',
    }))
    .then(() => logger.log(`[decompose-runner] reaped stale running project=${projectId}`))
    .catch((e) => logger.error(
      `[decompose-runner] stale reap failed project=${projectId}:`, e && e.message,
    ));
}

// -----------------------------------------------------------------------------
// extractToolInput — pull the forced tool call's input out of an Anthropic message.
// -----------------------------------------------------------------------------
// Returns null on anything unexpected (no tool block, wrong tool, truncation). A null
// is always a loud caller-side failure here, never a silent empty carve.
function extractToolInput(message, toolName) {
  if (!message || !Array.isArray(message.content)) return null;
  // AUDIT: THIS GUARD CHANGED WHEN eager_input_streaming WENT ON (2026-09-15), and the
  // old comment here was the reason to read it twice. It used to say: "a max_tokens
  // stop lands here as a MISSING tool block, not a partial one — Anthropic does not
  // emit a truncated tool_use." That was true while the API buffered and validated the
  // whole tool input before sending it.
  //
  // With eager input streaming on, it is NO LONGER TRUE. The API stops coercing and
  // validating, and the SDK's tolerant parser can hand back a SILENTLY TRUNCATED object
  // instead of raising — an input that is a real object, passes `typeof === 'object'`,
  // and is missing half the carve. The old check would have waved that straight through
  // to the schema validator as if it were a complete payload.
  //
  // So stop_reason is now load-bearing rather than just good logging: a carve that hit
  // the cap is rejected HERE, by the one signal that distinguishes "the model finished"
  // from "we stopped reading". A truncated carve must never reach the validator, because
  // a partial hierarchy can be schema-valid — the units it contains are well-formed, the
  // ones it lost are simply absent, and nothing downstream can tell the difference
  // between a short source and a cut-off one.
  const block = message.content.find((c) => c && c.type === 'tool_use' && c.name === toolName);
  if (!block || !block.input || typeof block.input !== 'object') return null;
  if (message.stop_reason === 'max_tokens') return null;
  return block.input;
}

// -----------------------------------------------------------------------------
// runProjectDecompose({ projectId, userId, deps }) → { ran, reason?, units?, chunks? }
// -----------------------------------------------------------------------------
// NEVER throws. Every failure path returns { ran: false, reason } and logs; the design
// handler's gate is the backstop for all of them.
// Reasons that must NOT persist a status. Either no attempt actually happened (the
// flag is off, another run owns it, there is nothing to carve) or the call itself was
// malformed — none of which is a fact about the learner's project, and all of which
// would show up as a failure on their screen if written.
// INTENT-CHECK FIX (2026-08-11): bad_arguments / no_model_dep are in INTERNAL_REASONS
// but were also listed here, so the one bucket Taylor most wanted to reach the screen
// could never reach it for those two — the learner got an indefinitely re-kicked
// spinner instead of "something is wrong on our end". They persist now.
const STATUS_WRITE_SKIP = new Set([
  'flag_off', 'already_in_flight',
]);

// -----------------------------------------------------------------------------
// sourceHashOf — THE one definition of "these are the same bytes".
// -----------------------------------------------------------------------------
// Two different questions read this digest and they must never disagree:
//
//   1. #273 — "is this DIFFERENT material, so the attempt budget resets?"
//   2. migration 103 — "have we ALREADY carved this, so skip the model call?"
//
// They would otherwise be two `crypto.createHash('sha256')` expressions in two places,
// and the day one of them started trimming or normalising first, a project would get a
// fresh attempt budget for material the cache considered identical (or worse, the
// reverse). One function so that drift is impossible rather than unlikely.
//
// ⚠ HASHES THE EXTRACTED TEXT, NOT THE UPLOADED FILE. That is the correct boundary in
// both directions: two different PDFs that extract to the same text SHOULD share a
// carve, and the same PDF extracted differently after an extractor change must NOT.
// The text is taken exactly as db.getProjectSourceText assembles it — filename headers
// included, no trimming, no case folding — because that string is what planChunks
// splits and what the model is handed.
function sourceHashOf(sourceText) {
  if (typeof sourceText !== 'string' || sourceText.length === 0) return null;
  return crypto.createHash('sha256').update(sourceText).digest('hex');
}

// writeStatus — fire-and-forget status write. Never throws, never blocks the carve.
// Tolerates a deps.db without the method so existing test doubles keep working.
async function writeStatus(deps, projectId, payload, logger) {
  if (!deps || !deps.db || typeof deps.db.setProjectDecomposeStatus !== 'function') return;
  try {
    await deps.db.setProjectDecomposeStatus(projectId, payload);
  } catch (e) {
    logger.error(`[decompose-runner] status write failed project=${projectId}:`, e && e.message);
  }
}

// -----------------------------------------------------------------------------
// runProjectDecompose — the core run, wrapped in the #263 status bookkeeping.
// -----------------------------------------------------------------------------
// The wrapper exists so that EVERY early return in the core lands a status. The core
// has a dozen bail-out paths and before #263 all of them wrote nothing, which is
// exactly what made a dead carve indistinguishable from a live one.
// `suppressFailedStatus` is set by the auto-retry wrapper while it still has attempts
// left. INTENT-CHECK FIX (2026-08-11): without it the wrapper wrote 'failed' on every
// attempt, so during the 30s/60s backoffs the project read as failed_retryable and the
// learner got a retry button MID-AUTO-RETRY — a direct contradiction of AC3 ("the
// learner sees only still working"), and a press stacked a second 3-attempt run on the
// pending one, up to 6 forced 32k calls where the spec caps it at 3.
async function runProjectDecompose({
  projectId, userId, deps, logger = console, suppressFailedStatus = false, diag = null,
}) {
  // One diag per RUN, not per attempt — the retry wrapper owns it so `attempt` and
  // `last_attempt_reason` survive across attempts. A direct caller (the learner's retry
  // endpoint) gets a fresh one, which is correct: that press IS a new run.
  const runDiag = diag || createRunDiag({ deps, projectId, logger, heartbeatMs: deps && deps.heartbeatMs });
  const result = await runDecomposeCore({ projectId, userId, deps, logger, diag: runDiag });

  if (result.ran) {
    await writeStatus(
      deps, projectId,
      { status: 'ready', reason: null, diag: runDiag.finish('done') },
      logger,
    );
    return result;
  }
  // INTENT-CHECK FIX (2026-08-11): a project with source ROWS but no extractable TEXT
  // (or a source read that errored to '') bailed 'no_source', wrote nothing, and left
  // the row NULL — which the gate reads as not_started, 409s, and re-kicks forever.
  // A permanent silent lockout behind a spinner that can never resolve.
  //
  // 'ready' is the correct terminal state, not a failure: deriveDecomposeState already
  // treats a source-less project as ungated, so this makes the two agree.
  // AUDIT: getProjectSourceText returns '' on a READ ERROR too (db.js:2019-2021), so a
  // transient blip can mark a project with real source as 'ready' and open the gate.
  // That degrades to the PRE-#263 behavior — the Architect carves on demand — which is
  // the safe direction. A lockout is not.
  if (result.reason === 'no_source') {
    await writeStatus(
      deps, projectId,
      { status: 'ready', reason: null, diag: runDiag.finish('done') },
      logger,
    );
    return result;
  }
  // A carve that is already stored is a SUCCESS from the gate's point of view, not a
  // no-op — this is the path a double-fire takes, and leaving it unwritten would gate
  // a project whose material is sitting right there.
  if (result.reason === 'already_decomposed') {
    await writeStatus(
      deps, projectId,
      { status: 'ready', reason: null, diag: runDiag.finish('done') },
      logger,
    );
    return result;
  }
  // THE ONE-LINE FIX FOR "the row could not say why it failed". `suppressFailedStatus`
  // hides the failure from the LEARNER while attempts remain (AC3); it was also hiding
  // it from us, because the reason was only ever carried on the status write it
  // suppressed. Recording it on the diag is invisible to the learner-facing state
  // machine — nothing reads decompose_diag except the `hb` field — so AC3 is intact and
  // the next post-mortem has the answer the 2026-09-04 one did not.
  runDiag.attemptFailed(result.reason);
  if (!STATUS_WRITE_SKIP.has(result.reason) && !suppressFailedStatus) {
    await writeStatus(
      deps, projectId,
      { status: 'failed', reason: result.reason, diag: runDiag.finish('failed') },
      logger,
    );
  }
  return result;
}

async function runDecomposeCore({ projectId, userId, deps, logger = console, diag = null }) {
  const d = diag || createRunDiag({ deps, projectId, logger, heartbeatMs: deps && deps.heartbeatMs });
  if (!projectId || !userId || !deps || !deps.db) {
    return { ran: false, reason: 'bad_arguments' };
  }
  // The whole decompose-split is flag-gated. Flag off → the Architect still emits the
  // decomposition inline, and a pre-carved decomposition would be ignored (worse: it
  // would look stored to a gate that isn't reading it). Do nothing.
  if (!deps.decomposeSplitEnabled) return { ran: false, reason: 'flag_off' };
  if (typeof deps.callModelWithTool !== 'function') return { ran: false, reason: 'no_model_dep' };
  if (_inFlight.has(projectId)) return { ran: false, reason: 'already_in_flight' };

  _inFlight.add(projectId);
  const startedAt = Date.now();
  try {
    // ---- Already carved? -----------------------------------------------------
    // Idempotence, and the reason a double-fire is cheap rather than expensive. A READ
    // ERROR is treated as "don't run": the same #187 discipline the in-handler gate
    // uses — a transient blip must never trigger a forced 32k Opus call, and skipping
    // here costs nothing because the gate will carve on demand later.
    d.phase('precheck');
    try {
      const [prose, decomp] = await Promise.all([
        deps.db.getProjectDecomposedSource(projectId),
        deps.db.getProjectDecomposition(projectId),
      ]);
      if (prose != null && Array.isArray(decomp) && decomp.length > 0) {
        return { ran: false, reason: 'already_decomposed' };
      }
    } catch (e) {
      logger.error(`[decompose-runner] pre-check read failed project=${projectId}:`, e.message);
      return { ran: false, reason: 'precheck_read_error' };
    }

    // ---- Source ---------------------------------------------------------------
    d.phase('source');
    let sourceText = null;
    try {
      sourceText = await deps.db.getProjectSourceText(projectId);
    } catch (e) {
      logger.error(`[decompose-runner] source read failed project=${projectId}:`, e.message);
      return { ran: false, reason: 'source_read_error' };
    }
    if (typeof sourceText !== 'string' || sourceText.trim().length === 0) {
      // A source-less project is a legitimate shape (AC2 source-less design) — the
      // learner designs a course from conversation alone. Nothing to carve.
      return { ran: false, reason: 'no_source' };
    }

    // ---- Already carved THESE BYTES, for THIS owner? (migration 103) ----------
    // The carve is ~$0.30–$1.00 and ~255 seconds. Re-uploading a byte-identical file
    // today pays all of it again: the scheduled path CLEARS the stored carve whenever
    // the source "changes", and "changed" is decided by the upload event rather than by
    // the bytes. So the already-carved check above cannot see this case — by the time
    // we get here the previous answer has been deleted from the project.
    //
    // PLACED BEFORE THE ATTEMPT INCREMENT ON PURPOSE. Everything above that write is a
    // cheap precondition that must not cost the project an attempt, and serving a
    // stored answer is cheaper than all of it. It is also placed before the prompt load:
    // a reused carve needs no prompt, so a project whose material is already carved is
    // not held hostage to a prompt file being present.
    //
    // ⚠ THE OWNER IS PART OF THE KEY, NOT A FILTER. Serving one professor a carve of
    // another professor's upload would be silent and undetectable downstream — far
    // worse than no cache at all. db.getDecomposeCacheEntry takes userId and sourceHash
    // together and cannot be called with only the hash.
    //
    // Fail-soft in every direction: no helper on the db double, no table, a read error,
    // a malformed row — all of them fall through to a normal carve, which is exactly
    // today's behavior.
    const sourceHash = sourceHashOf(sourceText);
    if (sourceHash && typeof deps.db.getDecomposeCacheEntry === 'function') {
      d.phase('cache');
      let cached = null;
      try {
        cached = await deps.db.getDecomposeCacheEntry(userId, sourceHash);
      } catch (e) {
        // getDecomposeCacheEntry does not throw by contract (db.js); this is the guard
        // for a future one that does. A cache read must never fail a carve.
        logger.error(`[decompose-runner] cache read threw project=${projectId}:`, e && e.message);
        cached = null;
      }
      if (cached) {
        try {
          await deps.db.setProjectDecomposeOutput(projectId, {
            prose: cached.prose,
            decomposition: cached.decomposition,
            links: Array.isArray(cached.links) ? cached.links : [],
          });
        } catch (e) {
          // The reuse failed to land. Treated as the same 'store_failed' a computed
          // carve reports, NOT as a cache miss that falls through to the model: the
          // write that just failed is the same write a fresh carve would end with, so
          // spending $1 to retry it would fail identically at four times the cost.
          logger.error(`[decompose-runner] cache-hit store failed project=${projectId}:`, e && e.message);
          return { ran: false, reason: 'store_failed' };
        }
        // MAKE IT VISIBLE — no model call means no token_usage row, and a carve that
        // looks free is a carve that quietly corrupts cost analysis. Both records are
        // fire-and-forget: the learner already has their carve.
        d.cacheHit(sourceHash);
        if (typeof deps.db.recordDecomposeCacheHit === 'function') {
          try {
            await deps.db.recordDecomposeCacheHit(cached.id, cached.hitCount);
          } catch (e) {
            logger.error(`[decompose-runner] cache hit-count write failed project=${projectId}:`, e && e.message);
          }
        }
        logger.log(
          `[decompose-runner] REUSED a stored carve project=${projectId} `
          + `units=${cached.decomposition.length} hash=${sourceHash.slice(0, 12)} `
          + `— no model call, no attempt spent (migration 103)`,
        );
        return {
          ran: true,
          cached: true,
          units: cached.decomposition.length,
          chunks: 0,        // nothing was chunked; a computed carve reports >= 1
        };
      }
    }

    const basePrompt = loadDesignPrompt('agent_master_decomposer.md');
    // AUDIT: the PUBLISHED prompt, never a dev draft. A draft is resolved from the
    //        caller's browser cookie in server.js and there is no browser here. This
    //        matters for Scott specifically — his sessions run drafts, so a Decomposer
    //        change he has only drafted will NOT be exercised by this background run
    //        until he publishes.
    if (!basePrompt) return { ran: false, reason: 'no_prompt' };

    // #263: mark the run STARTED, and spend an attempt. This is the last point before
    // any billable model call, and everything above it is a cheap precondition check
    // that must not cost the project an attempt.
    //
    // The attempt increments HERE rather than on the outcome on purpose: a run that
    // dies without ever reporting an outcome (a deploy mid-carve) must still have cost
    // itself an attempt, or process loss would hand a project infinite free retries.
    // AUDIT: `diag.attempt` counts attempts WITHIN THIS RUN (1, 2, 3), while
    // `projects.decompose_attempts` is the project's LIFETIME counter. They ride the
    // same UPDATE but they are deliberately different numbers, and a post-mortem that
    // reads them as the same one will be misled: after two learner retries the diag says
    // attempt 1 while the column says 7. `run_started_at` is what ties a diag to its run.
    await writeStatus(deps, projectId, {
      status: 'running',
      reason: null,
      incrementAttempt: true,
      diag: d.attemptStarted(d.snapshot().attempt + 1),
    }, logger);
    // From here the run proves it is alive every HEARTBEAT_MS. Started AFTER the row
    // exists in 'running', because every later diagnostic write is guarded on that
    // status and would otherwise match nothing.
    d.startHeartbeat();

    const chunkPlan = planChunks(sourceText);
    const multi = Array.isArray(chunkPlan) && chunkPlan.length > 1;

    // ---- Map: one turn per chunk, back-to-back in this process ---------------
    const accumulated = [];        // [{ units, prose, links }] in chunk order
    for (let i = 0; i < (multi ? chunkPlan.length : 1); i += 1) {
      const chunkWindow = multi ? { ...chunkPlan[i], index: i, total: chunkPlan.length } : null;
      // The carry-forward is the whole reason these are sequential — see the header.
      const carryForwardUnits = multi
        ? accumulated.flatMap((c) => c.units || [])
        : null;
      const turn = await runOneTurn({
        deps, userId, projectId, basePrompt, chunkWindow, carryForwardUnits,
        reconcileMode: false, logger, diag: d,
        chunkLabel: { index: i, total: multi ? chunkPlan.length : 1 },
      });
      if (!turn.ok) {
        logger.error(
          `[decompose-runner] chunk ${i + 1}/${multi ? chunkPlan.length : 1} failed `
          + `project=${projectId} reason=${turn.reason}`,
        );
        return { ran: false, reason: turn.reason };
      }
      accumulated.push(turn.payload);
    }

    // ---- Reduce: the reconcile stitch (multi-chunk only) ---------------------
    // Chunks were carved independently, so only this pass can merge duplicate units,
    // fill dependencies that cross a chunk boundary, and make the prose read as one
    // document. Its output REPLACES the per-chunk units (never appends), which is why
    // it is validated alone rather than merged with what came before.
    let finalUnits;
    let finalLinks;
    let finalProse;
    if (multi) {
      const reconcile = await runOneTurn({
        deps,
        userId,
        projectId,
        basePrompt: basePrompt + (RECONCILE_INSTRUCTION || ''),
        chunkWindow: null,
        carryForwardUnits: accumulated.flatMap((c) => c.units || []),
        reconcileMode: true,
        logger,
        diag: d,
        chunkLabel: { index: chunkPlan.length, total: chunkPlan.length },
      });
      if (!reconcile.ok) {
        logger.error(`[decompose-runner] reconcile failed project=${projectId} reason=${reconcile.reason}`);
        return { ran: false, reason: reconcile.reason };
      }
      finalUnits = reconcile.payload.units;
      finalLinks = reconcile.payload.links;
      // The reconcile turn writes the LINKING prose only; the per-chunk prose is the
      // body. Same join the in-handler reconcile path uses, so both routes produce the
      // same artifact.
      finalProse = [...accumulated.map((c) => c.prose).filter(Boolean), reconcile.payload.prose].join('\n\n');
    } else {
      finalUnits = accumulated[0].units;
      finalLinks = accumulated[0].links;
      finalProse = accumulated[0].prose;
    }

    // ---- #285 LEAF TRIAGE — the standing keep/reject pass, BEFORE the store ----
    // Placed here on purpose: the verdicts ride the SAME atomic UPDATE as the carve
    // they judge, so there is no window where a stored decomposition disagrees with
    // its own triage. Fail-open by contract — triageDecomposition returns the input
    // units unchanged on any failure, so a judge outage costs surplus leaves, never
    // the carve. Disabled (flag off) or prompt-absent are both just no-ops here.
    d.phase('triage');
    let triagedUnits = finalUnits;
    try {
      const triage = await triageDecomposition(deps, { projectId, units: finalUnits, logger });
      triagedUnits = triage.units;
      if (triage.ran && triage.stats.flagged.length) {
        // Item 4 — the approval-time QA signal. Logged, never enforced.
        logger.warn(
          `[leaf-triage] project=${projectId} ${triage.stats.flagged.length} unit(s) worth a look: `
          + triage.stats.flagged.map((f) => `${f.unit_id}(kept ${f.kept}/${f.total})`).join(', '),
        );
      }
    } catch (e) {
      // Belt-and-suspenders: triageDecomposition catches its own failures, so this
      // only fires on a programming error. It must still not cost the carve.
      logger.error(`[decompose-runner] leaf triage threw project=${projectId}:`, e && e.message);
      triagedUnits = finalUnits;
    }

    // ---- Store (atomic — prose + decomposition + links in one UPDATE) --------
    d.phase('store');
    try {
      await deps.db.setProjectDecomposeOutput(projectId, {
        prose: finalProse,
        decomposition: triagedUnits,
        links: Array.isArray(finalLinks) ? finalLinks : [],
      });
    } catch (e) {
      logger.error(`[decompose-runner] store failed project=${projectId}:`, e.message);
      return { ran: false, reason: 'store_failed' };
    }

    // ---- Remember it, so the next identical upload is free (migration 103) ----
    // AFTER the project store, never before: the cache must only ever hold carves that
    // actually landed. Storing first would let a failed project write leave a cached
    // answer for a carve nobody ever saw.
    //
    // Fail-soft and not awaited for correctness — the carve is already complete and
    // stored by this point, and a cache-write failure must cost the next upload money,
    // never cost this learner their carve. It IS awaited so the unit tests can observe
    // it without a timing race.
    if (sourceHash && typeof deps.db.putDecomposeCacheEntry === 'function') {
      try {
        await deps.db.putDecomposeCacheEntry(userId, sourceHash, {
          prose: finalProse,
          decomposition: triagedUnits,
          links: Array.isArray(finalLinks) ? finalLinks : [],
          // AUDIT: the handle for a future bulk invalidation. The cache key is the
          // source hash ALONE, so a Decomposer PROMPT edit does not invalidate anything
          // — a project whose material is already carved keeps serving the old prompt's
          // carve until someone clears the row. Deliberate (a prompt-coupled key drops
          // the whole cache on every edit), and this column is what makes the clear
          // targetable when it is wanted.
          carvedBy: 'decompose-runner',
        });
      } catch (e) {
        logger.error(`[decompose-runner] cache write threw project=${projectId}:`, e && e.message);
      }
    }

    logger.log(
      `[decompose-runner] decomposed project=${projectId} units=${finalUnits.length} `
      + `links=${Array.isArray(finalLinks) ? finalLinks.length : 0} `
      + `chunks=${multi ? chunkPlan.length : 1} prose=${finalProse.length}c `
      + `in ${Date.now() - startedAt}ms `
      // The per-phase split, so "the carve takes five minutes" stops being one number.
      + `phases=${JSON.stringify(d.snapshot().timings_ms)}`,
    );
    return { ran: true, units: finalUnits.length, chunks: multi ? chunkPlan.length : 1 };
  } catch (e) {
    // Belt-and-suspenders: this runs detached from any request, so an escaped throw
    // would be an unhandled rejection that can take the process down.
    logger.error(`[decompose-runner] unexpected failure project=${projectId}:`, e && e.message);
    return { ran: false, reason: 'unexpected_error' };
  } finally {
    // Must run on EVERY exit, including the early bail-outs above — a heartbeat left
    // running would keep refreshing decompose_updated_at on a row nobody is working,
    // which is precisely the "looks alive, is dead" state this whole change removes.
    d.stopHeartbeat();
    _inFlight.delete(projectId);
  }
}

// -----------------------------------------------------------------------------
// runProjectDecomposeWithRetry — the #263 server-side auto-retry.
// -----------------------------------------------------------------------------
// Taylor ruled 2026-08-11: the server retries the TRANSIENT bucket twice with backoff
// before the learner ever sees a failure. A 429 retried at ~30s almost always clears,
// and with the gate live an un-retried 429 is a paying learner's first impression of
// the product.
//
// ⚠ EVERY RETRY IS A FULL RESTART FROM CHUNK 0. There is no mid-run persistence in
// this module — `accumulated` is an in-memory array — so on a long source each attempt
// repays the entire Opus cost. That is the reason the cap is two and not five.
// (`master_decompose_progress` / db.setDecomposeChunk from migration 062 is the
// existing staging mechanism the IN-HANDLER path uses; adopting it here would make a
// retry resume instead of restart. Out of scope for #263 — noted, not done.)
//
// Actionable and internal failures return immediately: retrying cannot help, and
// burning two more forced 32k calls to prove it is pure cost.
async function runProjectDecomposeWithRetry({
  projectId, userId, deps, logger = console, maxAttempts = MAX_AUTO_ATTEMPTS, sleep = defaultSleep,
}) {
  let last = null;
  // ONE diag for the whole run. This is what lets attempt 2's row still name why
  // attempt 1 died — the recorder outlives each attempt, the status write does not.
  const diag = createRunDiag({ deps, projectId, logger, heartbeatMs: deps && deps.heartbeatMs });
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    // While attempts remain, a failure must stay INVISIBLE to the learner (AC3) — the
    // row keeps reading 'running' through the backoff instead of flickering to a retry
    // button the server is about to make unnecessary.
    last = await runProjectDecompose({
      projectId, userId, deps, logger, suppressFailedStatus: attempt < maxAttempts, diag,
    });
    if (last.ran) return last;
    // Not a failure at all — nothing to retry.
    if (STATUS_WRITE_SKIP.has(last.reason) || last.reason === 'already_decomposed') return last;
    if (bucketForReason(last.reason) !== 'transient') {
      logger.log(
        `[decompose-runner] not retrying project=${projectId} reason=${last.reason} `
        + `bucket=${bucketForReason(last.reason)}`,
      );
      // The suppression above assumed a retry was coming; it isn't, so land the status
      // here. Without this the actionable/internal buckets would be swallowed on any
      // attempt before the last and the project would hang at 'running' until it aged
      // into a false process-loss.
      if (!STATUS_WRITE_SKIP.has(last.reason)) {
        await writeStatus(
          deps, projectId,
          { status: 'failed', reason: last.reason, diag: diag.finish('failed') },
          logger,
        );
      }
      return last;
    }
    // A stalled stream gets fewer attempts than the rest of the transient bucket — see
    // MAX_TIMEOUT_ATTEMPTS. Checked here rather than in bucketForReason so the reason
    // stays transient and still presents to the learner as retryable.
    if (last.reason === 'model_timeout' && attempt >= MAX_TIMEOUT_ATTEMPTS) {
      logger.log(
        `[decompose-runner] stopping after ${attempt} stalled streams project=${projectId} — `
        + `remaining attempts are the learner's to spend`,
      );
      // The same trap the actionable/internal branch above lands on: suppressFailedStatus
      // was true for this attempt because more attempts REMAINED, and we have just decided
      // not to take them. Without this write the row stays 'running' until it ages into a
      // false process_lost — the exact invisible failure this whole branch exists to end.
      await writeStatus(
        deps, projectId,
        { status: 'failed', reason: last.reason, diag: diag.finish('failed') },
        logger,
      );
      return last;
    }
    if (attempt < maxAttempts) {
      const backoffMs = 30000 * attempt;   // 30s, then 60s
      logger.log(
        `[decompose-runner] transient failure project=${projectId} reason=${last.reason} — `
        + `retry ${attempt + 1}/${maxAttempts} in ${backoffMs}ms`,
      );
      // Record the backoff explicitly. A row sitting in 'running' for 60 seconds with
      // no model call is otherwise indistinguishable from a hang — this says which it
      // is, and carries the reason the previous attempt died (set in
      // runProjectDecompose) onto the row while the learner still sees only 'running'.
      diag.phase('backoff');
      // AND KEEP BEATING THROUGH IT. runDecomposeCore stops the heartbeat in its
      // `finally`, so without this the row goes silent for the whole backoff — 60s out
      // of a 120s window on the second retry, which makes a legitimate wait look like
      // process loss the moment anyone widens the backoff. The run IS alive here; it
      // should say so.
      diag.startHeartbeat();
      await sleep(backoffMs);
      diag.stopHeartbeat();
    }
  }
  logger.error(
    `[decompose-runner] exhausted ${maxAttempts} attempts project=${projectId} reason=${last && last.reason}`,
  );
  return last;
}

function defaultSleep(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    // Same posture as the debounce timer: never hold the process open for a carve.
    // AUDIT: this means a backoff in flight at shutdown is dropped and the run never
    // resumes — which lands as a stale 'running' row and is reported as retryable by
    // deriveDecomposeState. That is the intended degradation, not a leak.
    if (typeof t.unref === 'function') t.unref();
  });
}

// -----------------------------------------------------------------------------
// runOneTurn — one forced decompose_source call. Returns { ok, payload | reason }.
// -----------------------------------------------------------------------------
async function runOneTurn({
  deps, userId, projectId, basePrompt, chunkWindow, carryForwardUnits, reconcileMode, logger,
  diag = null, chunkLabel = null,
}) {
  // Optional so the diff rig and the unit tests can call this turn on its own without
  // standing up a diagnostics recorder. A no-op stand-in keeps the call sites free of
  // `diag && diag.phase(...)` noise.
  const d = diag || { phase() {} };
  d.phase('context', chunkLabel);
  let contextBlock;
  try {
    contextBlock = await buildDesignContextBlock(deps, {
      userId,
      projectId,
      priorDraft: null,
      // The reconcile turn works purely on the accumulated skeletons — re-injecting the
      // source there would put the whole corpus back in context on the last turn.
      includeSource: !reconcileMode,
      includeStoredDecomposition: false, // this turn CREATES the decomposition
      chunkWindow,
      carryForwardUnits,
      reconcileMode,
    });
  } catch (e) {
    logger.error(`[decompose-runner] context build failed project=${projectId}:`, e.message);
    return { ok: false, reason: 'context_failed' };
  }

  d.phase('model', chunkLabel);
  let message;
  try {
    message = await deps.callModelWithTool(
      basePrompt + contextBlock,
      [{ role: 'user', content: DECOMPOSE_USER_MESSAGE }],
      {
        name: DECOMPOSE_SOURCE_TOOL_NAME,
        description: DECOMPOSE_SOURCE_TOOL_DESCRIPTION,
        input_schema: deps.DECOMPOSE_SOURCE_TOOL_SCHEMA,
        // AUDIT: eager_input_streaming is why this call stops going silent for
        // minutes at a time (2026-09-15). Without it the API BUFFERS the whole tool
        // input server-side and delivers it in one burst at the end. This carve puts
        // ~15,000 output tokens inside a single tool input, so the buffer window IS
        // the silence: measured decompose_diag showed max_gap_ms of 166,681 on a run
        // that then completed fine, against a 180,000 idle watchdog. Every retry we
        // were paying for was us hanging up on a live call.
        //
        // ⚠ THE COST: with this on, the API no longer coerces or validates the tool
        // input, so a truncated stream can yield an INCOMPLETE object rather than a
        // missing block. extractToolInput's guard was rewritten for that — read the
        // AUDIT there before changing either one; they are one mechanism in two
        // places. Not a beta feature and no beta header: it is a field on the tool.
        eager_input_streaming: true,
      },
      {
        tool_choice: { type: 'tool', name: DECOMPOSE_SOURCE_TOOL_NAME },
        // ⚠ `stream: true` IS LOAD-BEARING — DO NOT REMOVE IT TO "SIMPLIFY".
        // Without it this is a non-streaming call, and the SDK hard-caps those at
        // 21,333 max_tokens: above that it throws client-side, before the network
        // request, because the projected duration exceeds its 10-minute default
        // timeout (node_modules/@anthropic-ai/sdk/client.js,
        // _calculateNonstreamingTimeout). That is exactly what shipped in #256 at
        // 32000 — the headless carve threw on EVERY run for two weeks and reported
        // the generic reason 'model_failed', with zero token_usage rows for
        // endpoint='decompose-runner' ever written. It stayed invisible until #263
        // made the carve a session gate instead of a warm start; then it became a
        // lockout (15 straight failures on Scott's Isaiah 42 projects, 2026-08-11).
        // Dropping the flag silently reinstates that bug at this max_tokens.
        //
        // 128000 is Opus 5's output ceiling. It was 64000 (Haiku 4.5's ceiling) while
        // this ran on AGENT_CONFIG.synthesis; the raise is NOT extra headroom for prose
        // — it is because max_tokens now caps thinking AND response text together, and
        // thinking is on by default on Opus 5. Leaving it at 64000 would have spent an
        // unknown share of the old budget on reasoning and truncated the carve mid-unit
        // on exactly the large sources this path exists for. Sized from measured
        // density: real carves ran 595–740 output tokens per 1k source chars
        // (scripts/measure_chunk_output_headroom.js), so the prose alone needs ~64000
        // for a chunk at the 90k CHUNK_TARGET — the rest is the thinking channel.
        // max_tokens is a CAP, not a spend: raising it costs nothing on a carve that
        // finishes early.
        stream: true,
        max_tokens: 128000,
        // Opus 5 at medium effort (Taylor 2026-08-13), overriding AGENT_CONFIG.synthesis
        // (claude-haiku-4-5) for this call site only — the Master Decomposer's carve is
        // the pedagogy artifact every downstream agent builds on, and a weak carve
        // degrades silently rather than failing. `effort` must sit inside output_config;
        // top-level is ignored without error. Thinking needs no flag here: it is on by
        // default on Opus 5, and effort is what sets its depth.
        // COST: ~5x Haiku per token ($5/$25 vs $1/$5 per Mtok). Watch
        // token_usage WHERE endpoint='decompose-runner'.
        model: 'claude-opus-5',
        output_config: { effort: 'medium' },
        // AUDIT: display:'summarized' is the OTHER half of the silence (2026-09-15).
        // On Opus 5 `thinking.display` defaults to 'omitted' — a silent change from
        // Opus 4.6, where it was 'summarized'. Thinking still runs and is still
        // billed identically; the blocks just arrive with empty text, so a long
        // reasoning pass looks exactly like a dead stream to the idle watchdog.
        // This is also what the memory note `project_summit_decomposer_opus5` read as
        // "the SDK is dropping output_config": it is not, output_config is correct
        // here and always was. The empty thinking block is the documented default.
        //
        // Costs nothing: display controls VISIBILITY only, never whether thinking
        // happens or what it is billed at.
        thinking: { type: 'adaptive', display: 'summarized' },
        // NO PROMPT CACHE on this call site (2026-08-14). A carve runs once per
        // project and the next one is minutes or hours away, so the ephemeral cache
        // (5-minute TTL) is never read — measured 10,534 cache_creation / 0
        // cache_read on a real run. Writing it costs 1.25x input for a benefit that
        // by construction cannot arrive. The retry path does re-send within the TTL,
        // but a retry only happens on a failure and paying a 25% surcharge on EVERY
        // carve to discount the ~1-in-3 that retries is a losing trade.
        cache: false,
        endpoint: 'decompose-runner',
        // The stream watchdog (2026-09-04). Without it a stalled stream is awaited by
        // finalMessage() forever — the SDK's own request timeout does not reach a body
        // that has already started arriving. See MODEL_STREAM_IDLE_TIMEOUT_MS for why
        // this is an idle timer rather than a call ceiling, and for the wait-time
        // question it deliberately leaves open.
        idleTimeoutMs: MODEL_STREAM_IDLE_TIMEOUT_MS,
        // Records WHERE the stall landed (see diag.stall). Fire-and-forget by
        // construction: it only mutates the in-memory diag object, and the abort it
        // rides on proceeds whether or not this runs.
        onIdleAbort: (info) => d.stall(info),
        // Runs on success too. `stalls` only ever explains a FAILURE; this is what makes
        // a green carve say how close it came to the limit, which is the only way to know
        // whether the window is set anywhere near right.
        onStreamStats: (info) => d.streamStats(info),
        // Migration 100 — THE reason that migration exists. This call runs
        // outside any session, so before this line its cost (~$0.45/attempt,
        // and it retries) was invisible to the subscriber's spend cap.
        userId,
      },
    );
  } catch (e) {
    // A stall and a refusal are different failures wearing the same exception, and
    // collapsing them is what made the 2026-09-04 hang unreadable.
    //
    // MATCH ON THE CONSTRUCTOR, NOT ON `.name`. Every Anthropic SDK error inherits
    // `.name === 'Error'` — APIUserAbortError, APIConnectionTimeoutError and
    // APIConnectionError all report exactly that — so a `.name === 'AbortError'` check
    // is DEAD CODE against the real client and passes only against a hand-made error
    // object. Verified against @anthropic-ai/sdk 0.80.0. The message is checked as well,
    // because a constructor name can be minified away and neither signal is sturdy alone.
    const kind = (e && e.constructor && e.constructor.name) || '';
    const timedOut = !!e && (
      kind === 'APIUserAbortError'             // our watchdog called stream.abort()
      || kind === 'APIConnectionTimeoutError'  // the SDK's own request timeout
      || /aborted|timed out/i.test(e.message || '')
    );
    logger.error(
      `[decompose-runner] model call ${timedOut ? 'timed out' : 'failed'} `
      + `project=${projectId}:`, e && e.message,
    );
    return { ok: false, reason: timedOut ? 'model_timeout' : 'model_failed' };
  }
  d.phase('validate', chunkLabel);

  const input = extractToolInput(message, DECOMPOSE_SOURCE_TOOL_NAME);
  if (!input) {
    logger.error(
      `[decompose-runner] no tool block project=${projectId} `
      + `stop_reason=${message && message.stop_reason}`,
    );
    return { ok: false, reason: message && message.stop_reason === 'max_tokens' ? 'truncated' : 'no_tool_call' };
  }

  const prose = input.decomposed_source_material;
  const units = input.decomposition;
  const links = input.links;
  if (typeof prose !== 'string' || !prose.trim() || !Array.isArray(units) || units.length === 0) {
    // ADDITIVE (2026-08-14, same posture as the decomposition_invalid branch below):
    // carry out WHICH half was empty and what the model actually sent. `ok:false` is
    // unchanged, so no production caller behaves differently — none of them read past
    // `reason`. This exists because "empty_decompose" on its own is the least
    // actionable failure in the whole module: it collapses "emitted units but no
    // prose", "emitted prose but no units" and "emitted an empty tool call" into one
    // word, and the three have nothing to do with each other. Diagnosing it used to
    // require re-running a paid Opus carve with a hand-patched build.
    return {
      ok: false,
      reason: 'empty_decompose',
      emptiness: {
        proseType: typeof prose,
        proseChars: typeof prose === 'string' ? prose.length : 0,
        unitsIsArray: Array.isArray(units),
        unitCount: Array.isArray(units) ? units.length : 0,
        toolInputKeys: Object.keys(input || {}),
      },
    };
  }

  // #258: the REQUIRED payload gate. Validated against the MERGED unit set on a chunked
  // run — a chunk's depends_on and links legitimately point at units minted in an earlier
  // chunk, so validating the slice alone would reject every chunk after the first.
  // Reconcile validates ALONE: its output replaces the per-chunk work, so concatenating
  // would duplicate every unit_id and fail a correct stitch.
  const mergedUnits = (!reconcileMode && Array.isArray(carryForwardUnits) && carryForwardUnits.length)
    ? [...carryForwardUnits, ...units]
    : units;
  const mergedLinks = links;
  if (typeof deps.validateDecomposePayload !== 'function') {
    // Fail CLOSED. An unvalidated carve that stores is the silent-store → approve-409
    // dead-end the #258 gate exists to close.
    return { ok: false, reason: 'validator_unwired' };
  }
  const v = deps.validateDecomposePayload({ decomposition: mergedUnits, links: mergedLinks });
  if (!v.valid) {
    logger.error(
      `[decompose-runner] invalid payload project=${projectId}: ${JSON.stringify(v.errors).slice(0, 800)}`,
    );
    // ADDITIVE (2026-08-14): the rejected payload rides along on the failure.
    // `ok:false` still means "do not store", so every production caller behaves
    // exactly as before — none of them read past `reason`. The diff rig does: when
    // a candidate prompt produces a carve the #258 gate rejects, "it was rejected"
    // is a quarter of the finding and "here is the carve it produced, and here are
    // the errors" is the rest. Dropping it on the floor would make the rig report
    // the most interesting outcome as a bare reason string.
    // AUDIT: an `ok:false` payload is UNVALIDATED by construction. Anything that
    // reads it must treat it as untrusted and must never store it — the whole point
    // of the gate. It exists to be READ BY A HUMAN, not to be persisted.
    return {
      ok: false,
      reason: 'decomposition_invalid',
      payload: { units, prose, links: Array.isArray(links) ? links : [] },
      validationErrors: v.errors,
    };
  }

  return { ok: true, payload: { units, prose, links: Array.isArray(links) ? links : [] } };
}

// -----------------------------------------------------------------------------
// scheduleProjectDecompose — the trigger, debounced (#256).
// -----------------------------------------------------------------------------
// Fired when a project's SOURCE lands, which is the real "the project has its source"
// moment — a project is created empty and the file arrives on a later request, so
// carving at creation would carve nothing.
//
// TWO THINGS THIS HAS TO GET RIGHT, both of which a naive fire-on-upload gets wrong:
//
//  1. A MULTI-FILE UPLOAD IS A BURST, NOT N PROJECTS. Uploading three files fires this
//     three times. Without debouncing, the first call carves a source that is missing
//     the other two, and the later calls then find a stored carve and skip — leaving a
//     decomposition that describes a third of the material, with nothing anywhere
//     reporting a problem. The timer coalesces the burst and RESETS on each new file, so
//     the carve runs once, over everything.
//  2. A CARVE IS DERIVED FROM THE SOURCE, so a source change invalidates it. The stale
//     carve is cleared before re-running — but ONLY while the project is still being
//     designed. Once a master_gameplan exists the course is live: its sessions, its
//     fluency word bank and the learner's own production all hang off those unit_ids, and
//     re-carving would renumber the ground under them. A source added to a designed
//     project is left alone, loudly.
const DEBOUNCE_MS = 15000;
const _timers = new Map();   // projectId -> timeout handle

// Projects whose source changed WHILE a carve was running (Taylor ruled 2026-08-11).
//
// The debounce coalesces a burst of uploads, but only until the carve starts. A file
// that lands after that hits the _inFlight guard and returns 'already_in_flight' — and
// before this, that was the end of it: the running carve finished, wrote 'ready' for
// the OLD source alone, and the #263 gate opened on a course silently built from half
// the learner's material. Nothing re-carved, because the on-demand Architect fallback
// the module was designed around is exactly what the gate replaced.
//
// So the finishing run checks this set and goes again. Taylor's framing: uploading
// everything up front is the intended flow, and this is the safety net for when it
// isn't — not a workflow to encourage.
//
// AUDIT: in-process, like _inFlight, and deliberately not a distributed lock. On a
// multi-instance deploy the instance running the carve may not be the one that took
// the upload, in which case the re-carve is missed and the learner is back to the
// silent-omission behavior. The bound below is what keeps the cost finite.
const _pendingRecarve = new Set();

// A re-carve is a FULL re-run at full cost, so the loop is bounded rather than
// draining the set. Two passes covers the realistic case (a straggler file or two
// after the carve began); a learner still uploading after that gets the next
// debounce cycle rather than an unbounded chain of forced 32k runs.
const MAX_RECARVE_PASSES = 2;

function scheduleProjectDecompose({ projectId, userId, deps, logger = console, delayMs = DEBOUNCE_MS }) {
  if (!projectId || !userId || !deps) return { scheduled: false, reason: 'bad_arguments' };
  if (!deps.decomposeSplitEnabled) return { scheduled: false, reason: 'flag_off' };

  const existing = _timers.get(projectId);
  if (existing) clearTimeout(existing);

  const handle = setTimeout(async () => {
    _timers.delete(projectId);
    try {
      // Designed already? Leave it be — see (2) above.
      let project = null;
      try {
        project = await deps.db.getProject(userId, projectId);
      } catch (e) {
        logger.error(`[decompose-runner] pre-schedule project read failed project=${projectId}:`, e.message);
        return; // the in-handler gate remains the backstop
      }
      if (project && project.masterGameplan) {
        logger.log(
          `[decompose-runner] source changed on a DESIGNED project=${projectId} — `
          + 'leaving the existing carve in place (re-carving would renumber units the '
          + 'live course and word bank already reference)',
        );
        return;
      }
      // A carve is ALREADY RUNNING for this project, so this upload's material is not
      // in it. Mark the project for a re-carve and let the running pass pick it up when
      // it finishes — see _pendingRecarve. Returning silently here is what used to
      // strand the new file.
      if (_inFlight.has(projectId)) {
        _pendingRecarve.add(projectId);
        logger.log(
          `[decompose-runner] source landed mid-carve project=${projectId} — `
          + 'queued a re-carve so the new material is not silently omitted',
        );
        return;
      }

      // NEW MATERIAL = A FRESH BUDGET (#273 residue, Taylor ruled 2026-08-17). The
      // lifetime ceiling is only survivable because of this. decompose_attempts otherwise
      // only ever increments — nothing anywhere resets it — so without a reset the cap is
      // permanent, and a learner whose first PDF was unparseable stays locked out after
      // swapping in clean material, with no path back that does not involve editing the
      // database by hand.
      //
      // KEYED ON THE MATERIAL, NOT ON THE UPLOAD EVENT. The first cut reset on any call
      // here, which fires on upload — so re-uploading the SAME file bought another 9
      // attempts and the ceiling degraded to "9 per upload press". Worse, the exhausted
      // banner tells the learner to upload a file to get a fresh start, so our own copy
      // pointed at the loophole. Caught by intent-check before it shipped (2026-08-17).
      // The hash of the source we last reset for is the memory that makes "different
      // material" checkable instead of assumed; migration 079 holds it.
      //
      // Placed BEFORE the run: the run's own first attempt must count against the fresh
      // budget. Resetting afterwards would wipe that increment and quietly hand the
      // project an extra attempt every time.
      //
      // Fail-soft throughout, matching every other write on this path.
      // setProjectDecomposeStatus never throws by contract (db.js), so a failed reset —
      // including one against a database where migration 079 has not landed — leaves the
      // old counter in place. The learner keeps a ceiling that is too TIGHT rather than
      // the carve failing outright, and this deploys in either order.
      let budgetSourceText = '';
      try {
        budgetSourceText = await deps.db.getProjectSourceText(projectId);
      } catch (e) {
        logger.error(`[decompose-runner] budget source read failed project=${projectId}:`, e && e.message);
      }
      // AUDIT: getProjectSourceText returns '' on a READ ERROR as well as on genuine
      // emptiness (db.js), and the two are indistinguishable here. Granting a reset on ''
      // would let a transient database blip hand out a free budget — a money boundary
      // moved by an error nobody sees — so an empty read grants nothing. A project with
      // genuinely no source has nothing to carve anyway.
      if (budgetSourceText) {
        // ONE definition of "the same bytes", shared with the carve cache — see
        // sourceHashOf. Inlined here before migration 103; a second spelling of the
        // digest is how the budget reset and the cache would silently disagree.
        const budgetSourceHash = sourceHashOf(budgetSourceText);
        // `project` was read at the top of this handler for the designed-project guard.
        // NULL (every project predating migration 079) compares unequal to any real hash,
        // so the first upload after deploy grants exactly one reset and the column starts
        // working from there — the migration's failure direction is one free budget, never
        // a lockout.
        if (!project || project.decomposeBudgetSourceHash !== budgetSourceHash) {
          await writeStatus(deps, projectId, { resetAttempts: true, budgetSourceHash }, logger);
        } else {
          logger.log(
            `[decompose-runner] same material re-uploaded project=${projectId} — `
            + 'attempt budget NOT reset',
          );
        }
      }

      for (let pass = 0; pass <= MAX_RECARVE_PASSES; pass += 1) {
        // Consume the marker BEFORE the run: anything that arrives during this pass
        // must re-set it and earn its own pass, rather than being cleared by ours.
        _pendingRecarve.delete(projectId);

        // Clear the stale carve so the re-run derives from the CURRENT full source.
        // Fail-soft: if the clear fails, runProjectDecompose's already-decomposed check
        // makes the run a no-op rather than storing a mixed carve.
        if (typeof deps.db.clearProjectDecomposeOutput === 'function') {
          try {
            await deps.db.clearProjectDecomposeOutput(projectId);
          } catch (e) {
            logger.error(`[decompose-runner] stale-carve clear failed project=${projectId}:`, e.message);
            return;
          }
        }
        // #263: the scheduled run auto-retries the transient bucket. Before the gate a
        // failure here cost latency; now it costs access, so it is worth the retry.
        const r = await runProjectDecomposeWithRetry({ projectId, userId, deps, logger });
        if (!r.ran && r.reason !== 'already_decomposed' && r.reason !== 'no_source') {
          logger.error(`[decompose-runner] background run did not complete project=${projectId} reason=${r.reason}`);
          return;   // a failed carve keeps its failure status; re-running would mask it
        }
        if (!_pendingRecarve.has(projectId)) return;
        if (pass === MAX_RECARVE_PASSES) {
          // Bounded on purpose. The next upload's debounce starts a fresh cycle, so the
          // material is not lost — it just waits rather than chaining runs here.
          logger.log(
            `[decompose-runner] re-carve cap reached project=${projectId} — `
            + 'later uploads will be picked up by the next debounce cycle',
          );
          _pendingRecarve.delete(projectId);
          return;
        }
        logger.log(`[decompose-runner] re-carving project=${projectId} (pass ${pass + 2}) — source changed mid-run`);
      }
    } catch (e) {
      // Detached from any request — an escaped throw here is an unhandled rejection.
      logger.error(`[decompose-runner] scheduled run threw project=${projectId}:`, e && e.message);
    }
  }, delayMs);
  // Never hold the process open for a warm-start optimization.
  if (typeof handle.unref === 'function') handle.unref();
  _timers.set(projectId, handle);
  return { scheduled: true };
}

module.exports = {
  runProjectDecompose,
  runProjectDecomposeWithRetry,   // #263 — the auto-retry entry point
  scheduleProjectDecompose,
  // 2026-08-14 — the Master-Decomposer diff rig's entry point. Exported rather than
  // re-implemented because `basePrompt` is already an argument here: swapping the
  // prompt under test is a parameter change, so the rig's call is production's call
  // with one substitution, and that is the ONLY difference it can claim.
  // AUDIT: this bypasses runDecomposeCore, which means it also bypasses the
  // already-decomposed check, the status writes, the _inFlight guard and the store.
  // That is correct for a rig (it must never write a carve), and it is why this must
  // NOT become the way anything in production runs a turn.
  runOneTurn,
  extractToolInput,      // exported for unit tests
  // Migration 103 / #273 — the ONE definition of "the same source bytes", shared by the
  // attempt-budget reset and the carve cache. Exported so a test can pin that they
  // agree, and so a future caller hashes through this rather than spelling it again.
  sourceHashOf,
  // THE ONE IDLE WINDOW (2026-09-15). Exported so lib/probe-carve.js reads this exact
  // resolved number instead of parsing DECOMPOSE_IDLE_TIMEOUT_MS a second time. Two
  // watchdogs that can drift apart is the bug this export exists to prevent: the env
  // var would be tuned once, one path would pick it up, and the other would keep an
  // old hardcoded window with nothing reporting the difference.
  MODEL_STREAM_IDLE_TIMEOUT_MS,
  // #263 — the gate's vocabulary. deriveDecomposeState is the ONE place a raw status
  // row becomes the state the frontend renders; server.js and the tests both use it
  // rather than re-deriving, so a bucket ruling can only be changed in one place.
  deriveDecomposeState,
  reapStaleRunning,
  bucketForReason,
  STALE_RUNNING_MS,
  STALE_RUNNING_HEARTBEAT_MS,
  HEARTBEAT_MS,
  MODEL_STREAM_IDLE_TIMEOUT_MS,
  createRunDiag,
  MAX_AUTO_ATTEMPTS,
  MAX_TIMEOUT_ATTEMPTS, // a stalled stream stops early — 2026-09-08
  MAX_TOTAL_ATTEMPTS,   // #273 residue — the lifetime learner-retry spend ceiling
  DECOMPOSE_USER_MESSAGE,
  DEBOUNCE_MS,
};
