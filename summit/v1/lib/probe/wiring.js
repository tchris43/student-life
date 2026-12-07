// ==== probe wiring — maps the engine's deps onto db.js, the AI gateway, prompts and flags ====
// PUBLIC API
//   createProbeWiring({ db }) → builders, each returning the deps for one engine call:
//     buildProberDeps(req)        — runTurn (build one per request)
//     buildProbeScoringDeps(req)  — scoreOnce
//     buildStartDeps()            — startOrResume / findOwnScan
//     buildSweepDeps({ persistedCeilingOn }) — sweepStrandedScorings
//     makePoseTransfer()          — the closing-problem poser, or null when the flag is off
//   normalizeTesterName(v)      — clean a learner-typed display name (null if blank)
// USED BY: server.js (once at boot, then per route)
// TO CHANGE: new engine dep → the matching build*Deps here. Flagged feature → include the dep only when on.
// ====
// =====================================================================
// lib/probe/wiring.js — the probe engine's REAL dependencies, in one place.
// =====================================================================
//
// IN ONE LINE: turns db.js + the AI gateway + the prompt registry + the feature
// flags into the deps objects the probe engine's handlers take. server.js calls
// createProbeWiring({ db }) once and hands each route the bundle it needs; tests can
// call the same builders (server.js re-exports buildProberDeps).
//
// WHY A FACTORY OVER `db`, not a require. Dozens of tests swap db functions by
// assigning onto the db module object (db.getProbePayload = ...). Every builder here
// reads `db.<fn>` at the moment it builds a bundle or makes a call — exactly as the
// code did when it lived in server.js — so those swaps keep landing.
//
// HISTORY. Moved verbatim out of server.js on 2026-10-06 (refactor step 2, Design B,
// rulings #111/#115): buildProbeScoringDeps, makePoseTransfer, buildProberDeps,
// normalizeTesterName, the Scorer validator, and the stranded-scoring sweep's deps.
// The changed lines are marked "AUDIT: BORDER" (mode calls replacing inline
// pedagogy) plus the model calls now coming from lib/ai-gateway.js directly rather
// than through server.js's copy of the same functions.
//
// THE MODE IS PER SESSION (CM-04, ruling #141). Nothing here binds a mode at boot:
// grading, the transcript label and the Prober prompt each ask the registry for the
// session's locked pedagogy. The engine hands the turn paths that name; the scoring
// paths read it off the session row.
// =====================================================================
'use strict';

const Ajv = require('ajv');
const { callModelWithTool, streamModel, jevAsk } = require('../ai-gateway.js');
const { loadActivePromptFor, browserOptedIntoDrafts } = require('../prompt-registry.js');
const { isFlagOn } = require('../feature-flags.js');
const { isValidSessionId } = require('../session-id.js');
const probeChat = require('../probe-chat.js');
const probeLegacyView = require('../probe-legacy-view.js');
const transferClose = require('../transfer-close.js');
const transferRead = require('../transfer-read.js');
const misconceptionCards = require('../misconception-cards.js');
const firstSessionProbe = require('../first-session-probe.js');
const engine = require('./engine.js');
const modes = require('./modes/index.js');

// Throws if db is missing. Read db.<fn> inside lambdas, never destructure (tests swap them).
function createProbeWiring({ db }) {
  if (!db) throw new Error('createProbeWiring requires the db module');

  // Probe v2 Scorer (emit_reports) validator — the firewall contract (two string
  // fields) compiled from the mode's grade schema. Same Ajv options server.js's
  // _scoringAjv used ({ allErrors: true, strict: false }), so it validates the same.
  // Compiled once per mode on first use, not per scoring run.
  const validatorByMode = new Map();
  function validatorFor(mode) {
    if (!validatorByMode.has(mode)) {
      validatorByMode.set(mode, new Ajv({ allErrors: true, strict: false }).compile(mode.gradeSchema));
    }
    return validatorByMode.get(mode);
  }

  // The session's locked mode, for the scoring paths (which hold a session id only).
  // AUDIT: THROWS on a failed session read rather than guessing Gap-Finder —
  // getSessionMeta returns null on a DB error, and grading a challenge scan with the
  // wrong grader would be silent. The throw lands in runScoringTrigger's retry loop
  // and degrades to "results delayed", which the stranded-scoring sweep recovers.
  async function modeForSession(sessionId) {
    const meta = await db.getSessionMeta(sessionId);
    if (!meta) throw new Error(`probe mode: no session row for ${sessionId}`);
    return modes.modeFor(meta.pedagogy);
  }

  // RULE: answer firewall — this getPayload is RAW (full answer key, Scorer only).
  // buildProbeScoringDeps assembles the db-backed deps for runScoringTrigger.
  // getPayload resolves the session's material_id → cached Decomposer payload;
  // runScorer binds the Scorer prompt (hot-reloaded) + the emit_reports validator
  // onto callModelWithTool. The gates (auth/owner/phase) live in the handlers.
  // `req` is required: the Scorer prompt is cookie-gated like every other learner-
  // facing prompt, so a saved agent_scorer draft only grades the opted-in browser's
  // own probes. Both call sites are inside a request (the chat-turn auto-close and
  // POST /api/probe/v2/finish), so there is always a req to read the cookie from.
  function buildProbeScoringDeps(req) {
    const draftsOptedIn = browserOptedIntoDrafts(req);
    return {
      countExchanges: db.countProbeExchanges,
      // The mode's own minimum to grade (CM-19a, #163). A mode that names none keeps
      // the engine's default (Gap-Finder: more than 5).
      incompleteAtOrBelow: async (sessionId) => {
        const mode = await modeForSession(sessionId);
        return mode.incompleteAtOrBelow != null ? mode.incompleteAtOrBelow : engine.MIN_EXCHANGES_TO_SCORE;
      },
      getPayload: async (sessionId) => {
        const meta = await db.getSessionMeta(sessionId);
        if (!meta || !meta.materialId) return null;
        const r = await db.getProbePayload(meta.materialId);
        return r && r.payload;
      },
      beginScoring: db.beginScoring,
      getTranscript: async (sessionId) => {
        const s = await db.getSession(sessionId);
        // ⚠️ AUDIT (LOUD — first-session-probe, 2026-06-16): for a probe that ran as
        // session 1 of a project (intake → convert → probe in the SAME session), this
        // transcript ALSO contains the pre-probe INTAKE turns — the Scorer grades the
        // whole thing, intake included. Acceptable for the validation run (intake is
        // short; Scott's scorer treats transcript as data), but it WILL muddy scoring
        // at scale. Fix options (deferred — see notes/test_debt.md): (a) add `agent`
        // to _messageRowToJson + insert a "PROBE BEGINS" marker here at the first
        // agent='prober' turn; or (b) a real probe-boundary so only post-conversion
        // turns are scored. Standalone probes (/start) are unaffected — pure transcript.
        return (s && s.messages) || [];
      },
      // AUDIT: BORDER. Grading is the mode's answer; the retries, the claim and the
      // write around it are the engine's (scoreOnce).
      runScorer: async (input) => {
        const mode = await modeForSession(input.sessionId);
        return mode.grade(input, {
          callModelWithTool,
          systemPrompt: loadActivePromptFor(draftsOptedIn, 'agent_scorer'),
          validateReports: validatorFor(mode),
          // Challenge's review reads the saved interview state (hints, final code) and asks
          // Jev the four area questions (CM-09b, #164). Gap-Finder ignores both.
          getState: (sessionId) => db.getProbeState(sessionId),
          jevAsk,
        });
      },
      // Mode → Scorer (2026-07-27): the material's creator-chosen probe mode, so
      // the Scorer's Gap-Finder "placement, not verdict" framing is told, not
      // inferred. Standalone probe.html sessions have no config.mode → null →
      // exactly today's behavior. runScoringTrigger treats this dep as FAIL-SOFT.
      getProbeMode: async (sessionId) => {
        const meta = await db.getSessionMeta(sessionId);
        if (!meta || !meta.materialId) return null;
        const cfg = await db.getProbeConfig(meta.materialId);
        // Which variant the Scorer is told is the mode's whitelist (scoringVariant,
        // moved verbatim with its note to lib/probe/modes/gapfinder/index.js).
        return modes.modeFor(meta.pedagogy).scoringVariant(cfg);
      },
      setIncomplete: db.setProbeIncomplete,
      markResultsDelayed: db.markProbeResultsDelayed,
      persistReports: db.persistProbeReports,
      // Session Review (item 7, S4): runs after the report is saved, in the background. Inert unless
      // SESSION_REVIEW is dark|visible (unset = off). A challenge payload has no carve units, so
      // probeReviewInput returns null and challenge sessions are skipped (they have their own grader).
      runJevScore: (args) => require('./jev-score-live.js').scoreAndStore(args, { jevAsk, db }),
      runSessionReview: ({ sessionId, transcript, payload }) => require('./session-review-run.js')
        .reviewAndStore({ input: require('./session-review-probe.js').probeReviewInput({ sessionId, transcript, payload }), sessionId }),
      // Keeps the scoring claim from looking abandoned while the card build and
      // closing read run under it (both now finish BEFORE the report goes 'ready').
      // Fail-soft by contract — see db.touchProbeScoringLease.
      touchScoringLease: db.touchProbeScoringLease,
      // Transfer close (081). Read-only here: the Scorer receives the posed problem
      // and the learner's unaided answer as separate tagged inputs. Absent column /
      // no close run → null → the Scorer sees exactly today's inputs.
      getTransfer: db.getProbeTransfer,
      setTransfer: db.setProbeTransfer,
      // Reads the learner's unaided closing answer against the closing problem's
      // rubric, so the report says what the answer did and did not do rather than
      // only a score. Fail-soft: a null read renders exactly today's section.
      buildClosingRead: (args) => transferRead.buildClosingRead({ ...args, callModelWithTool }),
      // Misconception cards (2026-08-17). DARK by default: without
      // MISCONCEPTION_CARDS_ENABLED=true these deps are undefined and
      // runScoringTrigger skips the whole block, so scoring is byte-identical to
      // today. The matcher only ever CHOOSES from the authored catalog — see
      // lib/misconception-catalog.js for why the problems are human-owned.
      ...(isFlagOn('MISCONCEPTION_CARDS_ENABLED') ? {
        buildCards: async (args) => {
          const { gaps, sessionId } = args;
          // materialId decides which catalog applies; a lookup failure degrades to
          // belief-only cards rather than costing the learner their cards entirely.
          let materialId = null;
          try {
            const meta = await db.getSessionMeta(sessionId);
            materialId = (meta && meta.materialId) || null;
          } catch (_) { materialId = null; }
          return misconceptionCards.buildMisconceptionCards({
            gaps,
            materialId,
            callModelWithTool,
            sessionId,
            transcript: args.transcript,
            principleHierarchy: args.principleHierarchy,
            // WHICH of the three declines a "no wrong belief" row was (Taylor,
            // 2026-08-26). DARK: its replay came back 5 of 6 wrong, so the word is
            // collected only when this is deliberately switched on. Off => the report
            // renders exactly what it rendered before the enum existed. See
            // experiments/misconception/replay_decline_reason.js.
            declineReason: isFlagOn('DECLINE_REASON_ENABLED'),
          });
        },
        persistCards: db.persistProbeCards,
      } : {}),
      // Mechanism B — first-session-probe bridge. Fires after a successful score.
      // No-op for standalone probes (projectId=null). Carries the student_report into
      // a project-scoped memory (so session 2's A2 starts the learner at level) and
      // flips the project out of first-session mode. Fully isolated — a failure here
      // never breaks the learner's score (guarded here AND in runScoringTrigger).
      onScored: async (sessionId, extra) => {
        try {
          const meta = await db.getSessionMeta(sessionId);
          if (!meta || !meta.projectId) return;              // standalone probe → nothing to do
          const proj = await db.getProject(meta.userId, meta.projectId);
          if (!proj || proj.stage !== 'first_session') return; // idempotent / not first-session
          const result = await db.getProbeResult(sessionId);   // firewall-safe student read
          // #195 item 7a: fold the probe's term/polish gap classes (passed in-memory
          // from the scorer) into the diagnostic memory as a tagged line, so the
          // Architect's lane rule can route word/wording gaps to the Fluency queue
          // instead of the syllabus. null/absent → today's prose-only memory.
          const memoryText = firstSessionProbe.buildProbeMemoryText(
            result && result.studentReport,
            extra && extra.gapClasses,
          );
          if (memoryText) {
            // Tag the memory with the learner's research consent (governs downstream
            // research reads), same pattern as the probe-exchange persist path.
            let consent = false;
            try {
              const prof = await db.getProfile(meta.userId);
              consent = !!(prof && prof.consentResearch);
            } catch (_) { /* default non-consenting */ }
            await db.recordMemory({
              userId: meta.userId,
              projectId: meta.projectId,
              sessionId,
              memoryText,
              consent,
            });
          }
          // F2: flip out of first-session mode even on a thin probe (memoryText null).
          await db.setProjectStage(meta.projectId, 'normal');
        } catch (err) {
          console.error(`[probe onScored] first-session bridge failed session=${sessionId}:`, err.message);
        }
      },
    };
  }

  // The returned fn never rejects: an error resolves null = "no closing problem, score now".
  // Transfer close (2026-08-17, migration 081). Returns the pose function, or null
  // when the flag is off — callers spread it in, so a disabled flag means the dep
  // does not exist and both close paths behave exactly as they did before.
  //
  // Used by BOTH the finish button and the natural end_probe path; a close that
  // fired on only one of them would collect different evidence depending on how the
  // learner happened to end their scan.
  function makePoseTransfer() {
    if (!isFlagOn('TRANSFER_CLOSE_ENABLED')) return null;
    const pose = transferClose.buildPoseTransfer({
      getSessionMeta: (sessionId) => db.getSessionMeta(sessionId),
      getProbeTransfer: (sessionId) => db.getProbeTransfer(sessionId),
      getProbePayload: (materialId) => db.getProbePayload(materialId),
      setProbeTransfer: (sessionId, row) => db.setProbeTransfer(sessionId, row),
      // The transcript, so the close can tell what the learner has ALREADY been posed
      // (the 2026-09-19 repeat bug: it closed on a seed they had worked and got wrong,
      // announced as one they had not seen). getSession returns null on a read error,
      // which buildPoseTransfer treats as "history unknown" and degrades to the old
      // behaviour rather than costing the learner their close.
      getMessages: async (sessionId) => {
        const session = await db.getSession(sessionId);
        return session && session.messages ? session.messages : null;
      },
    });
    return async (sessionId) => {
      try {
        return await pose(sessionId);
      } catch (err) {
        console.error(`[poseTransfer] session=${sessionId} failed:`, err && err.message);
        return null;
      }
    };
  }

  // One bundle per request. RULE: answer firewall — the Prober's getPayload is sealed (payloadForProber).
  // Assembles handleProbeV2Chat's deps (per-request — the persist closure needs
  // req.user_id for the consent read). Streaming + persistence reuse probe-chat.js;
  // scoring reuses runScoringTrigger via buildProbeScoringDeps.
  function buildProberDeps(req) {
    // #185 item 4 (per-mode analytics): label the persisted exchange by the learner-
    // chosen mode so transcripts are distinguishable ('gapfinder' / 'pretest'), else
    // the base 'prober'. ⚠ These labels REQUIRE migration 056 (widened
    // messages_agent_check) applied to the live DB — writing an un-allowed agent value
    // VIOLATES the CHECK and the row is lost (the messages_agent_check drift class,
    // 033/047). Whitelist-mapped (never raw client input) so only the two known values
    // can reach the column.
    // Effective-mode note (2026-07-27): handleProbeV2Chat now resolves the mode
    // server-side (probe_config.mode wins over client input) and hands it back via
    // persist({probeMode}) / loadProberPrompt(mode). The req.body fallbacks below
    // only cover older callers that don't pass the resolved value.
    // The mapping itself is the session's mode's (transcriptLabel); the engine passes
    // the locked pedagogy into persist() and loadProberPrompt() (CM-04).
    return {
      // recordGenerationFailure reads deps.db.insertGenerationFailure and returns
      // FALSE when it is absent — silently, because it still prints its
      // [GENERATION-FAILURE] console line either way. Without this key the whole
      // #282 instrument was inert on probe-v2, the fall pilot's own path: b4a581a
      // wired the call site in the catch, this builder never handed it a db, and the
      // console line made it look connected. Found by the 2026-08-28 intent-check,
      // pinned by tests/unit/probe-v2-failed-turn.test.js against THIS builder — a
      // source-grep test cannot see a missing dep.
      db,
      // Transfer close (081): the natural end_probe path poses the same closing
      // problem the finish button does. Absent dep when the flag is off.
      ...(makePoseTransfer() ? { poseTransfer: makePoseTransfer() } : {}),
      // READ-ONLY twin of the pose: is a closing problem going to exist for this
      // material? Used to append the closing-problem notice to the Gap-Finder's
      // system prompt so it stops announcing the map. Never writes, so asking the
      // question cannot pose the problem early.
      ...(isFlagOn('TRANSFER_CLOSE_ENABLED') ? {
        // AUDIT (2026-09-19): this asks only whether a closing problem EXISTS for the
        // material, not whether one survives the already-seen filter the poser now
        // applies, so it can answer TRUE while poseTransfer later returns null — the
        // Gap-Finder then appends CLOSING_PROBLEM_NOTICE and tells the learner a
        // closing problem is coming that never arrives.
        //
        // ⚠ THE BLAST RADIUS IS WIDER THAN IT LOOKS. The null case is "every seed
        // excluded AND the opening seed has no extension" — a four-seed material whose
        // seed 0 happens to carry no extensions hits it too, not just single-seed
        // materials. Left open deliberately for now: closing it costs a third DB read
        // (the full transcript) on EVERY turn of every scan. Taylor's call.
        isCloseArmed: async (sessionId) => {
          try {
            const meta = await db.getSessionMeta(sessionId);
            if (!meta || !meta.materialId) return false;
            const existing = await db.getProbeTransfer(sessionId);
            if (existing && existing.learner_answer) return false;   // already answered
            if (existing && existing.problem) return true;
            const row = await db.getProbePayload(meta.materialId);
            return Boolean(transferClose.pickClosingProblem(
              row && row.payload ? row.payload : row, 0, meta.materialId,
            ));
          } catch (_) { return false; }
        },
      } : {}),
      isValidSessionId,
      getSessionMeta: db.getSessionMeta,
      // The Prober's view of the material. A new-shape carve is converted here — without
      // it the Prober saw no principles and no seed problems at all, only depth_target,
      // and invented its own questions (verify test probe-invents-its-own-questions).
      // AUDIT: the Scorer's getPayload (buildProbeScoringDeps) stays RAW on purpose — it
      // reads the full answer key and already scores new carves correctly.
      getPayload: async (materialId) => {
        const r = await db.getProbePayload(materialId);
        return r && probeLegacyView.payloadForProber(r.payload, r.config);
      },
      // #185: the material's prof-set probe-mode config, injected into the mode's
      // context (dark). Fail-soft null on DB miss.
      getProbeConfig: (materialId) => db.getProbeConfig(materialId),
      // Per-principle probe counter (migration 076, feedback 47). Both fail-soft:
      // a broken counter must never cost a learner their scan.
      getProbeState: (sessionId) => db.getProbeState(sessionId),
      saveProbeState: (sessionId, state) => db.saveProbeState(sessionId, state),
      // Per-turn principle tag for the Jev scorer's slicing (migration 115, ruling #178).
      tagTurnPrinciple: (messageId, principleId) => db.tagTurnPrinciple(messageId, principleId),
      // Duplicate-send guard (migration 113, #158): used only when the page sends a turnId.
      claimTurn: (sessionId, turnId) => db.claimProbeTurn(sessionId, turnId),
      releaseTurn: (sessionId, turnId) => db.releaseProbeTurn(sessionId, turnId),
      // AUDIT: the post-turn classifier needs this. Without it _classifyProbeTurn
      // returns null on its FIRST line and the counter never writes — silently,
      // with no log line, which is exactly how it shipped dead through two real
      // sessions (probe_state null in both). Fail-soft is right here; failing
      // soft with no signal was not.
      callModelWithTool,
      // Learner-chosen probe MODE (gapfinder / pretest) selects a Prober variant;
      // sent per /api/chat turn in req.body.probeMode. Falls back to the base Prober
      // (placeholder variants + unknown/absent mode). See resolveProberPrompt.
      // Draft opt-in is read from THIS request's cookie, so a saved Prober/Gap-Finder/
      // Pre-Test draft only runs for the browser that opted in — every learner keeps
      // the published prompt until someone publishes. (Before 2026-08-05 this used the
      // un-gated loadActivePrompt default and shipped drafts to everyone.)
      loadProberPrompt: (mode, pedagogy) => modes.modeFor(pedagogy).loadVariantPrompt(
        mode !== undefined ? mode : (req.body && req.body.probeMode),
        (agent) => loadActivePromptFor(browserOptedIntoDrafts(req), agent),
      ),
      streamModel,
      streamTokens: probeChat.streamWithToolDetection,
      persist: async ({ sessionId, messages, fullResponse, systemPromptChars, probeMode, pedagogy }) => {
        let consent = false;
        try {
          const prof = await db.getProfile(req.user_id);
          consent = !!(prof && prof.consentResearch);
        } catch (_) { /* default non-consenting */ }
        return probeChat.persistProbeExchange({ db }, {
          sessionId, messages, fullResponse, systemPromptChars,
          // Label by the handler-resolved effective mode (config wins); fall back
          // to the raw client value for older callers. Whitelist-mapped either way.
          agent: modes.modeFor(pedagogy).transcriptLabel(probeMode !== undefined ? probeMode : (req.body && req.body.probeMode)),
          // THE NAME (2026-08-27). This was hardcoded `null`, which made the whole
          // probe-v2 path nameless: `tester_name` was NULL on 92 of 99 live sessions
          // and every roster row read 'Anonymous', under a disclosure telling the
          // learner their professor would see their name. lib/probe-chat.js reads
          // req.body.testerName but only reaches the LEGACY probe path; probe-v2 comes
          // through here, so this is the line that had to change.
          //
          // WRITE-ONCE BY CONTRACT: db.js's recordChatExchange fills tester_name only
          // when the column is empty, so the first exchange stores it and no later turn
          // can overwrite it. That is what makes it safe to send on every turn.
          //
          // SANITISED HERE, not trusted from the client: this string is rendered in a
          // professor's roster, so a non-string, a whitespace-only name (which would
          // draw a blank cell and send him hunting for a student who is not missing),
          // or an unbounded one must never reach the column. 60 chars mirrors the
          // input's maxlength. Empty -> null, which reads as "stayed anonymous".
          consent, testerName: normalizeTesterName(req.body && req.body.testerName),
        });
      },
      runScoringTrigger: engine.scoreOnce,
      scoringDeps: buildProbeScoringDeps(req),
      newEndId: () => require('crypto').randomUUID(),
    };
  }

  // Thin db lambdas; a db throw makes the engine fail closed (503, no mint).
  // POST /api/probe/v2/start and GET /api/probe/v2/my-session (the engine's
  // startOrResume / findOwnScan). Lambdas, not captured references, so a test that
  // swaps a db function mid-file is still the one called.
  function buildStartDeps() {
    return {
      getOwnProbeSessionForMaterial: (userId, materialId) => db.getOwnProbeSessionForMaterial(userId, materialId),
      getProbeStartAgreements: (userId) => db.getProbeStartAgreements(userId),
      getProbePayload: (materialId) => db.getProbePayload(materialId),
      mintProbeV2Session: (row) => db.mintProbeV2Session(row),
      // Challenge mode ships dark (#164 item 13): read per start, so flipping the env var
      // on Render takes effect without a code change.
      isChallengeEnabled: () => isFlagOn('CHALLENGE_MODE_ENABLED'),
    };
  }

  // Persisted-ceiling deps only when persistedCeilingOn; re-scores run with drafts OFF.
  // The stranded-scoring sweep's deps (moved verbatim from server.js's boot block on
  // 2026-10-06; the boot timer, its logging and the production-only gate stay there).
  // draftsOptedIn is FALSE for a swept score: buildProbeScoringDeps reads the opt-in
  // cookie off the request and a sweep has none — see the note at the call site.
  function buildSweepDeps({ persistedCeilingOn }) {
    return {
      // The constants are passed DOWN rather than duplicated in SQL — a second copy
      // of the cap would drift the day either is tuned, and drift plausibly.
      claimPersistentRecoverySlot: persistedCeilingOn
        ? (sessionId) => db.claimProbeRecoverySlot(
          sessionId, engine.MAX_RECOVERY_ATTEMPTS, engine.STALE_SCORING_MS,
        )
        : undefined,
      // Taylor's ruling 2026-09-19: a rescue that actually scored returns its slot,
      // so the durable counter accumulates FAILED rescues rather than becoming a
      // lifetime cap. Same flag, so off is still byte-for-byte today.
      resetPersistentRecoverySlot: persistedCeilingOn
        ? (sessionId) => db.resetProbeRecoverySlot(sessionId)
        : undefined,
      listStranded: async () => {
        const snap = await db.getOpsSnapshot();
        return snap && snap.stranded;
      },
      getResult: db.getProbeResult,
      opsThresholdMinutes: db.OPS_STRANDED_MINUTES,
      retriggerScoring: (sessionId, userId) => engine.scoreOnce(
        buildProbeScoringDeps({ headers: {} }),
        { sessionId, userId, endId: require('crypto').randomUUID() },
      ),
    };
  }

  return {
    buildProbeScoringDeps,
    buildProberDeps,
    makePoseTransfer,
    buildStartDeps,
    buildSweepDeps,
  };
}

// Trimmed, ≤ 60 chars; null for a non-string or blank value. Pure.
// The one place a learner-supplied display name is cleaned before it can reach
// `sessions.tester_name` and, from there, a professor's class roster.
// Pinned by tests/unit/probe-tester-name.test.js.
function normalizeTesterName(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, 60) : null;
}

module.exports = { createProbeWiring, normalizeTesterName };
