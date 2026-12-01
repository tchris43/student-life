// ==== Gap-Finder mode — today's probe pedagogy, behind the mode interface the engine calls ====
// PUBLIC API (every mode exports this shape)
//   turn:   parseInput, takeTurn, loadVariantPrompt, transcriptLabel
//   grade:  scoringVariant, grade, gradeSchema
//   report: studentReportView, shapeReportSection, shapeCompletionCounts
// USED BY: lib/probe/modes/index.js (→ engine, wiring), server.js via modeFor('gapfinder')
// TO CHANGE: what the questioner sees → buildModelMessages / turn.js. Grading → grading.js.
//   New variant → resolveVariant + scoringVariant + turn.js resolveProberPrompt + VALID_AGENTS.
// ====
// =====================================================================
// lib/probe/modes/gapfinder/index.js — THE GAP-FINDER MODE: today's probe pedagogy.
// =====================================================================
//
// IN ONE LINE: everything a probe TEACHES or MEASURES differently lives in a mode;
// the probe engine (lib/probe/engine.js) owns only the lifecycle and asks the mode
// these questions. Design B, rulings ledger #111/#115.
//
// THE MODE INTERFACE — what the engine asks, in the engine's words:
//
//   parseInput(body) -> { input: { editor, signal } } | { error }
//       "what does this turn's body say beyond the chat?" Called by the engine
//       BEFORE the stream opens, so an error is a 400 (CM-06b, ruling #150).
//
//   takeTurn(doors, { sessionId, requestedVariant, input, history, state, material, out })
//       -> { reply, ended, variant, promptChars, nextState() }
//       "run this learner's turn": everything below down to nextScanState is now
//       PRIVATE to this file and called only by takeTurn (CM-06a, ruling #146).
//
//   resolveVariant(probeConfig, clientMode)   which variant runs this turn
//       -> 'gapfinder' | 'pretest' | 'lecture' | null (base Prober) | client value
//   buildSystemPrompt({ variant, loadPrompt, isCloseArmed }) -> Promise<string>
//       "build this turn's model input" part 1: the prompt, plus the closing-problem
//       notice when one is armed
//   buildModelMessages({ variant, payload, probeConfig, messages }) -> messages
//       part 2: the answer-SEALED material + the learner's transcript
//   scanStateNote(probeState) -> { role, content } | null
//       part 3: the per-principle counter line for this turn
//   turnTools(variant) -> tools[]            the signals the model may raise
//   endSignal                                the tool that means "the scan is over"
//   guardsSuppliedContent(variant) -> bool   run the anti-leading guard this turn?
//   regenerateNote(matched) / detectSuppliedContent(text)   that guard's words
//   nextScanState(deps, { sessionId, payload, probeState, messages, agentTurn })
//       -> Promise<state|null>   "given the model's signals, what is covered now?"
//   transcriptLabel(variant) -> string       the transcript's `agent` label
//   scoringVariant(probeConfig) -> string|null   which variant the Scorer is TOLD
//   grade(input, scorerDeps) -> reports      "grade this transcript into reports"
//   gradeSchema                              the shape grade() must return (Ajv)
//   studentReportView(result) -> fields      "what the student sees of a report"
//   shapeReportSection(...) / shapeCompletionCounts(...)   the professor report
//
// WHAT IS NOT A MODE QUESTION (the engine's): who may start or resume, the terms +
// consent gate, the locked disclosure, the turn's gates and SSE framing, persisting
// the turn, scoring exactly once, recovery of a stranded score, and who may read a
// result. A mode never sees a request or a response object.
//
// THE STUDENT'S SCREEN. Every variant of this mode renders on public/probe.html
// today. A mode that needs its own student-facing screen (Taylor's rule 8) adds the
// page and declares it here; the engine's start answer would then carry it. Not built
// yet because no second screen exists — an unused field here would read as live.
//
// AUDIT: VARIANTS, NOT MODES. Prober / Gap-Finder / Pre-Test / lecture share one
// lifecycle, one Scorer, one report and one screen, and differ only in prompt and in
// which sealing flags apply — so they are variants INSIDE this mode, chosen by
// resolveVariant. A pedagogy that changes the lifecycle is a new mode, not a variant.
// =====================================================================
'use strict';

const turn = require('./turn.js');
const grading = require('./grading.js');
const report = require('./report.js');
const view = require('./student-view.js');
const suppliedContent = require('../../../supplied-content.js');
// Ruling #64: may a truncated tool call still move session state? Only a no-argument one.
const { takesNoArguments } = require('../../../model-stream.js');

// Mode resolution (Taylor 2026-07-27, project-creation mode pick): the
// creator-chosen mode stored in probe_config.mode is AUTHORITATIVE — the
// embedded project probe (index.html) never sends probeMode, and a client
// value must not override the creator's ruling. So when the material CARRIES
// a mode, config decides: a valid value selects the variant, and a corrupted/
// invalid one degrades to the NEUTRAL base Prober (null) — NOT back to the
// client, which would let a bad config hand control to untrusted input. Only
// a material with NO stored mode (standalone probe.html, pre-2026-07-27
// materials) falls back to the client-sent probeMode.
// (Moved verbatim from handleProbeV2Chat, 2026-10-06.)
// AUDIT: 'lecture' is NOT in the config whitelist here (a stored lecture mode runs
// the base Prober) while scoringVariant below DOES accept it. That asymmetry is
// today's behavior, carried unchanged by the move — flagged, not fixed.
// Stored mode wins (invalid → null = base Prober); none stored → the browser's value, whitelisted later.
function resolveVariant(probeConfig, clientMode) {
  const hasConfigMode = !!(probeConfig && probeConfig.mode != null);
  const configMode = (probeConfig && (probeConfig.mode === 'gapfinder' || probeConfig.mode === 'pretest'))
    ? probeConfig.mode : null;
  return hasConfigMode ? configMode : clientMode;
}

// CLOSING-PROBLEM NOTICE (2026-08-17). The Gap-Finder ends its scan by
// announcing that it is assembling the map — correctly, because nothing tells
// it otherwise. When a transfer close is armed there IS a step between its last
// turn and any report, and the announcement reads as a false ending: Taylor,
// twice, "it said it was going to put together my map and then gave me the
// problem."
//
// PRECONDITION-BOUND, injected at runtime, never written into the prompt file:
// a material with no closing problem never sees this line and behaves exactly as
// today. Same shape as the depth cap at agent_gapfinder.md:34, which is the one
// form of rule that has actually held in both live runs — not more prose asking
// the model to be careful.
// (Moved verbatim from handleProbeV2Chat, 2026-10-06. isCloseArmed is the engine's
// read-only "will a closing problem be posed?" bound to this session.)
// The variant prompt (+ closing-problem notice if armed). A throwing loadPrompt rejects.
async function buildSystemPrompt({ variant, loadPrompt, isCloseArmed }) {
  let systemPrompt = loadPrompt(variant);
  if (isCloseArmed) {
    let armed = false;
    try { armed = await isCloseArmed(); } catch (_) { armed = false; }
    if (armed) systemPrompt += `

${turn.CLOSING_PROBLEM_NOTICE}`;
  }
  return systemPrompt;
}

// FIREWALL: payload prepended to the MODEL messages only (moved verbatim from
// handleProbeV2Chat, 2026-10-06).
// RULE: answer firewall — the questioner's input is always sealed. Model input only; never persist it.
function buildModelMessages({ variant, payload, probeConfig, messages }) {
  // #185: keep the Gap-Finder bridge premise ONLY for a process-focused run;
  // strip it for Pre-Test / base Prober / exact-answer Gap-Finder (secure default).
  const keepBridge = turn._shouldKeepBridgeValue(variant, probeConfig);
  // The Gap-Finder PLACES; it does not pressure-test depth, which is what the
  // rubric exists to steer. The deep Prober and Pre-Test keep it.
  const stripRubric = variant === 'gapfinder';
  // GAP-FINDER ONLY, same scoping as stripRubric above (agent_feedback 60).
  // The Gap-Finder POSES the seed, so a "Before coding: identify the pattern"
  // tail inside it becomes the opening question and scores the learner on a
  // blank. The deep Prober and Pre-Test work the seed rather than reading it
  // out as an opener, and Pre-Test in particular may legitimately want "state
  // the complexity" — so they keep the seed whole. Measured 6/6 -> 0/6 on the
  // tree case (agent_fix_attempts 60/4); three attempts to fix it with an
  // instruction instead all failed (60/1-3).
  const stripSeedTail = variant === 'gapfinder';
  // GAP-FINDER ONLY (see the block's note in buildProberMessages).
  const withScanOrder = variant === 'gapfinder';
  return turn.buildProberMessages(payload, messages, probeConfig, keepBridge, stripRubric, stripSeedTail, withScanOrder);
}

// ── Probe counter (feedback 47, migration 076) ────────────────────────
// The model cannot reliably count its own questions across a 90-message
// transcript — that is bookkeeping, not judgment. So the runtime counts and
// TELLS it. This turn only informs; it does not force a close (Taylor ruled
// 2026-08-12 that forcing is a separate, separately-measured step).
// AUDIT: appended as a transient operator message. It is NOT persisted and
// NOT part of the cached prefix, so it never pollutes the transcript the
// Scorer reads or the learner can resume.
// → { role:'user', content } or null before anything is counted.
function scanStateNote(probeState) {
  const scanStateLine = turn.buildScanStateLine(probeState);
  return scanStateLine ? { role: 'user', content: scanStateLine } : null;
}

// probe_meta is OFF on the questioner (see the AUDIT at the stream call in the
// engine); end_probe is the one signal it may raise.
// endSignal must stay a NO-ARGUMENT tool, or a truncated call fails the turn (#64).
function turnTools() { return [turn.END_PROBE_TOOL]; }

// detectSupplied: Gap-Finder ONLY. The deep Prober and Pre-Test pressure-test
// a single mandate and legitimately reference the scenario; this gate is
// calibrated on Gap-Finder turns and would misfire there.
// true only for 'gapfinder'; the two below delegate to lib/supplied-content.js.
function guardsSuppliedContent(variant) { return variant === 'gapfinder'; }

// ── Update the counter from a classification made AFTER the turn streams ──
// ABSENT or failed classification is treated as the SAME principle, so the
// count RISES and the cap arrives sooner. Never written as {} — that would
// read as a fresh principle and silently restore unlimited probing.
// (Moved verbatim from handleProbeV2Chat's _updateProbeCounter, 2026-10-06; the
// save stays in the engine, which owns sessions.probe_state.)
// → next counter state (null = nothing to assert); one Haiku call, no DB write. Engine fires it unawaited.
async function nextScanState(deps, { sessionId, payload, probeState, messages, agentTurn }) {
  let declared = null;
  let established = [];
  try {
    const principleList = (payload && Array.isArray(payload.principle_hierarchy)
      // AUDIT: the field is `label` — see DECOMPOSE_TOOL's schema. It was read
      // as `name || principle`, neither of which exists, so every principle
      // went to the classifier as a bare id with a blank description and it
      // answered <UNKNOWN> every turn. Because that string is STABLE, the
      // counter then read it as one endless principle: probes climbed
      // monotonically and the agent would have been told "you are AT the cap,
      // move on" from turn three to the end of the session.
      ? payload.principle_hierarchy.map((p) => `${p.id}: ${p.label || p.name || p.principle || ''}`).join(turn.EOL_LIST)
      : '');
    const learnerTurn = (messages && messages.length) ? messages[messages.length - 1].content : '';
    const meta = await turn._classifyProbeTurn(deps, { sessionId, principleList, learnerTurn, agentTurn });
    declared = meta && typeof meta.principle_id === 'string' ? meta.principle_id : null;
    established = meta && Array.isArray(meta.established) ? meta.established : [];
  } catch (err) {
    console.error(`[probe-v2] probe classify failed ${sessionId}: ${err.message}`);
  }
  const validIds = (payload && Array.isArray(payload.principle_hierarchy))
    ? payload.principle_hierarchy.map((p) => p && p.id).filter(Boolean)
    : [];
  const next = turn._mergeProbeState(probeState || null, declared, established, validIds);
  // turn_principle_id (#378, ruling #178): the principle the classifier ACTUALLY named
  // for this turn, or null. NOT next.principle_id — that carries the previous
  // principle forward when classification fails, which is right for the probe
  // counter and wrong for scoring: the turn where a guess is needed is the turn the
  // Prober changed topic. The engine tags the transcript with this and strips it
  // before saving probe_state, so the saved shape does not change.
  const named = declared && (!validIds.length || validIds.includes(declared)) ? declared : null;
  return next ? { ...next, turn_principle_id: named } : next;
}

// Mode → Scorer (2026-07-27): the material's creator-chosen probe mode, so
// the Scorer's Gap-Finder "placement, not verdict" framing is told, not
// inferred. Standalone probe.html sessions have no config.mode → null →
// exactly today's behavior. (Moved verbatim from server.js buildProbeScoringDeps.)
// Pure. Note runScorer labels only gapfinder/pretest, so 'lecture' injects nothing there.
function scoringVariant(probeConfig) {
  const m = probeConfig && probeConfig.mode;
  // 'lecture' joins the whitelist so the Scorer is TOLD the mode rather than
  // inferring it — a lecture probe's report is an outline, not a placement map.
  return m === 'gapfinder' || m === 'pretest' || m === 'lecture' ? m : null;
}

// ── ONE LEARNER TURN (CM-06a, ruling #146) ─────────────────────────────
// Moved from the engine's runTurn, 2026-10-26, as a pure move: same order of
// reads, same model calls, same retries. The engine now only gates, persists,
// records failures and ends the scan.
// parseInput: the turn input this mode accepts from a /api/chat body, or why not.
// Hides which body fields the mode reads; the engine only turns `error` into a 400.
// Gap-Finder has no editor and no buttons of its own, so it accepts both and its
// turn ignores them: a page that starts sending them does not move its output.
// → { input: { editor: string|null, signal: string|null } }
//   | { error: 'invalid_editor' | 'unknown_signal' }
// AUDIT: 'end' is the ENGINE's word (ruling #151), accepted here so every mode
// shares it. The engine does not act on it yet; until it does, a press of End
// sent this way runs an ordinary turn. The finish route still ends the scan.
const TURN_SIGNALS = Object.freeze(['end']);
function parseInput(body) {
  const { editor = null, signal = null } = body || {};
  if (editor !== null && typeof editor !== 'string') return { error: 'invalid_editor' };
  if (signal !== null && !TURN_SIGNALS.includes(signal)) return { error: 'unknown_signal' };
  return { input: { editor, signal } };
}

// takeTurn: run one turn and report how the scan ended. Hides the variant, the
// prompt, sealing, tools, the end signal and both retries.
// → { reply, ended: 'none'|'clean'|'cut', variant, promptChars, nextState() }.
//   A throw carries err.turnInfo = { variant, promptChars } for the failure row.
async function takeTurn(doors, { sessionId, requestedVariant, history, state, material, out, suppliedGate }) {
  const { payload, probeConfig } = material;
  let variant = null;
  let systemPrompt = null;
  try {
    variant = resolveVariant(probeConfig, requestedVariant);
    systemPrompt = await buildSystemPrompt({ variant, loadPrompt: doors.loadPrompt, isCloseArmed: doors.isCloseArmed });
    // DEFENSIVE: drop any empty-content turn the CLIENT sends. Anthropic rejects
    // an empty assistant message, and the client holds its own in-memory copy of
    // the transcript — so one blank response poisons that tab until it reloads,
    // and clearing the DB row does not fix it. Session probe-v2-aff5e753 died this
    // way. Filtering here means a bad turn can never brick a conversation again,
    // whatever produced it.
    // AUDIT: this silently drops turns. That is right for EMPTY content (nothing
    // is lost) and would be wrong for anything else — do not widen this filter.
    const cleanMessages = (history || []).filter((m) => {
      if (typeof m.content === 'string') return m.content.trim().length > 0;
      return Array.isArray(m.content) ? m.content.length > 0 : !!m.content;
    });
    if (cleanMessages.length !== (history || []).length) {
      console.warn(`[probe-v2] dropped ${(history || []).length - cleanMessages.length} empty turn(s) from the client transcript for ${sessionId}`);
    }
    const modelMessages = buildModelMessages({ variant, payload, probeConfig, messages: cleanMessages });
    const note = scanStateNote(state);
    if (note) modelMessages.push(note);

    const proberStartedAt = Date.now();
    // streamModel resolves to a model-stream TURN (lib/model-stream.js) — Summit's own
    // events, never the SDK object — drained by streamTokens below.
    const firstTurn = await doors.streamModel(systemPrompt, modelMessages, {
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
      tools: turnTools(variant),
      max_tokens: 2048,
    });

    // Cost/latency capture (migration 066). streamTokens IS probe-chat's
    // streamWithToolDetection, wired in from server.js — so it takes the same
    // optional usageMeta. Without this the Prober's conversational turns (every
    // turn of a probe session) record nothing while runScorer DOES, which
    // would make per-session probe cost look instrumented while showing only
    // the scoring call.
    let result = await doors.streamTokens(firstTurn, out, turn.END_PROBE_TOOL.name, {
      endpoint: 'probe-prober',
      sessionId,
      startedAt: proberStartedAt,
    }, (variant === 'gapfinder' && typeof suppliedGate === 'function' && suppliedGate({ history: cleanMessages, material })) || guardsSuppliedContent(variant));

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
        { role: 'user', content: suppliedContent.regenerateNote(result.suppliedTurn.matched) },
      ]);
      const retryTurn = await doors.streamModel(systemPrompt, retryMessages, { tools: turnTools(variant), max_tokens: 2048 });
      const retried = await doors.streamTokens(retryTurn, out, turn.END_PROBE_TOOL.name, {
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
      const stillSupplied = suppliedContent.detect(retried.fullResponse);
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
    // AUDIT: this retry is not Gap-Finder teaching; every mode needs it. A second
    // mode copies it or it moves to a shared helper (CM-06a red flag).
    if (!String(result.fullResponse || '').trim() && !result.toolDetected) {
      console.warn(`[probe-v2] empty prober turn for ${sessionId} — retrying without probe_meta`);
      const retryTurn = await doors.streamModel(systemPrompt, modelMessages, { tools: turnTools(variant), max_tokens: 2048 });
      result = await doors.streamTokens(retryTurn, out, turn.END_PROBE_TOOL.name, {
        endpoint: 'probe-prober-retry',
        sessionId,
        startedAt: Date.now(),
      });
    }

    // RULING #64 (2026-09-27, refines #57): a TRUNCATED end_probe (cut off, or its JSON
    // did not parse) may still end the scan ONLY because end_probe takes no arguments —
    // it is a pure signal. Decided from its schema, not its name: if end_probe ever
    // gains a required field, a truncated call is 'cut' and the engine fails the turn
    // visibly instead of triggering scoring.
    let ended = 'none';
    if (result.toolDetected) {
      ended = (result.toolInputParsed === null && !takesNoArguments(turn.END_PROBE_TOOL.input_schema)) ? 'cut' : 'clean';
    }
    const agentTurn = result.fullResponse;
    return {
      reply: result,
      ended,
      variant,
      promptChars: systemPrompt.length,
      // Called by the engine AFTER it persists, never awaited by the turn.
      nextState: () => nextScanState(doors, { sessionId, payload, probeState: state, messages: history, agentTurn }),
    };
  } catch (err) {
    if (err && typeof err === 'object') err.turnInfo = { variant, promptChars: systemPrompt ? systemPrompt.length : null };
    throw err;
  }
}

module.exports = {
  name: 'gapfinder',
  // one learner turn
  parseInput,
  takeTurn,
  loadVariantPrompt: turn.resolveProberPrompt,
  transcriptLabel: turn.transcriptLabel,
  // grading
  scoringVariant,
  grade: grading.runScorer,
  gradeSchema: grading.EMIT_REPORTS_TOOL.input_schema,
  // what the student and the professor see
  studentReportView: view.studentReportView,
  shapeReportSection: report.shapeProfReport,
  shapeCompletionCounts: report.shapeCompletionCounts,
  // tests only (#378): the post-turn state, including the per-turn principle tag
  _nextScanState: nextScanState,
};
