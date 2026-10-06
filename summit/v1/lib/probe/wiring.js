// ============================================================
// MODULE: probe wiring — SECRET: how the engine's abstract deps map onto real db.js
//   functions, the AI gateway, the prompt registry and the feature flags.
// PUBLIC INTERFACE (what other code may call):
//   createProbeWiring({ db })  — returns the five deps builders below, closed over db
//     .buildProberDeps(req)       — deps for engine.runTurn (one learner turn)
//     .buildProbeScoringDeps(req) — deps for engine.scoreOnce (claim, grade, write)
//     .buildStartDeps()           — deps for engine.startOrResume / findOwnScan
//     .buildSweepDeps({ persistedCeilingOn }) — deps for engine.sweepStrandedScorings
//     .makePoseTransfer()         — the closing-problem poser, or null when the flag is off
//   normalizeTesterName(v)     — clean a learner-typed display name for the roster
// CALLED BY: server.js (once at boot, then per route)   ASKS: db.js (injected),
//   lib/ai-gateway.js, lib/prompt-registry.js, lib/feature-flags.js, lib/probe/engine.js,
//   lib/probe/modes/index.js, probe-chat.js, probe-legacy-view.js, transfer-close.js,
//   transfer-read.js, misconception-cards.js, first-session-probe.js
// RULES IT ENFORCES: X6 drafts only for opted-in viewers (every prompt read here goes
//   through loadActivePromptFor(browserOptedIntoDrafts(req), …); a sweep is never
//   opted in); answer firewall — the Prober's getPayload runs payloadForProber (seals
//   scoring_path[].canonical and leaves[].canonical_text on new-shape carves) while the
//   Scorer's getPayload stays RAW; roster name sanitised once (normalizeTesterName).
// TO CHANGE …:
//   give the engine a new dependency → add the key to the matching build*Deps bundle
//     here (read db.<fn> lazily inside a lambda so test swaps land); engine untouched
//   put a new feature behind a flag → spread `...(isFlagOn('X') ? { dep } : {})` so a
//     flag-off run has no dep at all (the engine treats absent deps as "skip")
//   change which variant the Scorer is told → the mode's scoringVariant, not here
// NOT YET: modeFor(null) — bundles bind the one mode before any material config is read
//   (see the AUDIT below); isCloseArmed can say TRUE when poseTransfer later returns null
//   (AUDIT at isCloseArmed); first-session probes score the intake turns too (AUDIT at
//   getTranscript).
// TESTS THAT PIN IT: tests/contracts/probe-wiring-draft-gating.test.js,
//   tests/unit/probe-v2-failed-turn.test.js, tests/unit/probe-tester-name.test.js,
//   tests/verify/probe-invents-its-own-questions.test.js
// ============================================================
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
// AUDIT: modeFor(null) BELOW. These bundles are built per request before anyone has
// read the material's config, so they bind the registry's mode for "a material with
// no stored config". Today that is the only mode, so it is exact. When a second mode
// lands, scoring must resolve the mode per session (see lib/probe/modes/index.js).
// =====================================================================
'use strict';

const Ajv = require('ajv');
const { callModelWithTool, streamModel } = require('../ai-gateway.js');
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

// CONTRACT createProbeWiring({ db: the db.js module }) -> { buildProbeScoringDeps,
//   buildProberDeps, makePoseTransfer, buildStartDeps, buildSweepDeps }
//   ERRORS: throws synchronously when db is missing (a boot bug, not a runtime one).
//   SIDE EFFECTS: compiles the Scorer's Ajv validator once; nothing else until a builder runs.
//   DON'T: destructure db functions here — read db.<fn> at call time (tests swap them).
function createProbeWiring({ db }) {
  if (!db) throw new Error('createProbeWiring requires the db module');
  const materialMode = modes.modeFor(null);

  // Probe v2 Scorer (emit_reports) validator — the firewall contract (two string
  // fields) compiled from the mode's grade schema. Same Ajv options server.js's
  // _scoringAjv used ({ allErrors: true, strict: false }), so it validates the same.
  const validateEmitReportsFn = new Ajv({ allErrors: true, strict: false }).compile(materialMode.gradeSchema);

  // CONTRACT buildProbeScoringDeps(req: { headers }) -> scoring deps for engine.scoreOnce:
  //   { countExchanges, getPayload, beginScoring, getTranscript, runScorer, getProbeMode,
  //     setIncomplete, markResultsDelayed, persistReports, touchScoringLease, getTransfer,
  //     setTransfer, buildClosingRead, onScored, buildCards?, persistCards? }
  //   PRECONDITIONS: req carries the request's cookie header (the sweep passes
  //     { headers: {} }, which is "not opted in").
  //   PROMISES: getPayload is the RAW payload (full answer key — Scorer only); the
  //     card deps exist only with MISCONCEPTION_CARDS_ENABLED; onScored never throws.
  //   SIDE EFFECTS (when the engine calls them): DB writes listed in engine.scoreOnce;
  //     onScored writes a project memory + flips project stage for a first-session probe.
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
      runScorer: (input) => materialMode.grade(input, {
        callModelWithTool,
        systemPrompt: loadActivePromptFor(draftsOptedIn, 'agent_scorer'),
        validateReports: validateEmitReportsFn,
      }),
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
        return materialMode.scoringVariant(cfg);
      },
      setIncomplete: db.setProbeIncomplete,
      markResultsDelayed: db.markProbeResultsDelayed,
      persistReports: db.persistProbeReports,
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

  // CONTRACT makePoseTransfer() -> null | (sessionId: string) => Promise<{ problem, … } | null>
  //   null when TRANSFER_CLOSE_ENABLED is off. The returned function writes
  //   sessions.probe_transfer (via db.setProbeTransfer) and NEVER rejects — any error
  //   logs and resolves null, which callers read as "no closing problem, score now".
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

  // CONTRACT buildProberDeps(req: { user_id, headers, body: { probeMode?, testerName? } })
  //   -> runTurn deps: { db, poseTransfer?, isCloseArmed?, isValidSessionId, getSessionMeta,
  //      getPayload, getProbeConfig, getProbeState, saveProbeState, callModelWithTool,
  //      loadProberPrompt, streamModel, streamTokens, persist, runScoringTrigger,
  //      scoringDeps, newEndId }
  //   PRECONDITIONS: a live request — build ONE bundle per request (persist reads
  //     req.user_id's research consent; prompts read req's opt-in cookie).
  //   PROMISES: getPayload is answer-SEALED for new-shape carves (payloadForProber);
  //     the transcript label and tester name are whitelisted/sanitised, never raw input.
  //   SIDE EFFECTS (when called): persist writes the learner turn + reply to messages
  //     (and tester_name once); saveProbeState writes sessions.probe_state.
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
    // The mapping itself is the mode's (transcriptLabel); moved verbatim 2026-10-06.
    const labelForMode = materialMode.transcriptLabel;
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
      loadProberPrompt: (mode) => materialMode.loadVariantPrompt(
        mode !== undefined ? mode : (req.body && req.body.probeMode),
        (agent) => loadActivePromptFor(browserOptedIntoDrafts(req), agent),
      ),
      streamModel,
      streamTokens: probeChat.streamWithToolDetection,
      persist: async ({ sessionId, messages, fullResponse, systemPromptChars, probeMode }) => {
        let consent = false;
        try {
          const prof = await db.getProfile(req.user_id);
          consent = !!(prof && prof.consentResearch);
        } catch (_) { /* default non-consenting */ }
        probeChat.persistProbeExchange({ db }, {
          sessionId, messages, fullResponse, systemPromptChars,
          // Label by the handler-resolved effective mode (config wins); fall back
          // to the raw client value for older callers. Whitelist-mapped either way.
          agent: labelForMode(probeMode !== undefined ? probeMode : (req.body && req.body.probeMode)),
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

  // CONTRACT buildStartDeps() -> { getOwnProbeSessionForMaterial, getProbeStartAgreements,
  //   getProbePayload, mintProbeV2Session } — thin lambdas over db.js, no logic.
  //   ERRORS: whatever db throws reaches the engine, which fails CLOSED (503, never a mint).
  // POST /api/probe/v2/start and GET /api/probe/v2/my-session (the engine's
  // startOrResume / findOwnScan). Lambdas, not captured references, so a test that
  // swaps a db function mid-file is still the one called.
  function buildStartDeps() {
    return {
      getOwnProbeSessionForMaterial: (userId, materialId) => db.getOwnProbeSessionForMaterial(userId, materialId),
      getProbeStartAgreements: (userId) => db.getProbeStartAgreements(userId),
      getProbePayload: (materialId) => db.getProbePayload(materialId),
      mintProbeV2Session: (row) => db.mintProbeV2Session(row),
    };
  }

  // CONTRACT buildSweepDeps({ persistedCeilingOn: boolean }) -> deps for
  //   engine.sweepStrandedScorings: { listStranded, getResult, retriggerScoring,
  //   opsThresholdMinutes, claimPersistentRecoverySlot?, resetPersistentRecoverySlot? }
  //   PROMISES: the two persisted-ceiling deps are undefined unless persistedCeilingOn;
  //     retriggerScoring re-scores with drafts OFF (no request, so no opt-in cookie).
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

// CONTRACT normalizeTesterName(v: any) -> string | null
//   Trimmed, cut to 60 chars; null for a non-string or whitespace-only value (null
//   renders as 'Anonymous' on the roster). Pure, never throws.
// The one place a learner-supplied display name is cleaned before it can reach
// `sessions.tester_name` and, from there, a professor's class roster.
// Pinned by tests/unit/probe-tester-name.test.js.
function normalizeTesterName(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, 60) : null;
}

module.exports = { createProbeWiring, normalizeTesterName };
