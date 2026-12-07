// ==== probe engine — a probe session's lifecycle for every mode (pedagogy lives in modes/) ====
// PUBLIC API  (handlers take (req, res, deps); lib/probe/wiring.js builds the real deps)
//   startOrResume         — POST /api/probe/v2/start: the learner's own scan, or mint one
//   findOwnScan           — GET /api/probe/v2/my-session: same pick, read-only
//   runTurn               — one learner turn over SSE (handed off from /api/chat)
//   finish                — POST /api/probe/v2/finish: pose the closing problem, or score
//   answerClosingProblem  — POST /api/probe/v2/transfer: store the one answer, then score
//   readTranscript / readResult — GET …/:id/transcript and …/:id/result
//   scoreOnce(deps, { sessionId, userId, endId }) — claim, grade, write; exactly once
//   sweepStrandedScorings(deps) — boot/interval rescue for scans whose tab closed
//   missingAgreements(agreements) — which of 'terms'/'consent' is missing ([] = may start)
// USED BY: server.js, lib/probe/wiring.js, lib/probe-v2.js (old names; in comments
//   handleProbeV2Chat = runTurn, runScoringTrigger = scoreOnce)
// TO CHANGE: new mode → modes/index.js, not here. Who may start → startOrResume + missingAgreements.
// ====
'use strict';

// #282 / migration 083 — the instrument that writes down a turn that did not
// happen. probe-v2 is the FALL PILOT's path and was the last of the three
// generating surfaces still recording nothing on failure (fluency-drill.js:813
// and probe-chat.js:580 were already wired). With ~30 students on Sonnet at
// once, 429s are likely and every one of them was invisible.
const { recordGenerationFailure, PHASE, TURN_FAILED_MARKER } = require('../generation-failures.js');
const { PHASES, PROBE_V2_PHASES } = require('./phases.js');
const { DISCLOSURE_NOTICES } = require('./disclosure.js');
const giveUp = require('../give-up.js');
// AUDIT: BORDER. The ONLY way into pedagogy. Never require a mode file directly.
const modes = require('./modes/index.js');

// THE AGREEMENTS RULE (Taylor, rulings #94/#103/#104): a NEW probe reports the
// student's name and gaps to their professor, so it needs a terms acceptance AND a
// consent record on file. Returns what is missing, in that order ([] = may start).
// One copy of the rule for every door that starts a probe: /start (below), the
// project's first-session probe and the intake -> probe hand-off (server.js).
// AUDIT: a thrown or failed READ is the caller's to handle (each refuses with 503);
// this only answers for a read that succeeded.
// Pure. null throws — pass a successful db.getProbeStartAgreements read.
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

// internal (test seam)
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

// True once recovery has REALLY run out (ruling #175): every attempt is used AND the
// last one has had its full window. Two things it must not mistake for "spent":
//   * one attempt left, waiting out the STALE_SCORING_MS spacing -- _claimRecoverySlot
//     refuses that too, but a recovery is still coming;
//   * the last attempt just fired. runScoringTrigger reads the transcript and the
//     payload BEFORE atomic_begin_scoring stamps the claim, so for a few round-trips
//     the claim reads dead while a score is on its way (intent-check 2026-11-09).
// Waiting STALE_SCORING_MS after the last attempt is the same bound the claim itself
// uses: by then the chain has finished, failed, or is holding a live stamp.
function _recoverySpent(sessionId, now = Date.now()) {
  const prior = _recoveryLedger.get(sessionId);
  return !!prior && prior.attempts >= MAX_RECOVERY_ATTEMPTS && now - prior.lastAt >= STALE_SCORING_MS;
}

// "Try again" after scoring_failed: hand back exactly ONE recovery attempt, usable
// immediately. The next poll claims it through the normal path (atomic_begin_scoring
// still admits one claimant), so the click cannot start a second concurrent Scorer,
// and if that attempt fails too the session is spent again — one click, one chain.
function _grantOneRecovery(sessionId, now) {
  _recoveryLedger.set(sessionId, { attempts: MAX_RECOVERY_ATTEMPTS - 1, lastAt: now - STALE_SCORING_MS - 1 });
}

// Test seam only. Never called from server code.
function _resetRecoveryLedger() { _recoveryLedger.clear(); }

const CARD_BUILD_TIMEOUT_MS = 150000;
const CLOSING_READ_TIMEOUT_MS = 60000;

// internal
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
//   incompleteAtOrBelow?(sessionId) → int   the session's MODE's minimum (CM-19a, #163):
//                                            at or below this many exchanges = not graded.
//                                            Absent → MIN_EXCHANGES_TO_SCORE. A throw leaves
//                                            the session untouched, like countExchanges.
//   getTranscript(sessionId) → messages[]
//   getPayload(sessionId) → payload          Decomposer payload (+ answer key)
//   runScorer({transcript, payload}) → { student_report, prof_report }  (may throw)
//   persistReports(sessionId, { student, prof })   FIREWALL: separate fields
//   setIncomplete(sessionId)
//   markResultsDelayed(sessionId)
//
// scoreOnce → { scored:true } | { scored:false, reason: incomplete|no_payload|already_scoring|results_delayed }
// RULE: score exactly once — the beginScoring claim; never call the grader directly to re-score.
// tooShortToScore — is this scan at or under its mode's minimum? The one copy of the
// rule: the scorer refuses on it, and the chat handler checks it before telling the
// learner results are coming. A throw leaves the session untouched.
async function tooShortToScore(deps, sessionId) {
  const exchanges = await deps.countExchanges(sessionId);
  // The minimum is the mode's (#163): Gap-Finder keeps >5; challenge grades from 3.
  const incompleteAtOrBelow = deps.incompleteAtOrBelow
    ? await deps.incompleteAtOrBelow(sessionId)
    : MIN_EXCHANGES_TO_SCORE;
  return { tooShort: exchanges <= incompleteAtOrBelow, exchanges };
}

// endIfTooShort — the early check every way of ending a scan runs before telling the
// learner results are coming (tutor's end_probe, the Finish button). Too short →
// marks the scan incomplete and returns { exchanges }; otherwise null. A FAILED check
// returns null too, so the caller carries on exactly as before the check existed and
// the scoring trigger counts again and decides for itself.
async function endIfTooShort(scoringDeps, sessionId) {
  let short = null;
  try { short = await tooShortToScore(scoringDeps, sessionId); }
  catch (e) { console.error(`[probe-v2] too-short check failed ${sessionId}, ending as before: ${e.message}`); }
  if (!short || !short.tooShort) return null;
  await scoringDeps.setIncomplete(sessionId);
  return { exchanges: short.exchanges };
}

async function runScoringTrigger(deps, { sessionId, userId, endId }) {
  // 1. Count BEFORE claiming. If this throws (transient DB), the session is
  //    left untouched (NO claim taken) → immediately retryable, no lease wait.
  const { tooShort, exchanges } = await tooShortToScore(deps, sessionId);

  // 2. Thin/abandoned session (≤5): not scored. No claim needed; setIncomplete
  //    is phase-guarded so it can't clobber a concurrently-scored session.
  if (tooShort) {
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
    // CM-08 (#163): the mode's shared evidence record, when its grader returns one.
    evidence: reports.evidence,
  });

  // Session Review (item 7, S4). AFTER the commit point, so the learner's report is already released.
  // NOT awaited: it runs in the background, can't delay scoring, and its failure can never touch this
  // session (reviewAndStore never throws; the catch is a second guard). Optional dep — absent, or
  // SESSION_REVIEW off (unset), and nothing runs or is paid.
  if (deps.runSessionReview) {
    Promise.resolve()
      .then(() => deps.runSessionReview({ sessionId, transcript, payload }))
      .catch((err) => console.error(`[runScoringTrigger] session review failed session=${sessionId}:`, err && err.message));
  }

  // Jev scoring beside the stored scorer (Taylor 2026-12-04): background, never awaited, never
  // changes the report. Optional dep — absent, nothing runs.
  if (deps.runJevScore) {
    Promise.resolve()
      .then(() => deps.runJevScore({ sessionId, transcript, payload }))
      .catch((err) => console.error(`[runScoringTrigger] jev scoring failed session=${sessionId}:`, err && err.message));
  }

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
// finish → 401/400/404/409, or 200 { status:'transfer', problem }, or 200 + the scoreOnce result (awaited).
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

  // The editor at the moment the learner ends (challenge, CM-09b): code typed but never
  // sent with a message must still reach grading. Optional dep; fail-soft (the grade then
  // reads the last code sent with a turn), and only after the owner + phase gates above.
  if (deps.saveFinalEditor && typeof (req.body || {}).editor === 'string') {
    try { await deps.saveFinalEditor(sessionId, req.body.editor); } catch (e) {
      console.error(`[probe-v2] final editor save failed session=${sessionId}: ${e && e.message}`);
    }
  }

  // TOO SHORT TO SCORE (pilot flow "finishing a probe too early does not promise a
  // map"): checked before posing a closing problem. Answers fast, so the page can
  // skip the scoring loader.
  const short = await endIfTooShort(scoringDeps, sessionId);
  if (short) {
    // Same body the scorer's own refusal returns, plus status for the page.
    return res.status(200).json({ ok: true, scored: false, reason: 'incomplete', exchanges: short.exchanges, status: 'incomplete' });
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
// answerClosingProblem → same gates as finish, then 200 + scoreOnce result; never comments on the answer.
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
// readTranscript → 200 { turns: [{ id, role, content }] } (a non-array becomes []); read-only.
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
function _scoringClaimIsDead(scoringStartedAt, now = Date.now()) {
  if (!scoringStartedAt) return true;
  const started = new Date(scoringStartedAt).getTime();
  if (!Number.isFinite(started)) return false;
  return now - started > STALE_SCORING_MS;
}

// deps: { isValidSessionId, getProbeResult, getTransfer?, retriggerScoring? }
//   retriggerScoring(sessionId, userId) → Promise   OPTIONAL. Fired, NOT awaited,
//     when a session has sat in 'probe_v2_scoring' past STALE_SCORING_MS. Absent →
//     the pre-2026-08-28 behaviour (report 'results_delayed' and nothing else).
//
// readResult → 200 { status: ready|incomplete|results_delayed|scoring_failed|in_progress, shareMode, disclosureNotice, … }.
// scoring_failed also carries { message, actions } from lib/give-up.js.
// Never prof_report or an answer key; may start an UNAWAITED re-score on a dead scoring claim.
async function handleProbeV2Result(req, res, deps) {
  const { isValidSessionId, getProbeResult, getTransfer } = deps;
  // Test seam, same shape as sweepStrandedScorings' deps.now: the recovery spacing is
  // five real minutes, which no test can sit through. Absent in server.js.
  const now = deps.now || Date.now;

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
    // The page needs to know a coding review (one scrollable chat; a link to the upload page
    // when the talk ends). Said ONLY for that mode, so a Gap-Finder payload is unchanged.
    ...(result.pedagogy === 'codereview' ? { pedagogy: 'codereview' } : {}),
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
      // then the disclosure. The view is the session's LOCKED pedagogy's (ruling #141),
      // read off the result row, so the report is shaped by the mode that ran the scan.
      return res.status(200).json({ status: 'ready', ...modes.modeFor(result.pedagogy).studentReportView(result), projectId: result.projectId, ...share });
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
      const claimIsDead = !!deps.retriggerScoring && _scoringClaimIsDead(result.scoringStartedAt, now());
      if (claimIsDead && _claimRecoverySlot(sessionId, now())) {
        console.warn(`[probe-v2] stranded scoring session ${sessionId} — re-firing (lease stamp ${result.scoringStartedAt || 'null'})`);
        try {
          Promise.resolve(deps.retriggerScoring(sessionId, result.userId))
            .catch((err) => console.error(`[probe-v2] stranded re-score failed session=${sessionId}:`, err && err.message));
        } catch (err) {
          console.error(`[probe-v2] stranded re-score could not start session=${sessionId}:`, err && err.message);
        }
      } else if (claimIsDead && _recoverySpent(sessionId, now())) {
        // GIVE UP (ruling #176): nobody holds the claim and recovery has used every
        // attempt, so no report is coming without the learner asking again. Before
        // this the endpoint answered 'results_delayed' here too, and the page polled
        // a dead session forever. The wording is give-up.js's, not ours.
        // AUDIT: the ledger is per process and resets on restart, so a redeploy
        // turns this back into 'results_delayed' and recovery runs again. That is
        // the safe direction: a report may still arrive after "couldn't finish".
        return res.status(200).json({ ...giveUp.studentNotice('scoring_failed'), ...share });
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
// → { candidates, fired, skipped }; ≤ SWEEP_MAX_PER_RUN re-scores, shares readResult's recovery ledger.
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

// internal (SSE helpers, used by runTurn only)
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
//         persist({sessionId,messages,fullResponse,systemPromptChars,probeMode,pedagogy}),
//         runScoringTrigger, scoringDeps, newEndId? }

// runTurn: JSON 400/401/404/409 before the stream, then SSE frames; ALWAYS ends { type:'done' }.
// RULE: never branch on a mode/variant name here — ask the mode (#111).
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

  // THE MODE (Design B, ruling #146). The mode owns the whole turn: which variant
  // runs, the prompt, sealing the material, the model call and both retries. The
  // engine hands it narrow doors and a write-only `out` for reply text, and keeps
  // the gates, persistence, the failure row and the end of the scan.
  // The MODE is the session's locked pedagogy (ruling #141), never the material's
  // config; the config only picks the VARIANT inside that mode.
  const mode = modes.modeFor(session.pedagogy);

  // THE TURN INPUT (CM-06b, ruling #150). The mode says what it reads from the body
  // (editor contents, a button signal) and the engine turns a refusal into a 400,
  // here, while it can still answer as JSON. Typed text stays in `messages` (#149).
  // AUDIT: the mode gets the BODY, never the request, so it cannot read the user.
  const parsedInput = mode.parseInput(req.body || {});
  if (parsedInput.error) return res.status(400).json({ error: parsedInput.error });

  // DUPLICATE SEND (CM-16, rulings #156 #158). A page that stamps each message with a
  // turnId gets each one run at most once: a double click or a retry of a message that
  // already ran is refused here, before any model call. A page that sends none (probe.html
  // today) is unchanged. The claim is released below if the turn fails, so a resend runs.
  // AUDIT: a claim that ERRORS (e.g. migration 113 not applied) is logged and the turn runs
  // — losing dedupe beats losing the turn.
  const turnId = typeof (req.body || {}).turnId === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(req.body.turnId) ? req.body.turnId : null;
  let turnClaimed = false;
  if (turnId && deps.claimTurn) {
    try {
      if (!(await deps.claimTurn(sessionId, turnId))) return res.status(409).json({ error: 'duplicate_turn' });
      turnClaimed = true;
    } catch (e) {
      console.error(`[probe-v2] turn claim failed session=${sessionId}: ${e && e.message}`);
    }
  }

  // Hoisted OUT of the try so the catch below can describe the failure: which
  // prompt variant ran, how big its system prompt was, and whether the turn had
  // already been written down. Reading them from inside the catch is the whole
  // reason the failure row is worth having.
  let effectiveMode = null;
  let systemPromptChars = null;
  let turnPersisted = false;
  // persist's handle on this turn's transcript row ({ written }), awaited only when
  // the turn ends the scan.
  let persisted = null;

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

    // AUDIT: probe_state is read here, BEFORE the mode loads its prompt. Before
    // CM-06a it was read after. Both are fail-soft reads, so the only difference is
    // one wasted read when the prompt load throws.
    let probeState = null;
    if (deps.getProbeState) {
      try { probeState = await deps.getProbeState(sessionId); } catch (_) { probeState = null; }
    }

    // AUDIT: the model was 'claude-haiku-4-5' until 2026-08-12, but callModel IGNORED
    // options.model, so every Prober/Gap-Finder session actually ran on
    // process.env.MODEL — token_usage records claude-sonnet-4-6 for every
    // instrumented session. Fixing callModel would therefore have SILENTLY
    // moved the agent onto a model it had never run on. Replay at n=8 says
    // that would cost ~3x the defect rate (Sonnet 13% vs Haiku 40% on the
    // held-out cases), so the default is set to what it has always been.
    // Taylor ruled 2026-08-12: stay on Sonnet until the compute tool exists
    // and is measured, then test Haiku against that baseline.
    const proberModel = questionerModel();
    const doors = {
      // Model choice and the learner's routing are lifecycle/vendor, bound here so the
      // mode never sees the user. Ruling #117: lets the gateway run this turn on the
      // learner's school's AI.
      streamModel: (system, modelMessages, { tools, max_tokens }) =>
        streamModel(system, modelMessages, { model: proberModel, userId: req.user_id, tools, max_tokens, faultPoint: 'prober' }),
      streamTokens,
      loadPrompt: (variant) => loadProberPrompt(variant, session.pedagogy),
      isCloseArmed: deps.isCloseArmed ? () => deps.isCloseArmed(sessionId) : null,
      callModelWithTool: deps.callModelWithTool,
    };
    // `out` is write-only: the mode's stream writes reply tokens through it and
    // never touches the response itself.
    const out = { write: (chunk) => res.write(chunk) };
    // A throw from here carries err.turnInfo, which the catch below reads.
    const outcome = await mode.takeTurn(doors, {
      sessionId,
      requestedVariant: req.body && req.body.probeMode,
      input: parsedInput.input,
      history: messages,
      state: probeState,
      material: { payload, probeConfig },
      out,
    });
    effectiveMode = outcome.variant;
    systemPromptChars = outcome.promptChars;
    const { reply: result, ended } = outcome;

    // FIREWALL: persist the CLIENT messages (learner turn) + prober response —
    // NOT the injected payload. countProbeExchanges stays honest.
    // probeMode: the EFFECTIVE (config-resolved) mode, so the persist label
    // (#185 per-mode analytics) matches the prompt that actually ran.
    // AUDIT: NEVER persist an empty assistant turn. An empty assistant message in
    // the transcript is re-sent on every later turn and Anthropic rejects it, so
    // one blank response permanently bricks the session ('Something went wrong'
    // forever after). That is exactly what happened in probe-v2-aff5e753 msg 14680.
    // The mode's empty-reply retry should make this unreachable; this is the
    // backstop, because the cost of being wrong is a dead session, not a bad turn.
    if (String(result.fullResponse || '').trim()) {
      persisted = await persist({ sessionId, messages, fullResponse: result.fullResponse, systemPromptChars: systemPromptChars || 0, probeMode: effectiveMode, pedagogy: session.pedagogy });
      turnPersisted = true;
    } else if (ended === 'none') {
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
        systemPromptChars,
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
          systemPromptChars: systemPromptChars || 0,
          probeMode: effectiveMode,
          pedagogy: session.pedagogy,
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
    // "Given the model's signals, what is covered now?" is the mode's answer; the
    // engine only saves it (sessions.probe_state is lifecycle state).
    (async () => {
      if (!deps.saveProbeState) return;
      const next = await outcome.nextState();
      if (!next) return;
      // Still fail-soft for the learner (they already have their reply), but no longer
      // silent: challenge mode's state is the interview's stage, so a lost save re-runs
      // the old stage next turn (#156). PERSIST-FAILURE is on ops-log's Sentry
      // allowlist, so this raises an issue (Taylor 2026-10-27).
      // turn_principle_id is a per-turn signal for the transcript tag below, never state.
      const { turn_principle_id: turnPrincipleId, ...stateToSave } = next;
      try { await deps.saveProbeState(sessionId, stateToSave); } catch (e) {
        console.error(`[PERSIST-FAILURE] probe_state save failed session=${sessionId}: ${e && e.message}`);
      }
      // Tag this turn's PROBER row with the principle it probed (#378, ruling #178), so
      // the Jev scorer can slice learner turns per principle. Waits for the transcript
      // row to land (it needs the row id); both waits are off the learner's path.
      // Only a turn whose principle the classifier actually NAMED is tagged — never the
      // carried-forward next.principle_id. Untagged widens; a guess can narrow wrongly.
      // AUDIT: a lost tag widens that principle's slice to every principle
      // (lib/probe/jev-slice.js); it never drops production from a slice.
      if (deps.tagTurnPrinciple && typeof turnPrincipleId === 'string' && persisted && persisted.written) {
        const ids = await persisted.written;
        if (ids && ids.assistantMessageId != null) await deps.tagTurnPrinciple(ids.assistantMessageId, turnPrincipleId);
      }
    })().catch((e) => console.error(`[probe-v2] counter: ${e.message}`));

    // Ruling #64: the mode reports 'cut' when the end signal was truncated and so
    // cannot safely end the scan.
    if (ended === 'cut') {
      console.error(`[probe-v2] truncated end_probe call — failing the turn ${sessionId}`);
      _writeSse(res, { type: 'error', error: 'turn_truncated' });
      return;   // finally still emits `done` and closes the stream
    }

    // ✅ COLD-READ VERIFIED 2026-07-13 — end_probe→scoring handoff + emit-before-trigger ordering
    if (ended === 'clean') {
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
      //
      // TOO SHORT TO SCORE (pilot flow "a probe the tutor ends too early does not
      // promise a map", 2026-11-03): checked FIRST, so a scan the scorer will refuse
      // never gets a closing problem or the scoring screen. The page drops the
      // tutor's closing line ("putting your map together") and shows "too short".
      // This turn is already persisted above, so the count includes it.
      // AUDIT: a page loaded before this deploy ignores 'incomplete': it shows the
      // closing line, re-opens the answer box, and the learner's next send 409s
      // (wrong_phase) until a reload, which lands on "too short". Tabs left open
      // across the deploy only.
      // The ending turn's row is written in the background; count only once it has
      // landed, or a scan one answer over its minimum reads as too short (and the
      // scoring trigger below would count short the same way).
      if (persisted && persisted.written) await persisted.written;
      if (await endIfTooShort(scoringDeps, sessionId)) {
        _writeSse(res, { type: 'phase_transition', to: 'incomplete' });
        return;   // finally still emits `done` and closes the stream
      }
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
    // The failed turn gives back its claim, so the learner's resend runs (#156).
    if (turnClaimed && deps.releaseTurn) {
      Promise.resolve(deps.releaseTurn(sessionId, turnId)).catch((e) => console.error(`[probe-v2] turn release failed session=${sessionId}: ${e && e.message}`));
    }
    // A turn that died inside the mode says which variant ran and how big its prompt was.
    if (err && err.turnInfo) ({ variant: effectiveMode, promptChars: systemPromptChars } = err.turnInfo);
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
      systemPromptChars,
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
          systemPromptChars: systemPromptChars || 0,
          probeMode: effectiveMode,
          pedagogy: session.pedagogy,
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
// → 200 { sessionId | null [, closed:true when the material row is gone] }; 500 on a failed lookup (never a fake null). Never mints.
async function findOwnScan(req, res, deps) {
  try {
    if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
    const materialId = typeof req.query.materialId === 'string' ? req.query.materialId : '';
    if (!materialId) return res.status(400).json({ error: 'material_id_required' });
    const own = await deps.getOwnProbeSessionForMaterial(req.user_id, materialId);
    // A FINISHED scan stays reachable even after the probe is deleted (Taylor
    // confirmed 2026-10-06): the report is the student's, and it needs no material
    // to show. A scan in SCORING is finished too (ruling #131) — the student did
    // their part and the page polls it to the report — so only ACTIVE is closed.
    if (own && (own.phase === PHASES.REPORT || own.phase === PHASES.SCORING)) {
      return res.status(200).json({ sessionId: own.sessionId });
    }
    // CLOSED PROBE (ruling #82, 2026-10-06): deleting a probe is how a professor
    // closes it, and db.deleteProbeMaterial HARD-deletes the row. With no own session
    // and NO ROW AT ALL, the link points at nothing: say so, and the page shows the
    // closed card instead of a start screen whose Begin can only fail.
    // AUDIT: only a null read is "closed". A row that is unpublished, decomposing or
    // failed is NOT (a professor mid-re-carve has not closed anything), and a lookup
    // that THROWS falls to the catch below — a 500, which the page treats as today
    // (start screen). A DB blip must never tell a student their probe was closed.
    // An UNFINISHED (active) scan on a deleted probe is closed too (Taylor, 2026-10-06): with
    // the material gone there is nothing left to ask from or score against, so
    // handing it back would drop the student into a chat that can only fail.
    // AUDIT: with a session of their own in hand, a FAILED material read hands that
    // session back (today's behaviour) rather than a 500 — a DB blip must neither
    // say "closed" nor drop a mid-scan student onto the start screen.
    let material;
    try {
      material = deps.getProbePayload ? await deps.getProbePayload(materialId) : undefined;
    } catch (err) {
      if (own) return res.status(200).json({ sessionId: own.sessionId });
      throw err;
    }
    if (material === null) return res.status(200).json({ sessionId: null, closed: true });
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
// Order: resume → agreements → publish gate → mint. RULE: consent gate — no NEW probe without terms +
// consent (403); a failed read never mints (503).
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

    // CM-04/CM-14: the material says which pedagogy it is (probe_config.pedagogy, ruling
    // #164 item 10), and that is stamped on the session once, here (#141). Anything but
    // 'challenge' or 'codereview' is Gap-Finder, as before. A challenge start while the
    // feature is off is not-found (#164 item 13); a session already minted still resumes above.
    // codereview (Taylor 2026-11-27): a probe mode with no switch of its own — only a
    // material set to it by hand (batch item 5) reaches it.
    const stamped = payloadRow.config && payloadRow.config.pedagogy;
    const pedagogy = (stamped === 'challenge' || stamped === 'codereview') ? stamped : 'gapfinder';
    if (pedagogy === 'challenge' && !(deps.isChallengeEnabled && deps.isChallengeEnabled())) {
      return res.status(404).json({ error: 'not_available' });
    }
    const reportMode = payloadRow.reportMode || 'none';
    const sessionId = 'probe-v2-' + require('crypto').randomUUID();
    // LOCK the disclosure level at probe start (privacy invariant — never updated).
    await deps.mintProbeV2Session({ sessionId, userId: req.user_id, materialId, disclosedMode: reportMode, pedagogy });
    const out = { ok: true, sessionId, resumed: false, pedagogy };
    // The hello (#157): a mode that opens its own conversation names its first line here.
    const opening = modes.modeFor(pedagogy).openingLine;
    if (opening) out.opening = opening;
    // Coding review (Taylor 2026-12-01): the student is shown the problem and its constraints
    // before the first question, so the talk asks about what they were given. Only that mode
    // carries the field, so a Gap-Finder start answer is unchanged.
    if (pedagogy === 'codereview' && typeof payloadRow.config.spec === 'string' && payloadRow.config.spec.trim()) out.spec = payloadRow.config.spec;
    // Mode-dependent learner notice (spec A2). 'none' → no notice shown.
    if (reportMode !== 'none') out.disclosure = { mode: reportMode, notice: DISCLOSURE_NOTICES[reportMode] };
    return res.status(200).json(out);
  } catch (err) {
    console.error('[probe-v2/start] failed:', err.message);
    return res.status(500).json({ error: 'internal' });
  }
}

// POST /api/probe/v2/:sessionId/rescore — the "Try again" on scoring_failed.
// deps: same as readResult (isValidSessionId, getProbeResult, now?).
// → 200 { status: 'rescore_granted' } | 409 { error: 'not_failed' } | 401 | 400 | 404.
// Grants one recovery attempt; it does NOT start the Scorer itself. The page's next
// /result poll claims it through the normal recovery path, so there is exactly one
// way a re-score starts and atomic_begin_scoring guards it.
async function handleProbeV2Rescore(req, res, deps) {
  const { isValidSessionId, getProbeResult } = deps;
  const now = deps.now || Date.now;
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  const sessionId = req.params && req.params.sessionId;
  if (!sessionId || !isValidSessionId(sessionId)) return res.status(400).json({ error: 'invalid_session_id' });
  const result = await getProbeResult(sessionId);
  if (!result || result.userId !== req.user_id) return res.status(404).json({ error: 'session_not_found' });
  // Only a session /result would call scoring_failed. Anything else — a live claim,
  // budget left, a finished report — is refused, so the button cannot be used to
  // buy extra Scorer runs on a session that is still being worked on.
  if (result.phase !== PHASES.SCORING
      || !_scoringClaimIsDead(result.scoringStartedAt, now())
      || !_recoverySpent(sessionId, now())) {
    return res.status(409).json({ error: 'not_failed' });
  }
  _grantOneRecovery(sessionId, now());
  return res.status(200).json({ status: 'rescore_granted' });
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
  rescore: handleProbeV2Rescore,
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
