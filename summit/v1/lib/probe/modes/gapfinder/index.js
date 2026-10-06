// ============================================================
// MODULE: Gap-Finder mode — SECRET: today's probe pedagogy — which variant runs, what
//   the questioner sees (answer-sealed), what its signals mean, how a transcript is
//   graded, and what the student and professor see of the result.
// PUBLIC INTERFACE (what other code may call) — THE MODE INTERFACE, see the list below:
//   name, resolveVariant, loadVariantPrompt, buildSystemPrompt, buildModelMessages,
//   scanStateNote, turnTools, endSignal, guardsSuppliedContent, regenerateNote,
//   detectSuppliedContent, nextScanState, transcriptLabel, scoringVariant, grade,
//   gradeSchema, studentReportView, shapeReportSection, shapeCompletionCounts
// CALLED BY: lib/probe/modes/index.js -> lib/probe/engine.js, lib/probe/wiring.js,
//   server.js (loadVariantPrompt via modeFor(null))   ASKS: ./turn.js, ./grading.js,
//   ./report.js, ./student-view.js, lib/supplied-content.js
// RULES IT ENFORCES: answer firewall — the questioner never gets seed.answer or
//   extensions[].answer (sealProberPayload), Gap-Finder runs also lose the rubric and
//   the seed's "Before …:" tail; scoring_path[].canonical is sealed one step earlier
//   (probe-legacy-view payloadForProber, in wiring); the creator's stored mode beats the
//   browser's; the student view is an allowlist (no prof_report); class report counts
//   people, misconceptions only at ≥5 completers (report.js); #111 pedagogy only — no
//   request/response objects here.
// TO CHANGE …:
//   add a VARIANT (same lifecycle, different prompt) → whitelist it in resolveVariant
//     and scoringVariant, add its prompt key to resolveProberPrompt (turn.js) +
//     VALID_AGENTS, label it in transcriptLabel (needs the messages_agent_check CHECK)
//   change what the questioner sees → buildModelMessages / turn.js sealProberPayload;
//     add a case to tests/contracts/probe-engine-turn.test.js
//   change grading → grading.js (EMIT_REPORTS_TOOL schema + runScorer input)
//   add a new MODE → copy this file's export shape into lib/probe/modes/<name>/index.js
// NOT YET: 'lecture' is accepted by scoringVariant but not by resolveVariant (AUDIT
//   below); no per-mode student screen field (all variants use public/probe.html).
// TESTS THAT PIN IT: tests/contracts/probe-mode-gapfinder.test.js,
//   tests/contracts/probe-engine-turn.test.js, tests/contracts/probe-engine-result.test.js
// ============================================================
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
// CONTRACT resolveVariant(probeConfig: { mode? } | null, clientMode: any)
//   -> 'gapfinder' | 'pretest' | null | clientMode (unvalidated)
//   Pure. Stored mode present -> config decides (invalid -> null = base Prober).
//   No stored mode -> the browser's value passes through AS-IS; it is whitelisted later
//   by resolveProberPrompt and transcriptLabel, never trusted for a file path.
//   DON'T: call with a config you failed to read as if it were "no config" — that is
//   how a failed read hands the choice to the browser (engine NOT YET list).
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
// CONTRACT buildSystemPrompt({ variant, loadPrompt: (variant) => string,
//   isCloseArmed: (() => Promise<boolean>) | null }) -> Promise<string>
//   The variant's prompt, plus CLOSING_PROBLEM_NOTICE when isCloseArmed resolves true.
//   ERRORS: a throwing isCloseArmed counts as false; a throwing loadPrompt REJECTS
//     (e.g. lecture_prompt_missing) and the engine records a failed turn.
//   SIDE EFFECTS: isCloseArmed does DB reads only — it never poses the problem.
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
// CONTRACT buildModelMessages({ variant, payload, probeConfig, messages }) -> Array<{ role, content }>
//   [ { role:'user', content: [config block?, sealed payload block (cache_control),
//     scan_order block?] }, ...messages ]. Pure; never mutates payload.
//   PROMISES: no seed/extension answer ever; Gap-Finder also drops rubrics + the seed's
//     instruction tail and adds <scan_order>; bridge_value always stripped today.
//   DON'T: persist this array or send it to the client — it is model input only.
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
// CONTRACT scanStateNote(probeState: { principle_id, probes, established? } | null)
//   -> { role:'user', content: string } | null   (null when nothing has been counted yet)
function scanStateNote(probeState) {
  const scanStateLine = turn.buildScanStateLine(probeState);
  return scanStateLine ? { role: 'user', content: scanStateLine } : null;
}

// probe_meta is OFF on the questioner (see the AUDIT at the stream call in the
// engine); end_probe is the one signal it may raise.
// CONTRACT turnTools(variant) -> [END_PROBE_TOOL] for every variant today.
//   endSignal (= END_PROBE_TOOL) must stay a NO-ARGUMENT tool, or a truncated call
//   fails the turn instead of ending the scan (ruling #64, engine runTurn).
function turnTools() { return [turn.END_PROBE_TOOL]; }

// detectSupplied: Gap-Finder ONLY. The deep Prober and Pre-Test pressure-test
// a single mandate and legitimately reference the scenario; this gate is
// calibrated on Gap-Finder turns and would misfire there.
// CONTRACT guardsSuppliedContent(variant) -> boolean   (true only for 'gapfinder')
//   regenerateNote(matched: string) -> string · detectSuppliedContent(text) -> matched | null
//   (both delegate to lib/supplied-content.js)
function guardsSuppliedContent(variant) { return variant === 'gapfinder'; }

// ── Update the counter from a classification made AFTER the turn streams ──
// ABSENT or failed classification is treated as the SAME principle, so the
// count RISES and the cap arrives sooner. Never written as {} — that would
// read as a fresh principle and silently restore unlimited probing.
// (Moved verbatim from handleProbeV2Chat's _updateProbeCounter, 2026-10-06; the
// save stays in the engine, which owns sessions.probe_state.)
// CONTRACT nextScanState(deps: { callModelWithTool }, { sessionId, payload, probeState,
//   messages, agentTurn: string }) -> Promise<{ principle_id, probes, established, seen,
//   closedIn, updated_at } | null>
//   The new counter state for the engine to save; null = nothing to assert (first turn
//   with no classification). A classifier failure logs and is merged as "same
//   principle" (count still rises). Rejects only if _mergeProbeState itself throws.
//   SIDE EFFECTS: one Haiku classify call (PROBE_CLASSIFIER_MODEL) — no DB write here.
//   ORDERING: the engine fires this AFTER the reply has streamed, unawaited.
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
  return turn._mergeProbeState(probeState || null, declared, established, validIds);
}

// Mode → Scorer (2026-07-27): the material's creator-chosen probe mode, so
// the Scorer's Gap-Finder "placement, not verdict" framing is told, not
// inferred. Standalone probe.html sessions have no config.mode → null →
// exactly today's behavior. (Moved verbatim from server.js buildProbeScoringDeps.)
// CONTRACT scoringVariant(probeConfig | null) -> 'gapfinder' | 'pretest' | 'lecture' | null
//   Pure. Note runScorer (grading.js) only labels gapfinder/pretest; 'lecture' reaches
//   it and injects nothing (verify that is intended).
function scoringVariant(probeConfig) {
  const m = probeConfig && probeConfig.mode;
  // 'lecture' joins the whitelist so the Scorer is TOLD the mode rather than
  // inferring it — a lecture probe's report is an outline, not a placement map.
  return m === 'gapfinder' || m === 'pretest' || m === 'lecture' ? m : null;
}

module.exports = {
  name: 'gapfinder',
  // build this turn's model input
  resolveVariant,
  loadVariantPrompt: turn.resolveProberPrompt,
  buildSystemPrompt,
  buildModelMessages,
  scanStateNote,
  // the model's signals
  turnTools,
  endSignal: turn.END_PROBE_TOOL,
  guardsSuppliedContent,
  regenerateNote: (matched) => suppliedContent.regenerateNote(matched),
  detectSuppliedContent: (text) => suppliedContent.detect(text),
  nextScanState,
  transcriptLabel: turn.transcriptLabel,
  // grading
  scoringVariant,
  grade: grading.runScorer,
  gradeSchema: grading.EMIT_REPORTS_TOOL.input_schema,
  // what the student and the professor see
  studentReportView: view.studentReportView,
  shapeReportSection: report.shapeProfReport,
  shapeCompletionCounts: report.shapeCompletionCounts,
};
