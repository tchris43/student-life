// ============================================================
// MODULE: probe engine — SECRET: a probe session's lifecycle — who may start/resume,
//   the turn loop, ending, scoring exactly once, rescuing stranded scores, reading results.
// PUBLIC INTERFACE (what other code may call):
//   startOrResume(req,res,deps)        — POST /api/probe/v2/start: hand back THEIR scan or mint one
//   findOwnScan(req,res,deps)          — GET /api/probe/v2/my-session: same pick, read-only
//   runTurn(req,res,deps)              — one learner turn over SSE (from /api/chat)
//   finish(req,res,deps)               — POST /api/probe/v2/finish: pose the closing problem, or score
//   answerClosingProblem(req,res,deps) — POST /api/probe/v2/transfer: store the one answer, score
//   readTranscript(req,res,deps)       — GET …/:sessionId/transcript: the learner's own replay
//   readResult(req,res,deps)           — GET …/:sessionId/result: the student's view + recovery
//   scoreOnce(deps,{sessionId,userId,endId}) — claim, grade, write; at most one Scorer run wins
//   sweepStrandedScorings(deps)        — boot/interval rescue for scans whose tab closed
//   missingAgreements(agreements)      — ['terms','consent'] not on record ([] = may start)
//   PHASES, PROBE_V2_PHASES and the tuning constants — read-only
// CALLED BY: server.js (routes + boot sweep), lib/probe/wiring.js, lib/probe-v2.js (aliases)
//   ASKS: lib/probe/modes/index.js (the only door to pedagogy), lib/probe/phases.js,
//   lib/probe/disclosure.js, lib/generation-failures.js, lib/model-stream.js; db/model/
//   prompts only through injected deps
// RULES IT ENFORCES: #84–#87 the link returns the learner's OWN probe (unfinished ->
//   resume, reported -> report, incomplete -> new attempt; the material owner previews
//   fresh — selection lives in db.getOwnProbeSessionForMaterial); #88 a failed lookup
//   fails closed; #94, #103–#108 terms + consent before any NEW probe (missingAgreements —
//   server.js's other two doors call it too); locked disclosed_mode on resume;
//   score exactly once (atomic_begin_scoring claim) + stranded recovery (poll + sweep,
//   one shared recovery ledger); #64 only a no-argument end signal may end a truncated
//   turn; #111 engine owns lifecycle, modes own pedagogy (never branch on a mode name).
// TO CHANGE …:
//   add a probe mode → don't touch this file; see lib/probe/modes/index.js
//   change who may start a probe → startOrResume + missingAgreements (and the two
//     server.js doors that call missingAgreements); mirror tests/contracts/probe-engine-start.test.js
//   change what the student sees of a report → the mode's studentReportView, not readResult
//   add a step after grading → a new OPTIONAL dep in scoreOnce, fail-soft, before
//     persistReports (the phase flip); wire it in lib/probe/wiring.js
// NOT YET: modeFor(null) on the result read (and in wiring's scoring deps); a failed
//   probe_config read in runTurn falls back to the browser's probeMode (lock the variant
//   on the session before a 2nd mode); two other probe starts still live in server.js
//   (project first-session, intake -> probe); no enrollment check (TODO real-entry-gate);
//   recovery ledger is per process.
// TESTS THAT PIN IT: tests/contracts/probe-engine-start.test.js, probe-engine-turn.test.js,
//   probe-engine-scoring.test.js, probe-engine-result.test.js, stream-consumers-probe.test.js,
//   tests/unit/probe-scoring-stampede.test.js, tests/unit/probe-v2-failed-turn.test.js
// ============================================================
// =====================================================================
// lib/probe/engine.js — THE PROBE ENGINE: a scan's lifecycle, for every mode.
// =====================================================================
//
// IN ONE LINE: everything that happens to a probe session BETWEEN "a student opened
// the link" and "the student reads their report", except what is taught or measured
// — that is the mode's (lib/probe/modes/). Design B, rulings ledger #111/#115.
//
// THE ENGINE'S ANSWERS (its public API), in the caller's words:
//
//   startOrResume(req, res, deps)      POST /api/probe/v2/start — hand the student
//                                      THEIR scan (unfinished -> resume, report ->
//                                      report, incomplete -> new attempt; the owner
//                                      always previews fresh), or mint a new one only
//                                      with terms + consent on record
//   findOwnScan(req, res, deps)        GET /api/probe/v2/my-session — the same pick,
//                                      read-only; never mints
//   runTurn(req, res, deps)            one learner turn, from the /api/chat hand-off:
//                                      gates, the mode's model input, the stream, the
//                                      transcript, the mode's signals, the end of scan
//   finish(req, res, deps)             POST /api/probe/v2/finish — the finish button:
//                                      pose the closing problem, or score
//   answerClosingProblem(req, res, deps)  POST /api/probe/v2/transfer — store the ONE
//                                      unaided answer, then score; say nothing back
//   readTranscript(req, res, deps)     GET …/:id/transcript — the learner's own replay
//   readResult(req, res, deps)         GET …/:id/result — what this student may see of
//                                      their result; re-fires a stranded score
//   scoreOnce(deps, { sessionId, userId, endId })   claim, grade, write — exactly once
//   sweepStrandedScorings(deps)        the boot / 5-minute rescue for closed tabs
//   missingAgreements(agreements)      ['terms','consent'] not on record — the ONE
//                                      rule every door that starts a probe applies
//
// Every handler takes injected deps (lib/probe/wiring.js builds the real ones from
// db.js, lib/ai-gateway.js and lib/prompt-registry.js), so the engine never imports
// db.js or server.js and runs in a unit test with plain fakes.
//
// WHAT THE ENGINE NEVER DOES: decide pedagogy. It asks modes.modeFor(config) for the
// mode and never branches on a mode or variant name. Grep this file for 'gapfinder',
// 'pretest' or 'lecture' — only comments and file paths may match.
//
// HISTORY. Moved out of lib/probe-v2.js (the lifecycle half) and server.js (the
// /start and /my-session route bodies) on 2026-10-06 — refactor step 2. Code is
// verbatim except where marked "AUDIT: BORDER" (a call into the mode replacing the
// pedagogy that used to sit inline) and the renames below; lib/probe-v2.js keeps
// every old name as an alias. Comments inside moved code that say "handleProbeV2Chat"
// mean runTurn, "runScoringTrigger" means scoreOnce, and "server.js" / line numbers
// describe where the code used to sit.
//
// PINNED BY tests/contracts/probe-engine-{start,turn,scoring,result}.test.js, written
// against the pre-move code and unchanged by the move.
// =====================================================================
'use strict';

// #282 / migration 083 — the instrument that writes down a turn that did not
// happen. probe-v2 is the FALL PILOT's path and was the last of the three
// generating surfaces still recording nothing on failure (fluency-drill.js:813
// and probe-chat.js:580 were already wired). With ~30 students on Sonnet at
// once, 429s are likely and every one of them was invisible.
const { recordGenerationFailure, PHASE, TURN_FAILED_MARKER } = require('../generation-failures.js');
const { PHASES, PROBE_V2_PHASES } = require('./phases.js');
const { DISCLOSURE_NOTICES } = require('./disclosure.js');
// AUDIT: BORDER. The ONLY way into pedagogy. Never require a mode file directly.
const modes = require('./modes/index.js');

// THE AGREEMENTS RULE (Taylor, rulings #94/#103/#104): a NEW probe reports the
// student's name and gaps to their professor, so it needs a terms acceptance AND a
// consent record on file. Returns what is missing, in that order ([] = may start).
// One copy of the rule for every door that starts a probe: /start (below), the
// project's first-session probe and the intake -> probe hand-off (server.js).
// AUDIT: a thrown or failed READ is the caller's to handle (each refuses with 503);
// this only answers for a read that succeeded.
// CONTRACT missingAgreements(agreements: { terms: any, consent: any }) -> ('terms'|'consent')[]
//   Pure. Truthiness decides; order is always terms then consent.
//   PRECONDITIONS: agreements is an object (null throws a TypeError) — pass the result
//     of db.getProbeStartAgreements, never a failed read.
function missingAgreements(agreements) {
  return ['terms', 'consent'].filter((k) => !agreements[k]);
}


// Spec: Scorer "retries twice; on final failure → results_delayed" → 3 attempts.
const SCORER_MAX_ATTEMPTS = 3;
// Spec: ">5 exchanges → Scorer runs; ≤5 → incomplete, no Scorer".
const MIN_EXCHANGES_TO_SCORE = 5;

// Ceilings on the two post-Scorer enrichment steps, which now run BEFORE the
// session flips to probe_v2_report (see the long note at 6a). They bound how long
// a learner can be held on the scoring screen by an enrichment that is, by
// contract, optional. The card build is one serial model call per probed
// principle, so its ceiling is the looser of the two.
// How long a session may sit in 'probe_v2_scoring' before /result treats the claim
// as DEAD and re-fires scoring (2026-08-28).
//
// WHY THIS EXISTS. atomic_begin_scoring's stale-lease branch (028_probe_v2.sql:130)
// was written so a scoring run that dies can be re-claimed — but nothing ever called
// it. /finish and /transfer both refuse anything that is not 'probe_v2_active', so
// once the phase flips there was no live path back and the learner polled
// 'results_delayed' forever. That is the one way a student finishes a scan and never
// gets a report, and a whole class finishing at once is when it fires (a redeploy
// mid-burst, or a Scorer that exhausts its 3 attempts).
//
// WHY FIVE MINUTES, and not the RPC's own one. The RPC's 1-minute lease is refreshed
// by touchScoringLease, but the FIRST refresh only happens after the Scorer returns
// (see the retry loop below), so the longest legitimate gap between stamps is a full
// 3-attempt Scorer chain — ~68s per attempt on recorded usage, so ~3.5 min. A
// threshold under that would re-fire healthy scores. Five minutes clears the worst
// case with margin; the cost of being wrong is one duplicate Scorer (~$0.09,
// last-write-wins), while the cost of being too slow is a student with no report.
//
// AUDIT: this is a CEILING on a learner's wait for a broken score, not a target. If
// the Scorer chain ever gets slower — more attempts, a slower model, a retry backoff
// — raise this with it, or healthy runs start getting scored twice.
const STALE_SCORING_MS = 5 * 60 * 1000;

// HOW MANY TIMES ONE SESSION MAY BE RECOVERED, and the ledger that counts it.
//
// WHY A CAP IS REQUIRED, not a nicety. Two of the trigger's non-scoring outcomes
// leave the session in exactly the state that qualifies it as dead again:
//   * every Scorer attempt fails  -> markResultsDelayed NULLs the stamp (db.js:6323),
//     and a NULL stamp reads as dead. Against a DETERMINISTIC failure (a payload the
//     validator always rejects, an over-length transcript, a bad scorer draft) this
//     re-fires a 3-call Sonnet chain forever, for as long as any tab is polling.
//   * no_payload (:110) and the thin-session branch (:99) return WITHOUT claiming, so
//     no stamp is ever written and the session re-qualifies on the very next poll —
//     every 2.5s, two DB round-trips a tick, and the learner never leaves the spinner.
// Pre-2026-08-28 that NULL was inert because nothing re-claimed. The recovery is what
// turns it into a spend faucet, so the recovery is what has to bound it.
//
// IN PROCESS, NOT IN THE DB, deliberately. A restart is itself a legitimate reason a
// session needs recovering again (that is the redeploy-mid-class case this whole
// mechanism exists for), so resetting the count on restart is the behaviour we want,
// not a limitation we tolerate. It also keeps the fix free of a migration — this ships
// on a branch where an unapplied migration would leave it silently inert.
//
// AUDIT: per PROCESS, so N Render instances would allow N x MAX_RECOVERY_ATTEMPTS.
// Summit runs a single web process today; if that ever changes, this cap needs a
// column instead. The floor under it is unchanged either way — atomic_begin_scoring
// still admits exactly one claim at a time, so the cap bounds SPEND, never correctness.
const MAX_RECOVERY_ATTEMPTS = 2;
// Bounded so a long-lived process cannot accumulate a map entry per session forever.
const RECOVERY_LEDGER_MAX = 2000;
const _recoveryLedger = new Map();   // sessionId -> attempts made this process

// internal — not part of the interface (exported only as a test seam)
// Returns true and records the attempt when this session may be recovered again.
// Also enforces a MINIMUM SPACING between attempts, which is what covers the
// no_payload / thin-session cases: those never write a lease stamp, so the stamp is
// not a usable clock for them and the ledger has to be.
function _claimRecoverySlot(sessionId, now = Date.now()) {
  const prior = _recoveryLedger.get(sessionId);
  if (prior) {
    if (prior.attempts >= MAX_RECOVERY_ATTEMPTS) return false;
    if (now - prior.lastAt < STALE_SCORING_MS) return false;
    prior.attempts += 1;
    prior.lastAt = now;
    // Re-insert so eviction below is least-recently-used, not insertion-ordered.
    _recoveryLedger.delete(sessionId);
    _recoveryLedger.set(sessionId, prior);
    return true;
  }
  if (_recoveryLedger.size >= RECOVERY_LEDGER_MAX) {
    // Map preserves insertion order; drop the oldest. Evicting a session only
    // restores its recovery budget, so the failure mode of eviction is "slightly
    // more spend", never "a learner cannot be recovered".
    const oldest = _recoveryLedger.keys().next();
    if (!oldest.done) _recoveryLedger.delete(oldest.value);
  }
  _recoveryLedger.set(sessionId, { attempts: 1, lastAt: now });
  return true;
}

// Test seam only. Never called from server code.
function _resetRecoveryLedger() { _recoveryLedger.clear(); }

const CARD_BUILD_TIMEOUT_MS = 150000;
const CLOSING_READ_TIMEOUT_MS = 60000;

// internal — not part of the interface (exported as _withTimeout for one ordering test)
// Bound a promise WITHOUT cancelling it: on expiry this rejects, the caller's
// catch swallows it, and the underlying model call is simply no longer awaited.
// The timer is always cleared so a fast path cannot hold the event loop open —
// which in a test run would leave the process hanging after the last assertion.
function withTimeout(promise, ms, label) {
  let timer = null;
  const expiry = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, expiry]).finally(() => { if (timer) clearTimeout(timer); });
}

// runScoringTrigger — fired when a probe session ends (Prober's end_probe OR the
// finish button). The race-safe, idempotent core of plan §2.4.
//
// deps (all async, injected so this stays pure + unit-testable):
//   beginScoring(sessionId, userId, endId) → bool   atomic_begin_scoring RPC;
//                                            TRUE iff THIS call transitioned
//                                            active→scoring AND userId owns the
//                                            session (ownership enforced at the
//                                            data layer — a non-owner flips zero
//                                            rows → FALSE → no scoring).
//   countExchanges(sessionId) → int         user/assistant exchange count
//   getTranscript(sessionId) → messages[]
//   getPayload(sessionId) → payload          Decomposer payload (+ answer key)
//   runScorer({transcript, payload}) → { student_report, prof_report }  (may throw)
//   persistReports(sessionId, { student, prof })   FIREWALL: separate fields
//   setIncomplete(sessionId)
//   markResultsDelayed(sessionId)
//
// CONTRACT (exported as scoreOnce) runScoringTrigger(deps, { sessionId, userId, endId })
//   -> Promise<{ scored: true }
//            | { scored: false, reason: 'incomplete', exchanges }
//            | { scored: false, reason: 'no_payload' }
//            | { scored: false, reason: 'already_scoring' }
//            | { scored: false, reason: 'results_delayed', error }>
//   deps: as listed above, plus optional getProbeMode, getTransfer, touchScoringLease,
//     buildCards + persistCards, buildClosingRead + setTransfer, onScored
//     (lib/probe/wiring.js buildProbeScoringDeps builds the real set).
//   PROMISES: at most one call per session gets past the claim (beginScoring), however
//     many end_probe / finish / recovery triggers race; optional deps fail soft and
//     never turn a real score into a failure.
//   SIDE EFFECTS: ≤5 exchanges -> setIncomplete (phase incomplete, no model call).
//     Otherwise: claim (phase -> scoring) -> up to SCORER_MAX_ATTEMPTS Scorer calls
//     (token_usage endpoint 'probe-score', via the gateway) -> lease refresh -> optional
//     cards + closing read (more model calls) -> persistReports (phase -> report; THE
//     commit point) -> onScored. All Scorer attempts failing -> markResultsDelayed.
//   ERRORS: a throw from countExchanges / getPayload / beginScoring / getTranscript /
//     persistReports / setIncomplete / markResultsDelayed REJECTS to the caller; Scorer
//     throws are caught and retried.
//   ORDERING: count and payload are checked BEFORE the claim so a transient failure
//     never spends it; enrichment runs BEFORE persistReports so 'ready' means complete.
//   DON'T: call the grader directly to "re-score" — always go through this (the claim
//     is what makes it exactly-once).
async function runScoringTrigger(deps, { sessionId, userId, endId }) {
  // 1. Count BEFORE claiming. If this throws (transient DB), the session is
  //    left untouched (NO claim taken) → immediately retryable, no lease wait.
  const exchanges = await deps.countExchanges(sessionId);

  // 2. Thin/abandoned session (≤5): not scored. No claim needed; setIncomplete
  //    is phase-guarded so it can't clobber a concurrently-scored session.
  if (exchanges <= MIN_EXCHANGES_TO_SCORE) {
    await deps.setIncomplete(sessionId);
    return { scored: false, reason: 'incomplete', exchanges };
  }

  // 3. Payload is a prerequisite — fetch + check it BEFORE claiming. A missing
  //    payload is a STRUCTURAL/config error (material unpublished/deleted), not
  //    transient: don't claim, don't run the Scorer (no ungrounded judgment),
  //    leave the session active to retry once the config is fixed. The entry gate
  //    normally prevents this; this is the defensive backstop.
  const payload = await deps.getPayload(sessionId);
  if (!payload) {
    console.error(`[probe-v2] no payload for session ${sessionId} — cannot score (material unpublished/missing)`);
    return { scored: false, reason: 'no_payload' };
  }

  // 4. Owner-scoped, idempotent, lease-recoverable claim — taken only NOW, when
  //    we're actually going to score, so a count/payload failure never spends it.
  //    The RPC's WHERE guard (phase='probe_v2_active' AND user_id=userId, or a
  //    stale lease) makes end_probe-twice and end_probe∥finish-button resolve to
  //    one Scorer run, AND blocks a non-owner (zero rows → FALSE). Ownership is
  //    also checked at the endpoint (404); this is the data-layer backstop.
  const claimed = await deps.beginScoring(sessionId, userId, endId);
  if (!claimed) return { scored: false, reason: 'already_scoring' };

  // 5. Score with retry. The transcript persists regardless, so a transient
  //    Scorer failure degrades to "results delayed", never a dead error.
  //    probeMode (optional dep): the material's creator-chosen mode, surfaced to
  //    the Scorer so its Gap-Finder "placement, not verdict" framing is told,
  //    not inferred. FAIL-SOFT: missing dep or a throwing lookup scores exactly
  //    as before — a config read must never cost the learner their report.
  const transcript = await deps.getTranscript(sessionId);
  let probeMode = null;
  if (deps.getProbeMode) {
    try { probeMode = await deps.getProbeMode(sessionId); } catch (_) { probeMode = null; }
  }
  // transferClose (081): read ONCE, before the retry loop — re-reading per attempt
  // would bill an extra query on every scorer retry for a value that cannot change
  // mid-scoring. Fail-soft: a missing column, a failed pose, or a probe that never
  // ran a close all yield null, and the Scorer sees exactly what it saw before this
  // shipped.
  let transferClose = null;
  if (deps.getTransfer) {
    try { transferClose = await deps.getTransfer(sessionId); } catch (_) { transferClose = null; }
  }
  let reports = null;
  let lastErr = null;
  for (let attempt = 1; attempt <= SCORER_MAX_ATTEMPTS; attempt += 1) {
    try {
      // sessionId is threaded for cost attribution only (migration 066) — the
      // Scorer is the most expensive single call in a probe, so a per-session
      // cost view without it is materially wrong.
      reports = await deps.runScorer({ transcript, payload, probeMode, sessionId, transferClose });
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (!reports) {
    await deps.markResultsDelayed(sessionId);
    return { scored: false, reason: 'results_delayed', error: lastErr && lastErr.message };
  }

  // 6a. ENRICHMENT BEFORE THE PHASE FLIP (2026-08-24).
  //
  // Both blocks below write columns the report RENDERS FROM, and both used to run
  // AFTER persistReports — which is what flips the session to probe_v2_report and
  // therefore what makes /result answer 'ready'. The client polls, takes the first
  // 'ready', and renders once: so on a real probe (13 principles = 13 serial
  // matcher calls, a minute-plus) it reliably caught probe_cards still NULL and
  // fell back to the Scorer's plain prose. The learner never saw the card report
  // at all unless they happened to reload afterwards.
  //
  // Moving them ahead of the flip makes 'ready' mean "the whole report is here".
  // The fail-soft contract is UNCHANGED — a card build is still an enhancement to
  // a report the learner has already earned, and must never be able to turn a
  // successful score into a failure. That is now held by three things instead of
  // by ordering: errors are swallowed here (as before), the deps are optional (as
  // before), and each block is bounded by a timeout so a hung matcher costs the
  // enrichment and not the report.
  //
  // AUDIT: withTimeout stops WAITING; it cannot cancel the in-flight model call.
  // A build that overruns may still land its write later, after the session has
  // gone to probe_v2_report — which is exactly today's behavior for that session
  // (prose fallback now, real report on reload). The timeout bounds the learner's
  // wait, it does not abort the work.

  // LEASE REFRESH. atomic_begin_scoring treats a session that has been in
  // 'probe_v2_scoring' for over a minute as an abandoned claim and lets anyone
  // re-take it — a one-minute figure sized when the Scorer was the only work done
  // under the claim. The two blocks below are now inside it, so without this
  // re-stamp a live score looks dead a minute in, and a second finish-click buys a
  // whole second Scorer + card build. Optional dep and never throws: a caller that
  // doesn't inject it gets exactly today's behavior.
  if (deps.touchScoringLease) {
    try { await deps.touchScoringLease(sessionId); }
    catch (err) { console.error(`[runScoringTrigger] lease refresh failed session=${sessionId}:`, err && err.message); }
  }

  // Misconception cards (2026-08-17, migration 080). Fully optional: both deps
  // absent (flag off, or a caller that does not inject them) → exactly today's
  // behavior. Errors are swallowed inside buildCards and persistCards, and guarded
  // again here.
  if (deps.buildCards && deps.persistCards) {
    try {
      const cards = await withTimeout(deps.buildCards({
        gaps: reports.principle_gaps,
        sessionId,
        // The transcript lets the matcher COPY the learner's own sentence (the
        // report highlights it in their session pane); the hierarchy is what makes
        // "never probed" distinguishable from "held".
        transcript,
        principleHierarchy: (payload && payload.principle_hierarchy) || null,
      }), CARD_BUILD_TIMEOUT_MS, 'card build');
      if (Array.isArray(cards) && cards.length) await deps.persistCards(sessionId, cards);
    } catch (err) {
      console.error(`[runScoringTrigger] card build failed session=${sessionId}:`, err && err.message);
    }
  }

  // Closing-answer read (2026-08-17). Walks the closing problem's rubric against
  // the learner's unaided answer so the report can say what the answer did and did
  // not do, instead of a bare number. Optional dep, fail-soft, and runs only when a
  // close actually happened. Same race as the cards: probe_transfer.read is read by
  // the report renderer, so it has to be in place before 'ready' too.
  if (deps.buildClosingRead && deps.setTransfer && transferClose && transferClose.problem) {
    // Re-stamp again: the card build above may have burned most of a lease on its
    // own, so one refresh at the top of the enrichment phase is not enough.
    if (deps.touchScoringLease) {
      try { await deps.touchScoringLease(sessionId); }
      catch (err) { console.error(`[runScoringTrigger] lease refresh failed session=${sessionId}:`, err && err.message); }
    }
    try {
      const read = await withTimeout(deps.buildClosingRead({
        problem: transferClose.problem,
        rubric: transferClose.rubric,
        answer: transferClose.learner_answer,
        sessionId,
      }), CLOSING_READ_TIMEOUT_MS, 'closing read');
      if (read) await deps.setTransfer(sessionId, { read });
    } catch (err) {
      console.error(`[runScoringTrigger] closing read failed session=${sessionId}:`, err && err.message);
    }
  }

  // 6b. FIREWALL: the two reports go to SEPARATE fields, never co-mingled. The
  //    student endpoint reads `student` only; the prof endpoint reads `prof`.
  //    THIS is the commit point — it flips the phase to probe_v2_report, which is
  //    what makes /result say 'ready'. Everything the report renders from is
  //    already written above.
  await deps.persistReports(sessionId, {
    student: reports.student_report,
    prof: reports.prof_report,
    principleGaps: reports.principle_gaps, // now carries [{principle_id, score}]
    lectureScore: reports.lecture_score,
    // Migration 088 — the arrival screen's opening sentence. Optional at every
    // layer: absent here → NULL in the column → the renderer's band-text fallback.
    headline: reports.headline,
    // Migration 078 — persisted for EVERY probe, not just project-bound ones.
    // Passed unenriched: the label-joining below is for the memory line, and
    // freezing labels here would go stale if the material is re-decomposed.
    gapClasses: reports.gap_classes,
  });

  // Optional post-score hook (first-session-probe bridge — Mechanism B). Injected
  // ONLY for project-bound probes via buildProbeScoringDeps; standalone probes pass
  // no onScored, so the core is unchanged for them. Errors are isolated by the hook
  // itself, but guard here too so a hook bug can never turn a real score into a throw.
  if (deps.onScored) {
    // #195 item 7a: pass the gap classes in-memory, ENRICHED WITH LABELS for the
    // memory line (the raw values are persisted separately — migration 078). null
    // when Scott's scorer prompt doesn't emit them → the hook writes today's memory.
    // Each class is enriched with the principle's human LABEL from the payload —
    // the Architect never receives the probe's id→label map, so a bare id like
    // "p3" would be opaque to it and the routing line would silently fail
    // (Taylor 2026-07-28: label in the line, id kept for traceability).
    let gapClasses = null;
    if (Array.isArray(reports.gap_classes) && reports.gap_classes.length > 0) {
      const labelById = new Map(
        (Array.isArray(payload && payload.principle_hierarchy) ? payload.principle_hierarchy : [])
          .filter((p) => p && typeof p.id === 'string')
          .map((p) => [p.id, typeof p.label === 'string' ? p.label : null]),
      );
      gapClasses = reports.gap_classes.map((g) => ({
        ...g,
        label: (g && labelById.get(g.principle_id)) || null, // null → memory line falls back to the id
      }));
    }
    try { await deps.onScored(sessionId, { gapClasses }); }
    catch (err) { console.error(`[runScoringTrigger] onScored hook failed session=${sessionId}:`, err.message); }
  }
  return { scored: true };
}

// handleProbeV2Close — the end_probe / finish-button HTTP handler. Guards the
// entry into scoring with auth/owner/phase gates, then fires runScoringTrigger.
//
// deps (injected for testability):
//   isValidSessionId(id) → bool
//   getSessionMeta(sessionId) → { userId, phase, ... } | null
//   runScoringTrigger(scoringDeps, { sessionId, userId, endId }) → result
//   scoringDeps           the db-backed deps object for runScoringTrigger
//   newEndId?()           → string idempotency stamp (defaults to a random uuid)
//
// AUTHZ: ownership is enforced HERE with a 404-not-403 (no existence leak),
// AND again at the data layer by the owner-scoped atomic_begin_scoring RPC.
// A non-owner or wrong-phase request never reaches runScoringTrigger.
//
// CONTRACT (exported as finish) handleProbeV2Close(req: { user_id, body: { sessionId } },
//   res, deps + optional poseTransfer) -> Promise<express response>
//   RESPONDS: 401 sign_in_required · 400 invalid_session_id · 404 session_not_found
//     (missing OR someone else's) · 409 wrong_phase · 200 { ok, status:'transfer', problem }
//     when a closing problem was posed · else 200 { ok, ...scoreOnce result }.
//   SIDE EFFECTS: poseTransfer writes probe_transfer; otherwise scoring runs AWAITED
//     inside this request (see scoreOnce).
//   ERRORS: a rejected getSessionMeta or scoring dep is NOT caught here, nor in the
//     server.js route — Express 5 hands the rejection to its error handler (a 500).
async function handleProbeV2Close(req, res, deps) {
  const { isValidSessionId, getSessionMeta, runScoringTrigger: trigger, scoringDeps } = deps;

  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });

  const sessionId = req.body && req.body.sessionId;
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }

  const session = await getSessionMeta(sessionId);
  // 404 (not 403) on not-found OR cross-user — same no-leak pattern as
  // /api/my-sessions/:id. Never reveal that someone else's session exists.
  if (!session || session.userId !== req.user_id) {
    return res.status(404).json({ error: 'session_not_found' });
  }
  // Only an in-progress probe session can be closed. A session already scoring /
  // reported / incomplete → 409 (recovery of a stuck 'scoring' session is the
  // result endpoint's job via the lease, not this handler).
  if (session.phase !== PHASES.ACTIVE) {
    return res.status(409).json({ error: 'wrong_phase', phase: session.phase });
  }

  // ── Transfer close (2026-08-17, migration 081) ────────────────────────────
  // Before scoring, the scan poses ONE unaided problem and takes ONE answer.
  // Fully optional: without the deps (flag off) this block does not exist and the
  // handler scores immediately, exactly as it did before.
  //
  // NO MODEL CALL. The problem is a Decomposer seed, posed verbatim with a fixed
  // line. That is deliberate — a model asked to "present" it could reword it,
  // simplify it, or hint, and the whole value of the close is that the learner
  // commits to something unled. The rules in prompts/agent_transfer_close.md are
  // enforced structurally here instead: there IS no agent turn to misbehave.
  if (deps.poseTransfer) {
    const posed = await deps.poseTransfer(sessionId);
    if (posed && posed.problem) {
      return res.status(200).json({ ok: true, status: 'transfer', problem: posed.problem });
    }
    // posed === null → no usable second problem in this material, or the write
    // failed. Fall through and score, which is the pre-transfer behaviour.
  }

  const endId = deps.newEndId ? deps.newEndId() : require('crypto').randomUUID();
  const result = await trigger(scoringDeps, { sessionId, userId: req.user_id, endId });
  return res.status(200).json({ ok: true, ...result });
}

// handleProbeV2TransferAnswer — takes the learner's ONE unaided answer to the
// closing problem, stores it, and triggers scoring.
//
// THE HARD SEAL, structurally: this endpoint has no reply. It stores and scores.
// There is no path by which Summit says anything about the answer, however wrong
// it is — the same guarantee agent3.md § THE HARD SEAL states in prose for the
// session's close, here made impossible to violate.
//
// A blank answer is still an answer. "I don't know" is evidence about what the
// learner can produce cold, and rescuing it (a hint, a smaller version, another
// attempt) would destroy exactly the evidence the close exists to collect.
//
// CONTRACT (exported as answerClosingProblem) handleProbeV2TransferAnswer(
//   req: { user_id, body: { sessionId, answer } }, res, deps: { isValidSessionId,
//   getSessionMeta, setTransfer, runScoringTrigger, scoringDeps, newEndId? })
//   RESPONDS: same 401/400/404/409 gates as finish · 200 { ok, ...scoreOnce result }.
//     Never any text about the answer (the hard seal).
//   SIDE EFFECTS: setTransfer({ learner_answer (cut to 20000 chars), answered_at }),
//     then scoring, awaited.
//   ERRORS: db.setProbeTransfer fails soft (returns false, never throws), so a lost
//     answer still scores; other dep rejections reach Express's error handler (500).
async function handleProbeV2TransferAnswer(req, res, deps) {
  const { isValidSessionId, getSessionMeta, setTransfer, runScoringTrigger: trigger, scoringDeps } = deps;

  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });

  const sessionId = req.body && req.body.sessionId;
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }
  const session = await getSessionMeta(sessionId);
  if (!session || session.userId !== req.user_id) {
    return res.status(404).json({ error: 'session_not_found' });
  }
  if (session.phase !== PHASES.ACTIVE) {
    return res.status(409).json({ error: 'wrong_phase', phase: session.phase });
  }

  // Trim only. The answer is evidence and is stored as the learner wrote it.
  const raw = req.body && typeof req.body.answer === 'string' ? req.body.answer : '';
  const answer = raw.slice(0, 20000);

  // FAIL-SOFT: if the answer cannot be stored, the learner is still scored on the
  // scan rather than being stranded mid-close. The scoring pass reads the transfer
  // block defensively for exactly this case.
  await setTransfer(sessionId, { learner_answer: answer, answered_at: new Date().toISOString() });

  const endId = deps.newEndId ? deps.newEndId() : require('crypto').randomUUID();
  const result = await trigger(scoringDeps, { sessionId, userId: req.user_id, endId });
  return res.status(200).json({ ok: true, ...result });
}

// handleProbeV2TranscriptRead — the learner's own probe transcript, for the
// report's session pane. Owner-checked with a 404 (never 403: a wrong owner must
// not learn the session exists), same posture as the result read beside it.
//
// FIREWALL: the dep returns id + role + content only. No payload (it carries the
// answer key), no prof report, no scorer output. This is a replay of what the
// learner already read on their own screen.
//
// CONTRACT (exported as readTranscript) handleProbeV2TranscriptRead(
//   req: { user_id, params: { sessionId } }, res, deps: { isValidSessionId,
//   getSessionMeta, getTranscript })
//   RESPONDS: 401 · 400 · 404 (missing or not theirs) · 200 { turns: [] | [{ id, role, content }] }.
//   PROMISES: read-only; a non-array transcript becomes [] rather than an error.
async function handleProbeV2TranscriptRead(req, res, deps) {
  const { isValidSessionId, getSessionMeta, getTranscript } = deps;

  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  const sessionId = req.params && req.params.sessionId;
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }
  const meta = await getSessionMeta(sessionId);
  if (!meta || meta.userId !== req.user_id) {
    return res.status(404).json({ error: 'session_not_found' });
  }
  const turns = await getTranscript(sessionId);
  // A missing transcript is not an error: the pane simply renders empty and the
  // notes still read. Never let a transcript failure cost the learner the report.
  return res.status(200).json({ turns: Array.isArray(turns) ? turns : [] });
}

// handleProbeV2Result — the student-facing result READ (the firewall's read
// side). Returns ONLY the student report (db.getProbeResult never fetches
// prof_report) plus a phase-based status. Owner-checked with a 404 (no leak).
//
// Is the scoring claim on this session DEAD? (2026-08-28)
//
// A NULL stamp counts as dead on purpose: markProbeResultsDelayed NULLs it precisely
// to say "this one is free to re-claim" (db.js:6323), and a session that reached
// 'probe_v2_scoring' with no stamp at all has no claimant either way.
//
// AUDIT: an UNPARSEABLE stamp returns FALSE — not stale. Erring toward "someone is
// working on it" costs a wait; erring the other way would re-fire the Scorer on every
// single poll of a healthy session, which is a spend bug measured in dollars per
// learner. Fail toward the cheap mistake.
function _scoringClaimIsDead(scoringStartedAt) {
  if (!scoringStartedAt) return true;
  const started = new Date(scoringStartedAt).getTime();
  if (!Number.isFinite(started)) return false;
  return Date.now() - started > STALE_SCORING_MS;
}

// deps: { isValidSessionId, getProbeResult, getTransfer?, retriggerScoring? }
//   retriggerScoring(sessionId, userId) → Promise   OPTIONAL. Fired, NOT awaited,
//     when a session has sat in 'probe_v2_scoring' past STALE_SCORING_MS. Absent →
//     the pre-2026-08-28 behaviour (report 'results_delayed' and nothing else).
//
// CONTRACT (exported as readResult) handleProbeV2Result(req: { user_id, params: { sessionId } },
//   res, deps) -> Promise<express response>
//   RESPONDS: 401 · 400 · 404 (missing or not theirs) · else 200 with { shareMode,
//     disclosureNotice } on every branch, plus by phase:
//       report     -> { status:'ready', ...mode.studentReportView(result), projectId }
//       incomplete -> { status:'incomplete' }
//       scoring    -> { status:'results_delayed' }  (may fire a recovery, unawaited)
//       otherwise  -> { status:'in_progress', transferPending?, transferProblem? }
//   PROMISES: never prof_report, never an answer key or closing-problem rubric; the
//     disclosure comes from the SESSION's locked mode (result.shareMode).
//   SIDE EFFECTS: on a dead scoring claim with recovery budget left, starts
//     retriggerScoring (a full scoreOnce) without waiting for it.
//   DON'T: await the recovery here — a re-score takes minutes and the client polls.
async function handleProbeV2Result(req, res, deps) {
  const { isValidSessionId, getProbeResult, getTransfer } = deps;

  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });

  const sessionId = req.params && req.params.sessionId;
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }

  const result = await getProbeResult(sessionId);
  if (!result || result.userId !== req.user_id) {
    return res.status(404).json({ error: 'session_not_found' });
  }

  // The learner-facing disclosure state, returned on every phase.
  //
  // AUTO-REPORT (2026-09-01): `shareLevel` and `hasName` are GONE from this payload.
  // Both existed only to render the end-of-probe share ask -- the stored rung to
  // show back, and whether the top rung should say "with your name" or "as
  // Anonymous". There is no ask, so echoing either would put consent state on the
  // wire that no control consumes, which is exactly how a dead input gets mistaken
  // for a live one. sessions.student_share_level is still stored and still readable
  // in the database; it simply does not ride the client payload.
  //
  // shareMode stays: 'none'/null still means this probe has no professor audience
  // (a learner's own project probe) and the client shows no disclosure at all.
  //
  // disclosureNotice (2026-08-24) is the LEARNER-FACING privacy sentence for that
  // same mode — the text, not just the key. It rides here because a RESUMED probe
  // never sees /start's `disclosure`, and that is precisely the path where getting
  // the mode wrong is expensive: the notice must describe the mode this SESSION was
  // locked to at its own mint, never the material's current report_mode, which a
  // professor may have raised since. result.shareMode IS the session's stored
  // disclosed_mode (db.js:5743), so reading the copy off it keeps that invariant.
  //
  // AUDIT: null for an unknown/future mode. The CLIENT, not this, is what must not
  // fail open — probe.html renders a generic floor sentence whenever the mode is
  // non-'none' and no notice arrived, because completion is the floor of
  // REPORT_MODE_ORDER and is therefore true of every mode that could ever be added.
  const share = {
    shareMode: result.shareMode || 'none',
    disclosureNotice: DISCLOSURE_NOTICES[result.shareMode] || null,
  };

  // THE LEARNER'S DISPLAY SCALE (toLearnerGaps / toLearnerCards) moved to
  // lib/probe/modes/gapfinder/student-view.js on 2026-10-06 — it is part of what a
  // Gap-Finder report SHOWS, which is the mode's answer. Its notes moved with it.

  switch (result.phase) {
    case PHASES.REPORT:
      // FIREWALL: only the student report + per-principle SCORES are in this
      // payload — never prof_report, never gap-fill. principleGaps is [{principle_id,
      // score}] (id+number only); the client renders the scored gap view from it +
      // names/explanations parsed out of the student report. gapClasses (078) is
      // [{principle_id, class}] — routing, not gap-fill: it says the learner owns
      // the reasoning and lacks the word, never what the word means. projectId (the learner's
      // own project, not sensitive) lets the client offer "continue to your next
      // session" for a project probe instead of the free-Summit CTA.
      // cards (migration 080): the learner's own belief + a problem pointer. Same
      // firewall posture as gapClasses — no answer, no mechanism, no gap-fill.
      // Absent/NULL for every probe scored before cards shipped, which the client
      // renders as "no cards" rather than as an error.
      // AUDIT: BORDER. WHAT of a finished report crosses is the mode's answer
      // (studentReportView — an allowlist, scores on the learner's display scale);
      // WHETHER and WHEN, the phase, the owner check and the disclosure are the
      // engine's. Keys keep the pre-move order: status, the mode's fields, projectId,
      // then the disclosure. modeFor(null): a result row carries no material config,
      // and today every material runs the one mode (see lib/probe/modes/index.js).
      return res.status(200).json({ status: 'ready', ...modes.modeFor(null).studentReportView(result), projectId: result.projectId, ...share });
    case PHASES.INCOMPLETE:
      return res.status(200).json({ status: 'incomplete', ...share });
    case PHASES.SCORING: {
      // Scoring in flight — not ready yet. But if the CLAIM IS DEAD, this poll is
      // the thing that revives it (2026-08-28).
      //
      // THE RECOVERY, in plain terms: the learner's own polling is the only signal
      // that anyone still wants this report, so it is the right place to notice that
      // nobody is producing it. handleProbeV2Close's comment has said recovery "is
      // the result endpoint's job via the lease" since batch 1; this is that job,
      // finally written.
      //
      // NOT AWAITED, deliberately. A re-score takes minutes; awaiting it would hold
      // the poll open past the client's own timeout and stall the very loop that is
      // meant to pick the answer up. Respond 'results_delayed' now, let the next poll
      // (2.5-5s later) find 'ready'. This mirrors the unawaited boot sweep for
      // stranded decomposes.
      //
      // CONCURRENT POLLS ARE SAFE WITHOUT A LOCK HERE: two polls that both see a
      // stale stamp both call atomic_begin_scoring, and that RPC is a single atomic
      // UPDATE — exactly one flips a row and gets TRUE, the other gets FALSE and
      // returns 'already_scoring' without touching the Scorer. The guard is the RPC,
      // not this branch. Pinned by tests/unit/probe-scoring-stampede.test.js.
      //
      // FAIL-SOFT AT EVERY LAYER: the dep is optional (a caller that does not inject
      // it gets exactly the pre-2026-08-28 behaviour), the staleness read defaults to
      // "not stale" if the stamp is unreadable, and the promise's rejection is
      // swallowed. A recovery attempt must never be able to turn a poll into a 500 —
      // the learner would lose the polling loop as well as the report.
      // BOTH gates, in this order: the claim must look dead AND this session must
      // still have recovery budget. The second is what stops a deterministic Scorer
      // failure, a missing payload, or a thin session from re-firing on every poll
      // for as long as a tab stays open. See MAX_RECOVERY_ATTEMPTS above.
      if (deps.retriggerScoring
          && _scoringClaimIsDead(result.scoringStartedAt)
          && _claimRecoverySlot(sessionId)) {
        console.warn(`[probe-v2] stranded scoring session ${sessionId} — re-firing (lease stamp ${result.scoringStartedAt || 'null'})`);
        try {
          Promise.resolve(deps.retriggerScoring(sessionId, result.userId))
            .catch((err) => console.error(`[probe-v2] stranded re-score failed session=${sessionId}:`, err && err.message));
        } catch (err) {
          console.error(`[probe-v2] stranded re-score could not start session=${sessionId}:`, err && err.message);
        }
      }
      return res.status(200).json({ status: 'results_delayed', ...share });
    }
    default: {
      // probe_v2_active or anything else — session not finished.
      //
      // STRANDED CLOSE (2026-08-24): the closing problem is streamed over SSE and
      // never persisted as a message, so a learner who refreshes while answering it
      // used to be replayed back into the SCAN with the close silently abandoned —
      // probe_transfer kept a problem with no answer and the Scorer read
      // "(no answer given)". Telling the client the close is still open lets resume
      // re-pose it instead.
      //
      // FIREWALL: `problem` ONLY. The learner has already read it (they were looking
      // at it when they refreshed), so returning it discloses nothing new — but the
      // same row also holds the RUBRIC (what a complete answer must contain), and
      // that is answer-key material this endpoint must never emit. Destructure the
      // one field rather than spreading the row, so a future column added to
      // probe_transfer cannot leak by default.
      //
      // Fail-soft: a transfer read that throws costs the re-pose, never the result
      // read. The learner lands in the scan — the pre-fix behaviour — rather than
      // on an error screen.
      let transfer = null;
      if (getTransfer) {
        try { transfer = await getTransfer(sessionId); } catch (_) { transfer = null; }
      }
      const closeOpen = !!(transfer && transfer.problem && !transfer.learner_answer);
      return res.status(200).json({
        status: 'in_progress',
        ...(closeOpen ? { transferPending: true, transferProblem: String(transfer.problem) } : {}),
        ...share,
      });
    }
  }
}

// ============================================================
// STRANDED-SCORING SWEEP — the trigger that does not need the learner
// (oracles T-4 · risk register S1, 2026-09-15)
// ============================================================
//
// IN ONE LINE: a learner who finishes a scan and closes the tab still gets scored.
//
// WHY IT EXISTS. The recovery above is real and works, but its TRIGGER is the
// learner's own /result poll — it depends on the person the recovery exists to help
// coming back on their own. A closed tab never polls, so the session sits in
// 'probe_v2_scoring' forever: no error, no failed row, no alert, and a student who
// did the work and got nothing has no reason to tell us. On 2026-09-09 three
// sessions had been sitting there for 23, 75 and 81 days.
//
// THE SHAPE IS BORROWED, deliberately. server.js already runs an unawaited
// stranded-decompose sweep at boot for exactly this class of problem (a job whose
// only rescuer was a request that never comes). This is the same move pointed at
// scoring, which simply never got one.
//
// HOW LONG A SESSION MAY SIT QUIET BEFORE THIS ACTS — 15 minutes, RULED by Taylor
// 2026-09-15, not a default. The two ways to be wrong are not symmetric:
//   * too short re-scores a learner who is mid-thought with the tab backgrounded.
//     The floor under that is STALE_SCORING_MS (5 min), which is itself sized for a
//     full 3-attempt Scorer chain (~3.5 min) — so anything under ~5 would re-fire
//     HEALTHY runs.
//   * too long delivers a report after the learner has stopped caring.
// 15 also sits ABOVE db.OPS_STRANDED_MINUTES (10), so the ops page gets to show a
// stuck session as a problem before this sweep quietly eats it. That ordering is
// asserted at call time — see assertSweepThresholdAboveOps.
const STRANDED_SCORING_SWEEP_MS = 15 * 60 * 1000;

// How many sessions one sweep run will re-fire. Each re-fire is a full Scorer chain
// (up to 3 Sonnet calls) plus enrichment, so an unbounded sweep over a bad morning
// is a spend event, not a cleanup. A backlog larger than this is drained by the
// NEXT run — which is the correct behaviour, because a backlog that large is itself
// the thing an operator should be looking at.
const SWEEP_MAX_PER_RUN = 10;

// Guard on the ordering this sweep's threshold assumes. Not cosmetic: if the ops
// page's threshold is ever raised past the sweep's, the sweep silently narrows to
// whatever the ops read still returns and stops being a 15-minute sweep at all,
// with nothing anywhere saying so.
// AUDIT: warns rather than throws. A boot-time throw here would take the whole
// server down over a monitoring-threshold mismatch, which is a far worse outcome
// than a sweep that fires slightly late.
function assertSweepThresholdAboveOps(opsMinutes) {
  if (typeof opsMinutes !== 'number') return;
  if (opsMinutes * 60000 > STRANDED_SCORING_SWEEP_MS) {
    console.warn(`[probe-v2] stranded-scoring sweep threshold (${STRANDED_SCORING_SWEEP_MS / 60000}m) is now BELOW the ops page threshold (${opsMinutes}m) — the sweep can only see what the ops read returns, so it is effectively running at ${opsMinutes}m. Raise one or the other deliberately.`);
  }
}

// sweepStrandedScorings — find sessions that entered scoring and never came out,
// and re-fire scoring for each. Fired UNAWAITED from boot (server.js).
//
// deps:
//   listStranded()                     → { rows: [{ sessionId, minutesStuck }], ... }
//                                        db.getOpsSnapshot().stranded
//   getResult(sessionId)               → { userId, phase, ... }  db.getProbeResult
//   retriggerScoring(sessionId, uid)   → Promise  same path as the /result recovery
//   opsThresholdMinutes?               → number   db.OPS_STRANDED_MINUTES, for the guard
//   claimPersistentRecoverySlot?(id)   → bool     db.claimProbeRecoverySlot, bound to the
//                                        constants. ABSENT unless the flag is on.
//   resetPersistentRecoverySlot?(id)   → void     db.resetProbeRecoverySlot. Returns the
//                                        slot when a rescue actually scored.
//   now?                               → () => ms test seam
//
// Returns { candidates, fired, skipped } so a caller (and the test) can see what it
// did without reading logs.
//
// CONTRACT sweepStrandedScorings(deps) -> Promise<{ candidates: number, fired: number, skipped: number }>
//   (deps listed above; lib/probe/wiring.js buildSweepDeps builds the real set.)
//   PROMISES: at most SWEEP_MAX_PER_RUN re-scores per run, one at a time, oldest first;
//     shares the /result poll's recovery ledger, so the two triggers never double the
//     spend ceiling; one session's failure never stops the loop.
//   ERRORS: THROWS synchronously-at-start if listStranded / getResult / retriggerScoring
//     is missing (wiring bug); an ops-read failure resolves { 0, 0, 0 }.
//   SIDE EFFECTS: full Scorer chains (model spend), persisted recovery-slot claims/resets
//     when that flag's deps are present, console warnings.
//   ORDERING: server.js fires it UNAWAITED at boot and on an interval (production only).
async function sweepStrandedScorings(deps = {}) {
  const {
    listStranded, getResult, retriggerScoring, opsThresholdMinutes,
    claimPersistentRecoverySlot, resetPersistentRecoverySlot, now = Date.now,
  } = deps;
  if (!listStranded || !getResult || !retriggerScoring) {
    throw new Error('sweepStrandedScorings requires listStranded, getResult and retriggerScoring');
  }
  assertSweepThresholdAboveOps(opsThresholdMinutes);

  const stranded = await listStranded();
  // The ops read fails SOFT into { error: true } rather than throwing, so an
  // unhappy table degrades this sweep to a no-op instead of turning boot into a
  // crash loop. Same posture as every other consumer of that read.
  if (!stranded || stranded.error || !Array.isArray(stranded.rows)) {
    return { candidates: 0, fired: 0, skipped: 0 };
  }

  const minMinutes = STRANDED_SCORING_SWEEP_MS / 60000;
  // TWO POPULATIONS, TWO CLOCKS — Taylor's ruling 2026-09-15, the follow-up to the
  // 15-minute one.
  //
  // A row with NO LEASE STAMP is a session whose Scorer already burned all three
  // attempts (markResultsDelayed NULLs the stamp) or whose claim was cleared without
  // the phase moving. That learner is looking at "your results are taking longer than
  // expected" RIGHT NOW — they are by definition not mid-thought with the tab
  // backgrounded, which is the only thing the 15 minutes protects. They are swept ON
  // SIGHT, at any age, which is also exactly what the /result poll already does for
  // the same rows (_scoringClaimIsDead treats a null stamp as dead immediately). One
  // behaviour across both triggers rather than two clocks.
  //
  // Everyone else waits the ruled 15 minutes.
  //
  // WHY THE AGE NUMBER CANNOT BE USED FOR THE NO-STAMP CASE: minutesStuck is
  // minutesSince(probe_scoring_started_at || created_at) (db.js readStrandedScorings),
  // so with no stamp it measures the age of the whole SESSION, not the quiet time. It
  // would have made a three-hour session whose Scorer failed a minute ago look like
  // three hours of silence, and a five-minute session whose Scorer failed instantly
  // wait another ten for no reason. Neither number means what the ruling is about.
  //
  // The spend floor under this is unchanged: _claimRecoverySlot still enforces
  // MAX_RECOVERY_ATTEMPTS and the STALE_SCORING_MS minimum spacing, so "on sight"
  // cannot become a loop.
  //
  // OLDEST FIRST. The ops read hands this list back in created_at DESC order
  // (db.js readStrandedScorings), which is the wrong end for a rescue: the sessions
  // that motivated this fix had been stranded 23, 75 and 81 days, and newest-first
  // puts them behind every fresh strand and under SWEEP_MAX_PER_RUN.
  // AUDIT: that same read is capped at 50 rows, ordered by created_at DESC, and this
  // sort cannot see past the cap. If more than 50 sessions ever sit in
  // probe_v2_scoring at once, the OLDEST fall off the end of the read entirely and no
  // sweep can reach them — that case needs a query in db.js (out of scope here), not
  // a bigger sort. The ops page shows the same 50, so the count is visible there.
  const candidates = stranded.rows
    .filter((r) => r.noLeaseStamp || (Number.isFinite(r.minutesStuck) && r.minutesStuck >= minMinutes))
    .sort((a, b) => (b.minutesStuck || 0) - (a.minutesStuck || 0));

  let fired = 0;
  let skipped = 0;
  for (const row of candidates) {
    if (fired >= SWEEP_MAX_PER_RUN) { skipped += 1; continue; }

    // Re-read the row BEFORE spending anything. The ops snapshot is a point-in-time
    // list and a learner can reopen their tab between that read and this line — in
    // which case their own poll has already revived the claim and the phase has
    // moved. Firing anyway would be harmless (atomic_begin_scoring admits one
    // claimant) but would burn a recovery slot the live path may still need, which
    // is exactly why this runs AHEAD of _claimRecoverySlot rather than after it.
    let result = null;
    try {
      result = await getResult(row.sessionId);
    } catch (err) {
      console.error(`[sweep] stranded-scoring read failed session=${row.sessionId}:`, err && err.message);
      skipped += 1;
      continue;
    }
    if (!result || result.phase !== PHASES.SCORING || !result.userId) { skipped += 1; continue; }

    // THE CEILING IS THE SAME LEDGER THE POLL USES, on purpose. MAX_RECOVERY_ATTEMPTS
    // exists because a NULLed lease stamp reads as dead, so a deterministically-
    // failing Scorer would re-fire forever — this sweep is a SECOND mouth on that
    // same faucet, and giving it its own budget would double the spend the ceiling
    // was written to bound. Do not widen it, and do not give the sweep a private one.
    if (!_claimRecoverySlot(row.sessionId, now())) { skipped += 1; continue; }

    // THE DURABLE HALF OF THE SAME CEILING (migration 105), absent unless
    // STRANDED_SCORING_PERSISTED_CEILING is on. Without the dep this whole block is
    // skipped and the sweep behaves byte-for-byte as it did before 105.
    //
    // WHY THE SWEEP NEEDS ONE AND THE POLL DOES NOT: the in-memory ledger empties on
    // every boot, and THIS is the trigger that runs at boot. A crash-looping service
    // re-sweeps with a fresh budget each time, so against a deterministically-failing
    // Scorer the in-process cap bounds nothing. A poll only ever happens while a
    // process is already up, which is why it never had this exposure.
    //
    // SECOND, NOT INSTEAD. Both ceilings must pass, so this can only refuse more —
    // and db.claimProbeRecoverySlot fails OPEN, so a DB blip degrades to the
    // in-memory ceiling rather than leaving a finished scan unscored.
    //
    // AUDIT: the in-memory slot above is already spent by the time this refuses, so a
    // sweep that is persistently capped still burns one in-process slot per run. That
    // direction is deliberate — it is tighter, and the in-process count resets on
    // restart anyway. Claiming the persisted slot first would burn the DURABLE one
    // instead, which does not reset, and that is the expensive direction.
    if (claimPersistentRecoverySlot) {
      let persistentOk = true;
      try {
        persistentOk = await claimPersistentRecoverySlot(row.sessionId);
      } catch (err) {
        // Fail open, matching db.claimProbeRecoverySlot's own posture. A thrown
        // ceiling check must never be the reason a learner goes unscored.
        console.error(`[sweep] persisted recovery ceiling threw session=${row.sessionId}:`, err && err.message);
        persistentOk = true;
      }
      if (!persistentOk) {
        console.warn(`[sweep] stranded scoring session ${row.sessionId} is past its PERSISTED recovery ceiling — not re-firing`);
        skipped += 1;
        continue;
      }
    }

    console.warn(`[sweep] stranded scoring session ${row.sessionId} (${row.minutesStuck}m, no learner polling) — re-firing`);
    try {
      // AWAITED, and sequential — the opposite of the /result recovery, which must
      // not block a poll. Nothing is waiting on this loop, and a scoring chain is
      // several Sonnet calls: firing ten at once would stampede the API and the
      // per-session spend ceiling at the same moment. One at a time is slower and
      // is the right shape for a background drain.
      const outcome = await retriggerScoring(row.sessionId, result.userId);
      fired += 1;

      // A RESCUE THAT WORKED HANDS ITS SLOT BACK — Taylor's ruling 2026-09-19.
      //
      // Without this the durable counter only climbs, which made the cap a per-session
      // LIFETIME limit on sweep rescues: a session that burned both slots on two
      // unrelated transient failures (an Anthropic 529, a deploy killing the chain
      // mid-flight) could never be swept again, silently, for the life of the row.
      // Returning the slot on success means the counter accumulates FAILED rescues
      // only, which is what a spend ceiling is actually for.
      //
      // AUDIT, verified 2026-09-19: this is correct semantics and INERT today. A
      // scored session is left in probe_v2_report, the sweep only admits
      // probe_v2_scoring, and nothing walks a row back — so the slot handed back here
      // is never claimed again. The lifetime-cap exposure therefore survives, for the
      // sessions whose rescues FAIL and never reach this line. Do not delete this on
      // the grounds that it does nothing; delete it only if the ceiling itself is
      // re-designed. Closing the real exposure is an open fork for Taylor.
      //
      // GATED ON `scored === true`, not on "the promise resolved". runScoringTrigger
      // resolves perfectly happily with { scored: false, reason: 'already_scoring' |
      // 'no_payload' | 'results_delayed' | 'incomplete' } — and no_payload and the
      // thin-session branch are precisely the deterministic failures the ceiling
      // exists to bound. Treating those as success would hand the budget back to the
      // exact sessions that must never get it back, turning the ceiling into a faucet
      // with extra steps.
      if (resetPersistentRecoverySlot && outcome && outcome.scored === true) {
        try {
          await resetPersistentRecoverySlot(row.sessionId);
        } catch (err) {
          // Fail quiet, like db.resetProbeRecoverySlot itself. A reset that does not
          // land leaves the counter high, which only ever refuses a FUTURE rescue —
          // it can never buy an extra one, so it cannot cost money or correctness.
          console.error(`[sweep] recovery-slot reset threw session=${row.sessionId}:`, err && err.message);
        }
      }
    } catch (err) {
      // A failed re-score must never stop the sweep — the next session in the list
      // is a different learner with a different problem.
      console.error(`[sweep] stranded re-score failed session=${row.sessionId}:`, err && err.message);
      fired += 1;   // counted as fired: the attempt was made and the slot is spent
    }
  }

  return { candidates: candidates.length, fired, skipped };
}

// internal — not part of the interface (SSE helpers + questionerModel, used by runTurn only)
// ── SSE helpers (mirror probe-chat.js) ──
// Which SSE error code the learner's client gets. The point is that a rate limit
// and a crash are DIFFERENT ADVICE: one says wait and send it again, the other
// says this is broken. Until now probe-v2 collapsed both into 'handler_failed'
// and the client rendered "(Something went wrong.)" for each. 429 = rate limit,
// 529 = Anthropic 'overloaded', 503 = upstream unavailable - all three mean
// "try that again in a moment".
// AUDIT: 'handler_failed' stays the default on purpose. It is the code the
// existing client branch and tests/browser/probe-ui.spec.js:150 already read;
// this only ADDS a code, it never renames one.
function _sseErrorCode(err) {
  const status = err && (err.status ?? err.statusCode ?? (err.response && err.response.status));
  if (status === 429 || status === 529 || status === 503) return 'rate_limited';
  return 'handler_failed';
}

function _writeSse(res, payload) { res.write(`data: ${JSON.stringify(payload)}\n\n`); }
function _openSse(res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' });
}

// Which model runs the questioner. Lifecycle/vendor, not pedagogy: the same value
// labels a failed turn in generation_failures. (Was the inline expression
// `process.env.PROBER_MODEL || 'claude-sonnet-4-6'` at three sites in the handler.)
function questionerModel() { return process.env.PROBER_MODEL || 'claude-sonnet-4-6'; }

// handleProbeV2Chat — the streaming diagnostic turn handler (the Prober).
// Routed from /api/chat for probe_v2_active sessions. Mirrors probe-chat.js's
// phase handlers; the differences are the answer-key firewall (buildProberMessages),
// persisting the learner turn + prober response only, and end_probe → scoring
// (reusing runScoringTrigger — same path as the finish button).
//
// deps: { isValidSessionId, getSessionMeta, getPayload(materialId), loadProberPrompt,
//         streamModel, streamTokens(turn,res,toolName)→{fullResponse,toolDetected},
//         persist({sessionId,messages,fullResponse,systemPromptChars}),
//         runScoringTrigger, scoringDeps, newEndId? }
// Ruling #64: may a truncated tool call still move session state? Only a no-argument one.
const { takesNoArguments } = require('../model-stream.js');

// CONTRACT runTurn(req: { user_id, body: { sessionId, messages: [{role, content}],
//   probeMode? } }, res, deps) -> Promise<void>   (deps: lib/probe/wiring.js buildProberDeps)
//   RESPONDS: JSON before the stream opens — 400 (no messages / bad id), 401, 404
//     (missing or not theirs), 409 wrong_phase. Then SSE frames: the reply's tokens
//     (written by streamTokens), and any of { type:'error', error: 'probe_not_ready' |
//     'rate_limited' | 'handler_failed' | 'turn_truncated' }, { type:'transfer_problem',
//     problem }, { type:'phase_transition', to:'scoring' }; ALWAYS ends with
//     { type:'done' } and res.end().
//   PROMISES: the model only ever sees the mode's answer-sealed input; empty client
//     turns are dropped; an empty reply is never persisted; a failed turn is recorded
//     (generation_failures + a TURN_FAILED_MARKER transcript row) and never throws out.
//   SIDE EFFECTS: 1–3 questioner model calls (token_usage endpoints 'probe-prober',
//     '…-supplied-retry', '…-retry'); persist writes the learner turn + reply; a
//     fire-and-forget classifier call + sessions.probe_state save; on end_probe either
//     poseTransfer (writes probe_transfer) or scoreOnce, awaited before 'done'.
//   ORDERING: phase_transition is emitted BEFORE scoring starts (see the AUDIT there).
//   DON'T: branch on a mode/variant name here — ask the mode (rule #111).
async function runTurn(req, res, deps) {
  const { isValidSessionId, getSessionMeta, getPayload, getProbeConfig, loadProberPrompt, streamModel,
    streamTokens, persist, runScoringTrigger: trigger, scoringDeps, newEndId } = deps;
  const { messages, sessionId } = req.body || {};

  // Gates (JSON responses — before SSE opens).
  if (!messages || !Array.isArray(messages)) return res.status(400).json({ error: 'messages array required' });
  if (!sessionId || !isValidSessionId(sessionId)) return res.status(400).json({ error: 'invalid_session_id' });
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });

  const session = await getSessionMeta(sessionId);
  // 404 (not 403) on not-found OR cross-user — no existence leak.
  if (!session || session.userId !== req.user_id) return res.status(404).json({ error: 'session_not_found' });
  // Only an in-progress probe session chats. scoring/report/incomplete → 409.
  if (session.phase !== PHASES.ACTIVE) return res.status(409).json({ error: 'wrong_phase', phase: session.phase });

  // Hoisted OUT of the try so the catch below can describe the failure: which
  // prompt variant ran, how big its system prompt was, and whether the turn had
  // already been written down. Reading them from inside the catch is the whole
  // reason the failure row is worth having.
  let effectiveMode = null;
  let mode = null;
  let systemPrompt = null;
  let turnPersisted = false;

  _openSse(res);
  try {
    const payload = await getPayload(session.materialId);
    if (!payload) {
      // Structural/config error (material unpublished/deleted) — see no_payload
      // causes A/B/C. Session stays active; reload recovers once re-published.
      _writeSse(res, { type: 'error', error: 'probe_not_ready' });
      return;
    }

    // #185: the material's prof-set probe-mode config, injected as a labeled block
    // for the mode to read (dark until Scott's prompts reference it). Optional dep +
    // fail-soft → a deps object without getProbeConfig (older tests) or a DB miss
    // degrades to no-config, i.e. exactly today's behavior.
    let probeConfig = null;
    if (typeof getProbeConfig === 'function') {
      try { probeConfig = await getProbeConfig(session.materialId); } catch (_) { probeConfig = null; }
    }

    // THE MODE (Design B). The registry picks the material's mode; the mode picks
    // the variant and builds the model input. The engine never branches on a mode
    // or variant name — see lib/probe/modes/gapfinder/index.js for the notes that
    // used to sit here (mode resolution, the closing-problem notice, the sealing
    // flags, the probe counter), moved verbatim on 2026-10-06.
    // AUDIT: BORDER. Everything from here to the stream call is the mode's answer to
    // "build this turn's model input from scan state"; the order of the reads
    // (prompt, close-armed, messages, probe_state) is unchanged from the pre-move
    // handler, so a failure lands at the same step with the same systemPrompt.
    mode = modes.modeFor(probeConfig);
    effectiveMode = mode.resolveVariant(probeConfig, req.body && req.body.probeMode);

    systemPrompt = await mode.buildSystemPrompt({
      variant: effectiveMode,
      loadPrompt: loadProberPrompt,
      isCloseArmed: deps.isCloseArmed ? () => deps.isCloseArmed(sessionId) : null,
    });
    // DEFENSIVE: drop any empty-content turn the CLIENT sends. Anthropic rejects
    // an empty assistant message, and the client holds its own in-memory copy of
    // the transcript — so one blank response poisons that tab until it reloads,
    // and clearing the DB row does not fix it. Session probe-v2-aff5e753 died this
    // way. Filtering here means a bad turn can never brick a conversation again,
    // whatever produced it.
    // AUDIT: this silently drops turns. That is right for EMPTY content (nothing
    // is lost) and would be wrong for anything else — do not widen this filter.
    const cleanMessages = (messages || []).filter((m) => {
      if (typeof m.content === 'string') return m.content.trim().length > 0;
      return Array.isArray(m.content) ? m.content.length > 0 : !!m.content;
    });
    if (cleanMessages.length !== (messages || []).length) {
      console.warn(`[probe-v2] dropped ${(messages || []).length - cleanMessages.length} empty turn(s) from the client transcript for ${sessionId}`);
    }
    const modelMessages = mode.buildModelMessages({ variant: effectiveMode, payload, probeConfig, messages: cleanMessages });

    let probeState = null;
    if (deps.getProbeState) {
      try { probeState = await deps.getProbeState(sessionId); } catch (_) { probeState = null; }
    }
    const scanStateNote = mode.scanStateNote(probeState);
    if (scanStateNote) modelMessages.push(scanStateNote);
    const proberModel = questionerModel();
    const proberStartedAt = Date.now();
    // streamModel resolves to a model-stream TURN (lib/model-stream.js) — Summit's own
    // events, never the SDK object — drained by streamTokens below.
    const turn = await streamModel(systemPrompt, modelMessages, {
      // AUDIT: was 'claude-haiku-4-5' until 2026-08-12, but callModel IGNORED
      // options.model, so every Prober/Gap-Finder session actually ran on
      // process.env.MODEL — token_usage records claude-sonnet-4-6 for every
      // instrumented session. Fixing callModel would therefore have SILENTLY
      // moved the agent onto a model it had never run on. Replay at n=8 says
      // that would cost ~3x the defect rate (Sonnet 13% vs Haiku 40% on the
      // held-out cases), so the default is set to what it has always been.
      // Taylor ruled 2026-08-12: stay on Sonnet until the compute tool exists
      // and is measured, then test Haiku against that baseline.
      model: proberModel,
      // Ruling #117: lets the gateway run this turn on the learner's school's AI.
      userId: req.user_id,
      // probe_meta rides alongside the prose so the runtime can count probes per
      // principle. It ended the turn on first ship (empty assistant message, blank
      // screen — session probe-v2-aff5e753 msg 14680), so it is now backed by the
      // empty-turn guard below AND an explicit prompt rule. Belt and braces: the
      // prompt asks for prose, the guard guarantees it.
      // probe_meta is OFF. Direct API test 2026-08-12: given both tools, the model
      // returns stop_reason='tool_use' with a tool_use block and NO text block at
      // all -- deterministically, even with an explicit 'always write your message'
      // rule in the prompt. The retry guard below rescues the turn but would fire on
      // EVERY turn, doubling cost and latency. The 'metadata rides alongside the
      // prose' design does not hold on this model. Next attempt: a separate cheap
      // classify call fired AFTER the response has streamed, so the learner waits for
      // nothing. Counter code, column and injection stay in place, dormant.
      tools: mode.turnTools(effectiveMode),
      max_tokens: 2048,
    });
    // ── Update the counter from a classification made AFTER the turn streams ──
    // ABSENT or failed classification is treated as the SAME principle, so the
    // count RISES and the cap arrives sooner. Never written as {} — that would
    // read as a fresh principle and silently restore unlimited probing.
    // "Given the model's signals, what is covered now?" is the mode's answer; the
    // engine only saves it (sessions.probe_state is lifecycle state).
    async function _updateProbeCounter(agentTurn) {
      if (!deps.saveProbeState) return;
      const next = await mode.nextScanState(deps, { sessionId, payload, probeState, messages, agentTurn });
      if (!next) return;
      try { await deps.saveProbeState(sessionId, next); } catch (_) { /* fail-soft */ }
    }

    // Cost/latency capture (migration 066). streamTokens IS probe-chat's
    // streamWithToolDetection, wired in from server.js — so it takes the same
    // optional usageMeta. Without this the Prober's conversational turns (every
    // turn of a probe session) record nothing while runScorer below DOES, which
    // would make per-session probe cost look instrumented while showing only
    // the scoring call.
    // detectSupplied: whether this variant runs the anti-leading guard is the
    // mode's call (mode.guardsSuppliedContent).
    const firstResult = await streamTokens(turn, res, mode.endSignal.name, {
      endpoint: 'probe-prober',
      sessionId,
      startedAt: proberStartedAt,
    }, mode.guardsSuppliedContent(effectiveMode));

    // Count this turn BEFORE persisting, so a persist failure cannot leave the
    // counter behind. Fail-soft inside; never blocks the learner's turn.
    let result = firstResult;


    // ── SUPPLIED-CONTENT GUARD (feedback 46 — leading) ────────────────────
    // The turn handed over content the learner never produced — it named the
    // technique, or announced what the source material says. Nothing reached the
    // socket (the check runs inside the 60-char opener buffer, before the first
    // token is written), so the learner sees only the replacement.
    //
    // Retry ONCE. If the second attempt trips too, the ORIGINAL is emitted rather
    // than leaving the learner with nothing — same posture as neutral-opener's
    // unrepairable case. A bad turn beats a dead turn, and the log says which.
    //
    // Why this is code and not a prompt rule: "never introduce a fact they did not
    // say themselves" is already IN the prompt and three separate prompt attempts
    // at leading failed against it (agent_fix_attempts, feedback 46). The one
    // intervention that ever reached 100% enforcement was moving the banned-opener
    // list into code.
    if (result.suppliedTurn) {
      console.warn(`[probe-v2] supplied-content retry for ${sessionId} — matched "${result.suppliedTurn.matched}"`);
      const retryMessages = modelMessages.concat([
        { role: 'assistant', content: result.suppliedTurn.discarded },
        { role: 'user', content: mode.regenerateNote(result.suppliedTurn.matched) },
      ]);
      const retryTurn = await streamModel(systemPrompt, retryMessages, {
        model: proberModel,
        // Ruling #117: lets the gateway run this turn on the learner's school's AI.
        userId: req.user_id,
        tools: mode.turnTools(effectiveMode),
        max_tokens: 2048,
      });
      const retried = await streamTokens(retryTurn, res, mode.endSignal.name, {
        endpoint: 'probe-prober-supplied-retry',
        sessionId,
        startedAt: Date.now(),
      }, false); // second pass is NOT gated — it must be allowed to emit something
      result = retried;
      // The retry runs UNGATED, so retried.suppliedTurn is always null — check the
      // emitted text directly instead. This only logs: the turn is already on the
      // learner's screen and cannot be recalled. It is the signal that says the
      // detector is catching a case the regenerate note cannot talk the model out
      // of, which is when the fix belongs in the prompt or the payload instead.
      const stillSupplied = mode.detectSuppliedContent(retried.fullResponse);
      if (stillSupplied) {
        console.error(`[probe-v2] supplied-content retry ALSO tripped for ${sessionId} — matched "${stillSupplied}", emitted anyway`);
      }
    }

    // ── EMPTY-TURN GUARD ──────────────────────────────────────────────────
    // A turn that produced no prose is a BLANK SCREEN for the learner. That is
    // what probe_meta caused on first ship: the model called the tool and ended
    // the turn, exactly as end_probe is designed to do in this same agent.
    // Retry ONCE with probe_meta removed, so there is no metadata tool to stop on.
    // Cost: one extra call on the failure path only. The counter already recorded
    // the first attempt's declaration, so the retry does not double-count.
    // AUDIT: end_probe firing with no prose is NOT empty — that is a legitimate
    // silent close, and retrying it would re-open a scan the model just ended.
    if (!String(result.fullResponse || '').trim() && !result.toolDetected) {
      console.warn(`[probe-v2] empty prober turn for ${sessionId} — retrying without probe_meta`);
      const retryTurn = await streamModel(systemPrompt, modelMessages, {
        model: proberModel,
        // Ruling #117: lets the gateway run this turn on the learner's school's AI.
        userId: req.user_id,
        tools: mode.turnTools(effectiveMode),
        max_tokens: 2048,
      });
      result = await streamTokens(retryTurn, res, mode.endSignal.name, {
        endpoint: 'probe-prober-retry',
        sessionId,
        startedAt: Date.now(),
      });
    }

    // FIREWALL: persist the CLIENT messages (learner turn) + prober response —
    // NOT the injected payload. countProbeExchanges stays honest.
    // probeMode: the EFFECTIVE (config-resolved) mode, so the persist label
    // (#185 per-mode analytics) matches the prompt that actually ran.
    // AUDIT: NEVER persist an empty assistant turn. An empty assistant message in
    // the transcript is re-sent on every later turn and Anthropic rejects it, so
    // one blank response permanently bricks the session ('Something went wrong'
    // forever after). That is exactly what happened in probe-v2-aff5e753 msg 14680.
    // The empty-turn guard above should make this unreachable; this is the
    // backstop, because the cost of being wrong is a dead session, not a bad turn.
    if (String(result.fullResponse || '').trim()) {
      await persist({ sessionId, messages, fullResponse: result.fullResponse, systemPromptChars: systemPrompt.length, probeMode: effectiveMode });
      turnPersisted = true;
    } else if (!result.toolDetected) {
      // ── THE EMPTY TURN IS A FAILED TURN ───────────────────────────────
      // Until 2026-08-28 this branch logged and fell through, and that made it
      // the LAST silent path in the probe: the guard above correctly refuses the
      // write, but refusing is not a throw, so it never reached the catch below
      // that #282 instrumented. Result: no transcript row, no generation_failures
      // row, no error code, and a learner watching a pane that simply stops.
      //
      // Deliberately NOT a second mechanism. It calls the same recorder with the
      // same PHASE, writes the same marker through the same persist, and emits the
      // same code as the throwing path — because the whole defect was that the two
      // paths behaved differently for the same learner-visible outcome. A synthetic
      // Error carries the reason, since describeError needs something to describe.
      //
      // PHASE.STREAM: the stream returned, it just returned nothing. That is a
      // mid-stream outcome, not a request that never connected — same bucket the
      // throwing path uses, which is what makes the two rows comparable.
      //
      // AUDIT: `!result.toolDetected` is load-bearing, not defensive. end_probe
      // firing with no prose is a legitimate SILENT CLOSE, and it lands in this
      // same branch. Logging it as a failure would lie in the failure table AND
      // write a marker row into a transcript that is about to be scored.
      const emptyErr = new Error('empty model response after the empty-turn retry');
      console.error(`[probe-v2] refusing to persist an empty turn for ${sessionId}`);
      recordGenerationFailure(deps, {
        sessionId,
        userId: req.user_id || null,
        endpoint: 'probe-v2-chat',
        agent: `probe_v2:${effectiveMode || 'base'}`,
        model: questionerModel(),
        phase: PHASE.STREAM,
        error: emptyErr,
        systemPromptChars: systemPrompt ? systemPrompt.length : null,
        meta: { turnPersisted: false, emptyTurn: true },
      });
      // Same fire-and-forget posture as the catch: the learner is already looking
      // at a dead pane, so writing their question down must not add latency to it,
      // and a persist failure must not turn one empty turn into a crashed handler.
      try {
        Promise.resolve(persist({
          sessionId,
          messages,
          fullResponse: TURN_FAILED_MARKER,
          systemPromptChars: systemPrompt ? systemPrompt.length : 0,
          probeMode: effectiveMode,
        })).catch((e) => console.error(`[probe-v2] empty-turn persist lost session=${sessionId}: ${e && e.message}`));
      } catch (e) {
        console.error(`[probe-v2] empty-turn persist threw session=${sessionId}: ${e && e.message}`);
      }
      // `handler_failed` on purpose — _sseErrorCode's default, already rendered by
      // probe.html. An empty turn is retryable in exactly the way a 500 is, so a
      // NEW code would buy the learner nothing and would need a client change to
      // mean anything at all.
      try { _writeSse(res, { type: 'error', error: _sseErrorCode(emptyErr) }); } catch (_) { /* closed */ }
      return;   // finally still emits `done` and closes the stream
    } else {
      // Empty WITH the tool: the silent close. Unchanged — falls through to the
      // end_probe handling below, exactly as before.
      console.error(`[probe-v2] refusing to persist an empty turn for ${sessionId}`);
    }

    // Counter runs AFTER the learner already has their answer. Fire-and-forget:
    // never awaited, so it cannot delay or fail the turn.
    _updateProbeCounter(result.fullResponse).catch((e) => console.error(`[probe-v2] counter: ${e.message}`));

    // RULING #64 (2026-09-27, refines #57): a TRUNCATED end_probe (cut off, or its JSON
    // did not parse) may still end the scan ONLY because end_probe takes no arguments —
    // it is a pure signal. Decided from its schema, not its name: if end_probe ever
    // gains a required field, a truncated call fails the turn visibly here instead of
    // triggering scoring.
    if (result.toolDetected && result.toolInputParsed === null
        && !takesNoArguments(mode.endSignal.input_schema)) {
      console.error(`[probe-v2] truncated end_probe call — failing the turn ${sessionId}`);
      _writeSse(res, { type: 'error', error: 'turn_truncated' });
      return;   // finally still emits `done` and closes the stream
    }

    // ✅ COLD-READ VERIFIED 2026-07-13 — end_probe→scoring handoff + emit-before-trigger ordering
    if (result.toolDetected) {
      // Tell the client to switch to the scoring screen NOW — BEFORE the slow Scorer
      // call — so the loading animation runs during the wait instead of after it.
      // Mirrors the finish button, which flips to scoring on click and lets pollResult
      // drive the result. The client keeps draining this stream (holding the connection
      // open) until `done`, so trigger() isn't aborted by a client disconnect.
      // AUDIT: emit moved ahead of trigger() intentionally. If trigger() then throws
      // (transient DB in count/payload/transcript) the client is already on the scoring
      // screen and degrades to the 6-min "Check again" poll timeout rather than an inline
      // chat error — accepted tradeoff for the common-path loading UX.
      // Transfer close (081) rides the NATURAL end too, not just the finish
      // button — otherwise the close would fire only for learners who click, and
      // the two paths would collect different evidence for the same scan.
      // Posed BEFORE the scoring transition: the client stays in the chat screen,
      // answers, and scoring runs from /api/probe/v2/transfer.
      let posed = null;
      if (deps.poseTransfer) {
        try { posed = await deps.poseTransfer(sessionId); }
        catch (e) { console.error(`[probe-v2] poseTransfer failed ${sessionId}: ${e.message}`); posed = null; }
      }
      if (posed && posed.problem) {
        _writeSse(res, { type: 'transfer_problem', problem: posed.problem });
        return;   // finally still emits `done` and closes the stream
      }

      _writeSse(res, { type: 'phase_transition', to: 'scoring' });
      // Agent-driven natural end → the SAME scoring path as the finish button.
      const endId = newEndId ? newEndId() : require('crypto').randomUUID();
      await trigger(scoringDeps, { sessionId, userId: req.user_id, endId });
    }
    // else: no tool → next turn re-enters this phase; or the user clicks finish.
  } catch (err) {
    console.error(`[probe-v2] chat handler failed session=${sessionId}:`, err.message);
    // #282 - record the turn that did not happen. Fire-and-forget and NOT awaited,
    // same posture as fluency-drill.js and probe-chat.js: the learner is already
    // staring at an error, so logging must not add latency to it or turn one
    // failed turn into a crashed handler.
    // PHASE.STREAM because this single catch spans the model call and its stream,
    // which is where essentially every failure here lands - the same bucket the
    // other two callers use for the same shape of catch.
    recordGenerationFailure(deps, {
      sessionId,
      userId: req.user_id || null,
      endpoint: 'probe-v2-chat',
      agent: `probe_v2:${effectiveMode || 'base'}`,
      model: questionerModel(),
      phase: PHASE.STREAM,
      error: err,
      systemPromptChars: systemPrompt ? systemPrompt.length : null,
      meta: { turnPersisted },
    });
    // The learner's own question is otherwise lost too: the persist above sits
    // inside this same try, so anything that throws before it takes the turn with
    // it. That is precisely the gap that made the 2026-08-18 drill incident
    // undiagnosable - message ids ran consecutive with no gap to find, so four
    // failures left one accidental clue between them.
    // Not awaited, for the same reason the recorder is not.
    // The marker row does NOT count toward the >5-exchanges scoring gate:
    // db.countProbeExchanges subtracts these back out (Taylor ruled 2026-08-26).
    // Otherwise a student who hit three 429s and re-sent would clear the bar on
    // two real answers and be scored on a scan they never really did.
    // AUDIT: the marker is still visible in the learner's own transcript pane and
    // still reaches the Scorer as a turn, and a retry re-sends the same question,
    // so the failed exchange shows up beside the successful one.
    if (!turnPersisted) {
      try {
        Promise.resolve(persist({
          sessionId,
          messages,
          fullResponse: TURN_FAILED_MARKER,
          systemPromptChars: systemPrompt ? systemPrompt.length : 0,
          probeMode: effectiveMode,
        })).catch((e) => console.error(`[probe-v2] failed-turn persist lost session=${sessionId}: ${e && e.message}`));
      } catch (e) {
        console.error(`[probe-v2] failed-turn persist threw session=${sessionId}: ${e && e.message}`);
      }
    }
    try { _writeSse(res, { type: 'error', error: _sseErrorCode(err) }); } catch (_) { /* closed */ }
  } finally {
    try { _writeSse(res, { type: 'done' }); res.end(); } catch (_) { /* closed */ }
  }
}

// GET /api/probe/v2/my-session?materialId= — READ-ONLY "which probe of mine does
// this link point at?" (2026-10-05). probe.html calls it on load when the URL has a
// materialId and no sessionId, so a student re-opening the professor's link goes
// straight back to THEIR probe (resume, or the report) instead of a fresh start
// screen that re-asks their name. Same selection as /start's resume branch
// (db.getOwnProbeSessionForMaterial) — the two must agree, or the page would show
// the start screen and Begin would then resume anyway.
//
// NEVER MINTS — a page load must not create a session. Returns { sessionId } or
// { sessionId: null }; the page falls back to the start screen on null, on 401, and
// on any error. A FAILED lookup is a 500 here, never { sessionId: null } — the page
// shows the start screen either way, and Begin then fails closed (ruling #88). Only the caller's own rows are ever considered (user_id filter in
// the db function); another learner's session reads as null, not as a 403, so the
// endpoint never reveals that someone else has a probe on this material.
//
// AUDIT: the start screen is the CONSENT surface (disclosure + name). Routing past
// it is safe only because a returned session either already has answers in it (the
// learner saw the disclosure when they began it) or resume() re-shows the start
// screen for an EMPTY transcript (commit 170ed44). If resume() ever loses that
// empty-transcript branch, this endpoint becomes a way around the disclosure.
//
// CONTRACT findOwnScan(req: { user_id, query: { materialId } }, res,
//   deps: { getOwnProbeSessionForMaterial }) -> Promise<express response>
//   RESPONDS: 401 · 400 material_id_required · 200 { sessionId: string | null } · 500
//     internal on a failed lookup (never a null that pretends "no probe").
//   PROMISES: read-only, never mints; same selection as startOrResume's resume branch.
async function findOwnScan(req, res, deps) {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const materialId = typeof req.query.materialId === 'string' ? req.query.materialId : '';
    if (!materialId) return res.status(400).json({ error: 'material_id_required' });
    const own = await deps.getOwnProbeSessionForMaterial(req.user_id, materialId);
    return res.status(200).json({ sessionId: own ? own.sessionId : null });
  } catch (err) {
    console.error('[probe-v2/my-session] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
}
// POST /api/probe/v2/start — STUB entry gate (option b). Mints a probe_v2_active
// session for a material so the Prober (via /api/chat) can run against it — or,
// since 2026-08-24, hands back the learner's existing unfinished scan for that
// material (resumed:true) so re-opening the professor's link never restarts them —
// and, since 2026-10-05, their FINISHED scan too when it has a real report.
// STUB: enrollment check is deferred to the real entry-gate slice; this verifies
// a PUBLISHED payload exists (prevents no_payload cause C) + sets material_id
// (prevents cause B).
//
// CONTRACT startOrResume(req: { user_id, body: { materialId } }, res, deps: {
//   getOwnProbeSessionForMaterial, getProbeStartAgreements, getProbePayload,
//   mintProbeV2Session }) -> Promise<express response>
//   RESPONDS: 401 · 400 material_id_required · 200 { ok, sessionId, resumed:true,
//     disclosure? } for an existing scan · 503 resume_lookup_failed / agreements_check_failed
//     · 403 { error:'agreements_required', missing } · 409 probe_not_ready (unpublished /
//     no payload) · 200 { ok, sessionId, resumed:false, disclosure? } after a mint · 500.
//   PROMISES: never mints on a failed read (#88); a resumed scan's disclosure is its OWN
//     locked mode; a new scan's disclosed_mode is locked at mint and never updated.
//   SIDE EFFECTS: mintProbeV2Session inserts a probe_v2_active session (the only write).
//   ORDERING: resume -> agreements -> publish gate -> mint. Resume runs first on purpose
//     (a learner mid-scan is never stopped by the agreements or publish gates).
async function startOrResume(req, res, deps) {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const { materialId } = req.body || {};
    if (!materialId) return res.status(400).json({ error: 'material_id_required' });
    // RESUME BEFORE MINT (2026-08-24). A learner who closed the tab and re-opened
    // the professor's link arrives with no ?sessionId, and before this we minted a
    // fresh probe and orphaned the half-finished one — restarting them at question 1
    // and double-counting them in the pilot's completion numbers. An unfinished scan
    // for this (user, material) is handed back instead.
    //
    // FINISHED WITH A REPORT ALSO COMES BACK (Taylor, rulings #75/#84/#85,
    // 2026-10-05) — resumed:true routes probe.html to /result, which renders the
    // learner's report. Only an INCOMPLETE ending ("too short to map you") still
    // mints, because that re-entry is a genuinely new attempt. The NEWEST row decides
    // (ruling #86). The selection lives in db.getOwnProbeSessionForMaterial.
    //
    // AUDIT: there is no "start over" escape yet, so after a real report this route
    // never mints again for that (user, material); deleting the scan from the report
    // is the only retake path. The material's OWNER is exempt (ruling #87): their
    // finished "Preview as student" reads as nothing, so each preview mints fresh
    // under the material's CURRENT report mode.
    //
    // THIS RUNS BEFORE THE PUBLISH GATE BELOW, deliberately. The gate's job is to
    // stop a NEW scan on a material that is not ready — it is not a reason to lock a
    // learner out of a scan already in flight. A professor re-decomposing a material
    // mid-term drops payload_status back to 'ready' (db.js savePayload), and with the
    // gate first that turned every in-flight learner's re-entry into 'probe_not_ready'
    // — their own half-finished session, unreachable, for as long as the prof was
    // editing. The Prober does not share that opinion: its getPayload dep reads
    // probe_payload without checking status (the deps block below), so a resumed
    // session keeps taking turns normally. Resuming is therefore a live session, not
    // a dead end.
    //
    // FAIL CLOSED (ruling #88): a lookup that ERRORED is not "no probe on file".
    // Minting here would hand a student with a report or a half-finished scan a second
    // attempt because of one database hiccup. Refuse instead; probe.html shows "Could
    // not start. Please try again." for any non-200 that is not probe_not_ready.
    let existing;
    try {
      existing = await deps.getOwnProbeSessionForMaterial(req.user_id, materialId);
    } catch (lookupErr) {
      console.error('[probe-v2/start] resume lookup failed — refusing to mint:', lookupErr.message);
      return res.status(503).json({ error: 'resume_lookup_failed' });
    }
    if (existing) {
      // PRIVACY INVARIANT — echo the mode this session was LOCKED to at its own
      // mint, NOT payloadRow.reportMode. The professor may have raised the
      // material's report mode since; applying that here would retroactively widen
      // what the learner already consented to. Same rule mintProbeV2Session states
      // for the column itself (db.js), enforced on the resume path.
      const lockedMode = existing.disclosedMode || 'none';
      const out = { ok: true, sessionId: existing.sessionId, resumed: true };
      if (lockedMode !== 'none' && DISCLOSURE_NOTICES[lockedMode]) {
        out.disclosure = { mode: lockedMode, notice: DISCLOSURE_NOTICES[lockedMode] };
      }
      return res.status(200).json(out);
    }

    // AGREEMENTS BEFORE A NEW SCAN (Taylor, ruling #94, 2026-10-05). A probe reports
    // the student's name and gaps to their professor, so a FRESH one needs a terms
    // acceptance AND a consent record on file (db.getProbeStartAgreements). Missing
    // either -> 403 agreements_required with `missing`, and probe.html sends the
    // student to record it and back to this link. Placed AFTER the resume branch on
    // purpose: [ASSUMED] a student already mid-probe is never stopped in the middle.
    // No owner exemption — a professor previewing signed up like anyone else.
    // AUDIT: a failed check is a 503, never a mint and never a "you are missing
    // consent" — telling a student they never agreed because the DB blinked would
    // send them to re-agree for nothing.
    let agreements;
    try {
      agreements = await deps.getProbeStartAgreements(req.user_id);
    } catch (agreeErr) {
      console.error('[probe-v2/start] agreements check failed — refusing to mint:', agreeErr.message);
      return res.status(503).json({ error: 'agreements_check_failed' });
    }
    const missing = missingAgreements(agreements);
    if (missing.length) return res.status(403).json({ error: 'agreements_required', missing });

    // The gate for a NEW scan: a material must be published, with a payload, before
    // anyone starts one against it.
    const payloadRow = await deps.getProbePayload(materialId);
    if (!payloadRow || payloadRow.status !== 'published' || !payloadRow.payload) {
      return res.status(409).json({ error: 'probe_not_ready' });
    }
    // TODO(real-entry-gate): enrollment check (probe_enrollments) before minting.

    const reportMode = payloadRow.reportMode || 'none';
    const sessionId = 'probe-v2-' + require('crypto').randomUUID();
    // LOCK the disclosure level at probe start (privacy invariant — never updated).
    await deps.mintProbeV2Session({ sessionId, userId: req.user_id, materialId, disclosedMode: reportMode });
    const out = { ok: true, sessionId, resumed: false };
    // Mode-dependent learner notice (spec A2). 'none' → no notice shown.
    if (reportMode !== 'none') out.disclosure = { mode: reportMode, notice: DISCLOSURE_NOTICES[reportMode] };
    return res.status(200).json(out);
  } catch (err) {
    console.error('[probe-v2/start] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
}

module.exports = {
  // ── the engine's answers ────────────────────────────────────────────────
  startOrResume,
  findOwnScan,
  runTurn,
  finish: handleProbeV2Close,
  answerClosingProblem: handleProbeV2TransferAnswer,
  readTranscript: handleProbeV2TranscriptRead,
  readResult: handleProbeV2Result,
  scoreOnce: runScoringTrigger,
  sweepStrandedScorings,
  missingAgreements,
  // ── lifecycle constants other code reads ────────────────────────────────
  PHASES,
  PROBE_V2_PHASES,
  MIN_EXCHANGES_TO_SCORE,
  SCORER_MAX_ATTEMPTS,
  STALE_SCORING_MS,
  MAX_RECOVERY_ATTEMPTS,
  STRANDED_SCORING_SWEEP_MS,
  SWEEP_MAX_PER_RUN,
  // ── pre-move names, kept so lib/probe-v2.js can re-export them unchanged ─
  runScoringTrigger,
  handleProbeV2Chat: runTurn,
  handleProbeV2Close,
  handleProbeV2TransferAnswer,
  handleProbeV2TranscriptRead,
  handleProbeV2Result,
  // ── test seams ──────────────────────────────────────────────────────────
  _sseErrorCode,
  _withTimeout: withTimeout,
  _scoringClaimIsDead,
  _claimRecoverySlot,
  _resetRecoveryLedger,
};
