// =============================================================================
// curriculum-designer.js — the "Design Curriculum" step (Master Builder Phase 1).
//
// Spec:  notes/specs/curriculum_designer_spec.md
// Plan:  notes/plans/curriculum_designer_plan.md
//
// A project's curriculum is authored deliberately BEFORE any teaching, in a
// dedicated design session (a `sessions` row with phase='design'), instead of
// being built silently as a side effect of teaching session 1. This kills the
// curriculum "wander" and gives the project a bounded, completable arc.
//
// Modeled directly on lib/probe-chat.js: phase-based routing from /api/chat, a
// streaming turn, a tool the model calls when it's ready to propose. All
// persistence flows through db.js helpers (no direct Supabase). The DRAFT
// curriculum lives on the design session's `sessions.gameplan`; on approval
// (POST /api/projects/:id/curriculum/approve in server.js) it is promoted to
// `projects.master_gameplan`.
//
// ISOLATION: reached from /api/chat ONLY when CURRICULUM_DESIGNER_ENABLED is on
// (server.js gates the entry). Flag off → this file is never entered and the
// existing null-master A1→A2 path is unchanged.
//
// PHASE-1 SHORTCUT (don't let it ossify): one handler runs both the Intake
// elicitation and the Architect `propose_curriculum` emission against a single
// placeholder prompt (agent_master_architect.md). Scott's #89 prompts may split
// this into two model calls — the prompt swap is where that split lands.
// =============================================================================

'use strict';

// Cost/latency capture only (migration 066). Required directly rather than
// injected via deps because it is fire-and-forget telemetry with no bearing on
// design behavior — and because deps-injecting it would mean every existing
// caller and test had to supply a stub just to keep the Architect's cost
// visible, which is how it stayed invisible in the first place.
const tokenUsage = require('../token-usage.js');

const path = require('path');
const fs = require('fs');
const firstSessionProbe = require('./first-session-probe.js');
const { planChunks } = require('./source-truncate.js');

// Phases carried by a design-session row. Any of these routes to
// handleDesignChat (server.js dispatch, DESIGN_PHASES membership), regardless of
// profile state. The two-call split (Master Builder Phase 1):
//   'design'            → Master-Intake  (elicits; calls intake_complete)
//   'design_architect'  → Master-Architect (proposes the curriculum)
// The design session mints in 'design'; on intake_complete it flips to
// 'design_architect' (migration 043 widened the CHECK). One sessions row spans
// both stages → unified transcript + free resume.
const DESIGN_PHASE = 'design';                        // intake (mint + backward name)
const DESIGN_ARCHITECT_PHASE = 'design_architect';    // architect
const DESIGN_PHASES = new Set([DESIGN_PHASE, DESIGN_ARCHITECT_PHASE]);
// AUDIT: any phase gate on a design session MUST use DESIGN_PHASES.has(phase),
//        NOT `phase === 'design'` exact-match — else it misses architect-stage
//        sessions (e.g. the approve endpoint). Fixed at server.js approve gate.

// Tool names. The Intake calls intake_complete (a bare one-way-door signal — it
// carries NO args; the six-field summary rides as its final assistant TEXT in the
// shared transcript). The Architect calls propose_curriculum; its input_schema
// (= schemas/master_gameplan.json) is passed via deps so there's one source of truth.
// The untaught-status set is required DIRECTLY rather than injected like the schema
// validators: it is a frozen constant, not a behavior a caller could reasonably swap,
// and the last time this list was duplicated instead of shared it drifted (#315).
const { UNTAUGHT_MARKS } = require('./master-gameplan-schema.js');

const INTAKE_COMPLETE_TOOL_NAME = 'intake_complete';
const PROPOSE_CURRICULUM_TOOL_NAME = 'propose_curriculum';
// Decompose-split (todo #158, dark behind deps.decomposeSplitEnabled). The Architect
// stage runs this FIRST when there's source and none is stored yet: a forced-tool turn
// that emits ONLY the teaching prose, stored to projects.master_decomposed_source. The
// subsequent propose_curriculum turn then omits the prose (no-prose schema), so a big
// source can't truncate the proposal. Flag off → this tool is never built.
const DECOMPOSE_SOURCE_TOOL_NAME = 'decompose_source';
const DECOMPOSE_SOURCE_TOOL = {
  name: DECOMPOSE_SOURCE_TOOL_NAME,
  description:
    'Emit the decomposed teaching material for this source: the facts, terms, worked '
    + 'examples, and analogies a tutor teaches from, organized passage-by-passage / '
    + 'section-by-section. This is the ONLY output of this turn — do NOT propose the '
    + 'curriculum here; that comes next.',
  input_schema: {
    type: 'object',
    properties: { decomposed_source_material: { type: 'string' } },
    required: ['decomposed_source_material'],
    additionalProperties: false,
  },
};

// -----------------------------------------------------------------------------
// Re-decompose cost-loop backstop (#187 flip prerequisite).
// -----------------------------------------------------------------------------
// The PRIMARY fix for the cost loop is the read-error-vs-absent distinction at the
// decompose gate (a read error no longer re-decomposes). This cap is a
// belt-and-suspenders bound on forced-32k Opus decompose calls, should any
// UNFORESEEN cause keep re-entering decomposeMode: it counts consecutive forced
// decomposes per project+session (see redecomposeKey) within a rolling window and
// refuses (loud proposal_error, no model call) once the cap is exceeded. Keying on
// project+session catches the single-session auto-fire loop while keeping two
// concurrent sessions on one project from false-tripping each other. It RESETS the
// moment a propose turn
// confirms the prose is stored (the loop is broken), so a healthy decompose→propose
// flow clears it after one decompose; a genuine re-upload minutes later is past the
// window and allowed.
// AUDIT: in-memory ⇒ per-process. On a multi-instance deploy each instance caps its
//        own share; a loop bouncing across instances is bounded per-instance, not
//        globally. Acceptable for a dark-shipped backstop sitting on top of the
//        already-root-fixed read-error loop — promote to a persisted counter only if
//        prod ever shows a genuine cross-instance loop.
const _redecomposeGuard = new Map(); // projectId -> { count, firstAt }
const REDECOMPOSE_CAP = 3;           // max consecutive forced decomposes per window
const REDECOMPOSE_WINDOW_MS = 60000; // rolling window; re-upload after this is allowed
function tickRedecompose(key) {
  if (!key) return { capped: false };
  const now = Date.now();
  const g = _redecomposeGuard.get(key);
  if (!g || now - g.firstAt > REDECOMPOSE_WINDOW_MS) {
    _redecomposeGuard.set(key, { count: 1, firstAt: now });
    return { capped: false };
  }
  g.count += 1;
  return { capped: g.count > REDECOMPOSE_CAP };
}
// Reset by PREFIX. The map-reduce flow keys per chunk (`<project>:<session>:c2`,
// `...:reconcile`), so there is no single key to delete — a stale chunk counter
// left behind would silently shrink that chunk's retry budget on the next run.
// Deleting the exact key too keeps the pre-map-reduce callers working unchanged.
function resetRedecompose(key) {
  if (!key) return;
  _redecomposeGuard.delete(key);
  const prefix = `${key}:`;
  for (const k of _redecomposeGuard.keys()) {
    if (k.startsWith(prefix)) _redecomposeGuard.delete(k);
  }
}

// MAP-REDUCE reconcile instruction (piece 5, Taylor ruled 2026-07-29).
// Appended to the Decomposer prompt on the FINAL turn of a multi-chunk run. The
// chunks were decomposed independently, so three things can only be fixed here:
// duplicate units for one idea, dependencies that cross a chunk boundary, and
// prose that needs to read as one document rather than N stapled ones.
// AUDIT: it must NOT invite re-decomposition. Re-deriving units from scratch here
// would put the whole corpus back in one tool call — the exact overflow the chunked
// flow removes — and the reconcile turn does not even receive the raw source.
const RECONCILE_INSTRUCTION = `

# ============================================================
# RECONCILE PASS — you are stitching, not decomposing
# ============================================================

This source was too large to decompose in one pass, so it was decomposed in
chunks. You are now on the FINAL pass. You do NOT have the raw source and you do
NOT need it. Your input is \`already_decomposed_units\` — every unit produced
across all chunks, in order — plus the chunk labels.

Do exactly three things:

1. **Merge duplicates.** Two chunks may have minted separate units for the same
   idea (a motif that spans chapters). Keep ONE unit, keep the richer
   canonical_branch and the union of the leaves, and repoint every depends_on
   that referenced the dropped unit_id at the surviving one.

2. **Fill cross-chunk dependencies.** A unit in a later chunk often rests on one
   from an earlier chunk that the chunk-time pass could not see in full. Add
   those depends_on edges now. Never create a cycle; never make a unit depend on
   one that comes after it.

3. **Emit the whole, merged decomposition** through the same tool. Every unit
   that survives must appear — this output REPLACES the per-chunk work.

Do NOT invent new units, do NOT drop a unit because it looks minor (a unit is
dropped only by being merged into another), and do NOT re-derive the
decomposition from scratch. For \`decomposed_source_material\`, emit the linking
prose that makes the chunks read as one body of teaching material — the
per-chunk prose is already stored and will be joined with yours.`;

// Bare signal tool — empty schema on purpose (transport = transcript, not args).
const INTAKE_COMPLETE_TOOL = {
  name: INTAKE_COMPLETE_TOOL_NAME,
  description:
    'Call this ONLY when the six-field intake summary has been delivered and '
    + 'elicitation is complete. It hands the learner to the Master-Architect and '
    + 'is a one-way door — never call it in the same turn as a question.',
  input_schema: { type: 'object', properties: {}, additionalProperties: false },
};

// -----------------------------------------------------------------------------
// SSE helpers (same protocol as probe-chat.js / index.html reader)
// -----------------------------------------------------------------------------
function writeSse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}
function openSse(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
}

// -----------------------------------------------------------------------------
// loadPrompt — read a prompt file from prompts/ (basic; no admin-draft override
// in Phase 1 — Scott iterates via #89 then we wire the draft store like A2).
// -----------------------------------------------------------------------------
function loadPrompt(filename) {
  return fs.readFileSync(path.join(__dirname, '..', 'prompts', filename), 'utf8');
}

// -----------------------------------------------------------------------------
// classifyDesignTurn — PURE decision after a design turn's stream completes.
//
// Given what the model produced (did it call propose_curriculum, and with what
// input) and the master validator, decide what the turn did:
//   - 'proposal_ready'   : a VALID curriculum was proposed → persist as draft.
//   - 'proposal_invalid' : a curriculum was proposed but fails validation →
//                          do NOT persist; surface errors so the conversation
//                          can refine it (and approve stays blocked, F1/F3).
//   - 'elicit'           : no tool call — the designer is still gathering
//                          (goal / mastery / #sessions / depth) or asking for
//                          more detail (F4). Nothing to persist.
//   - 'proposal_error'   : the turn was CUT OFF or the tool JSON was unparseable
//                          (reason 'truncated' | 'unparsed'). LOUD-truncation
//                          guard (todo #158): a proposal that hit the output cap
//                          truncates mid-JSON → no content_block_stop → parse
//                          never runs. WITHOUT this guard that turn fell through
//                          to 'elicit' and the Architect looked like it was "still
//                          chatting" forever (the plan was built in-model, narrated
//                          as prose, never emitted as an approvable proposal).
//                          Repro: Scott session c884ff18 (Isaiah 33–35, big source).
//
//                          Repro: Scott session c884ff18 (Isaiah 33–35, big source).
//                          reason 'empty_turn' (2026-08-03) is the OTHER half of the
//                          same dead-stop: the turn ended NORMALLY (end_turn, well
//                          under the cap) but produced zero learner-visible text and
//                          no tool call. Live: 6a6f387d — the Architect narrated the
//                          full arc, the learner replied "looks good", and the next
//                          turn came back with 0 chars. Fell through to 'elicit' →
//                          nothing persisted, no Approve card, no error, forever.
//                          OPT-IN via opts.emptyTurnCheck — see the AUDIT below.
//
// Pure + exported so the branch logic is unit-tested without streaming.
// -----------------------------------------------------------------------------

// A design turn's persona header is its own leading bracketed line, e.g.
// "[Master — Architect — July 17 — Approval]". A turn that is ONLY that header is
// as empty as a zero-char one — c884ff18 and dc64b0c7 each produced a 41-char
// header-only turn and dead-stopped until the learner happened to nudge again.
// AUDIT: strips at most ONE leading bracketed line on purpose. Stripping greedily
//        would eat a real body that opens with a bracketed aside and turn a genuine
//        elicit into a false failure.
const LEADING_HEADER_LINE = /^\s*\[[^\]\n]*\]\s*/;
function isEffectivelyEmptyTurn(text) {
  if (typeof text !== 'string') return true;
  return text.replace(LEADING_HEADER_LINE, '').trim().length === 0;
}

// -----------------------------------------------------------------------------
// legalUnitsForRepair — project a decomposition down to the closed set of unit_ids
// a rejected curriculum is allowed to reference, for the `proposal_invalid` SSE.
//
// WHY (2026-08-05): the repair message the client hands back to the Architect named
// only the OFFENDING unit_id and never the legal options, so repair meant recalling
// all N unit_ids from far back in a long context. Two live rejections (project
// d18c272c; session dc64b0c7) never recovered. Shipping the set turns repair into
// selection. Client-side formatting: buildCurriculumRepairMessage in curriculum-errors.js.
//
// AUDIT: deliberately a PROJECTION, not the raw decomposition. A unit carries its
// canonical_branch + exhaustive leaves + prose pointers; shipping those over SSE
// would be orders of magnitude larger than the errors they accompany, and none of
// it constrains which unit_ids are legal. Four fields is the whole contract.
//
// ELECTED SKIP (Taylor ruled 2026-08-05). `already_owned` mirrors the orphan
// exemption in checkDependencyCompleteness (master-gameplan-schema.js ~L113): a unit
// marked 'verified'/'skipped' is one the diagnostic proved the learner already owns,
// so it MAY be taught in no session. Without this field the repair message would tell
// the Architect to cover every unit and re-schedule material the learner tested out
// of — teaching back what a ruling exists specifically to skip.
// AUDIT: `already_owned` is a COVERAGE hint, not a legality one. Such a unit is still
// a legal unit_id to reference; only the must-cover instruction excludes it.
// AUDIT: reads the schema's own UNTAUGHT_MARKS set rather than a second copy of the
// list — the previous version duplicated it here with a warning that a widening would
// have to be made in both places, which is exactly what #315 then did. The field name
// is now narrower than what it covers: a 'not_covered' unit is not owned, it was
// declined. What the field ACTUALLY controls is coverage ("don't tell the Architect to
// teach this"), and that is right for both reasons. Renaming it would change the SSE
// contract public/curriculum-errors.js reads, so the name stays and this note explains it.
//
// AUDIT: filters unit-less entries rather than emitting `undefined` ids — a malformed
// stored unit must not become a fake "legal" option the Architect then tries to use.
function legalUnitsForRepair(decomposition) {
  if (!Array.isArray(decomposition)) return [];
  return decomposition
    .filter((u) => u && typeof u.unit_id === 'string' && u.unit_id)
    .map((u) => ({
      unit_id: u.unit_id,
      label: typeof u.label === 'string' ? u.label : null,
      depends_on: Array.isArray(u.depends_on)
        ? u.depends_on.filter((d) => typeof d === 'string' && d)
        : [],
      already_owned: UNTAUGHT_MARKS.has(u.status),
    }));
}

// -----------------------------------------------------------------------------
// isApprovalHeaderTurn — is this the Architect's COMMIT turn? (#255, 2026-08-07)
//
// The Architect labels its own design turns with a leading bracketed header:
// "[Master — Architect — July 17 — Draft]" / "… — Approval]". Only the Approval
// turn is the commit turn — the learner has already said yes, so that turn OWES a
// propose_curriculum call and prose alone is a dead stop (Isaiah 42: "Almost —
// drafting now. One moment", no tool call, session pinned at design_architect
// forever with projects.master_gameplan NULL).
//
// WHY NOT force the tool on every Architect turn (Taylor ruled 2026-08-07): a long
// narrated proposal with NO tool call is the NORMAL Draft flow — see the empty-turn
// AUDIT above. Forcing there would commit a plan the learner has not approved yet,
// which is worse than the strand it fixes.
//
// HONEST FLOOR: this reads a MODEL-AUTHORED header. A commit turn that omits the
// header is invisible to this net and still strands — Scott's prompt half is what
// keeps the header reliable, and the watchdog is the backstop. Deliberately NOT a
// content classifier: no length threshold, no "does this prose sound like a
// promise". Those are the two things this file has already been burned by.
//
// AUDIT: anchored to the leading bracketed line only, so the word "approval"
//        appearing in the body of a Draft turn cannot trigger a premature commit.
// -----------------------------------------------------------------------------
const APPROVAL_HEADER_LINE = /^\s*\[[^\]\n]*\bapproval\b[^\]\n]*\]/i;
function isApprovalHeaderTurn(text) {
  if (typeof text !== 'string') return false;
  return APPROVAL_HEADER_LINE.test(text);
}

function classifyDesignTurn({ toolDetected, toolInputParsed, stopReason, fullResponse }, validateMasterFn, opts = {}) {
  // Guard FIRST — a max_tokens cut-off can land BEFORE the tool_use block even
  // completes, so toolDetected may be false and input null while the turn was
  // still truncated. Checking stop_reason first catches that case; a genuine
  // elicit ends on 'end_turn'/'stop_sequence', never 'max_tokens'.
  if (stopReason === 'max_tokens') {
    return { kind: 'proposal_error', reason: 'truncated' };
  }
  // Tool block completed but its JSON did not parse (malformed model output, not a
  // truncation). Also loud — never silently swallow a broken proposal as chat.
  if (toolDetected && toolInputParsed == null) {
    return { kind: 'proposal_error', reason: 'unparsed' };
  }
  if (!toolDetected) {
    // EMPTY-TURN GUARD (2026-08-03). Narrow on purpose: a LONG narrated proposal
    // with no tool call is the NORMAL flow — the Architect proposes in prose, the
    // learner confirms, the tool fires on a later turn (a36b7c4f 5,291 chars,
    // d9814855 3,953, dc64b0c7 3,515 all closed fine). So no length threshold can
    // live here; only genuine emptiness is unambiguous.
    // AUDIT: OPT-IN per call site. The decompose turn passes the SAME `result`
    //        object and its fullResponse is empty BY DESIGN (forced tool, no
    //        learner-visible text) — making this unconditional would fail every
    //        healthy decompose turn. Pinned by a unit test.
    if (opts.emptyTurnCheck && isEffectivelyEmptyTurn(fullResponse)) {
      return { kind: 'proposal_error', reason: 'empty_turn' };
    }
    return { kind: 'elicit' };
  }
  const result = validateMasterFn(toolInputParsed);
  if (result && result.valid) {
    return { kind: 'proposal_ready', draft: toolInputParsed };
  }
  return {
    kind: 'proposal_invalid',
    draft: toolInputParsed,
    errors: (result && result.errors) || [],
  };
}

// -----------------------------------------------------------------------------
// buildFormIntakeSummary — deterministic six-field summary from form answers.
//
// The form-intake mode (todo #162) is an ALTERNATIVE input surface to the same
// instrument: instead of the conversational Master-Intake eliciting the five
// products across 5–8 turns, the learner fills them in a form up front. This
// assembles the identical six-field structured summary (agent_master_intake.md
// §HANDOFF — the a–f labels below are copied verbatim from lines 111-121) so the
// Master-Architect runs UNCHANGED: it reads this text as the intake's final
// assistant turn exactly as it reads the conversational summary.
//
// PURE + deterministic — no model call. The form is "one and done", so a thin
// answer rides forward as given (or "didn't surface") and the header tells the
// Architect no conversational follow-up ran, so it should FLAG thin inputs in
// its proposal rather than assume they were pressure-tested (Scott Q2, v1
// approach). Pairs with the learner-facing "as detailed as your answers" note.
//
// ⚠ TEMPLATE-DRIFT COUPLING (co-owned with Scott, spec §Scott review #4): if
// Scott retunes the intake's summary shape, THIS template must move with it or
// the Architect reads a summary in a shape it wasn't tuned for. Pinned by
// tests/unit/form-intake-summary.test.js (labels + defaults + gaps).
// -----------------------------------------------------------------------------
function buildFormIntakeSummary({ goal, sourceEdges, mastery, timeline, designWeight } = {}) {
  const clean = (v) => (typeof v === 'string' ? v.trim() : '');
  const g = clean(goal);
  const s = clean(sourceEdges);
  const m = clean(mastery);
  const t = clean(timeline);
  const d = clean(designWeight);

  // f. What didn't surface — the optional fields left blank. Goal is required
  // upstream (the endpoint 400s a blank goal), so it never appears here.
  const gaps = [];
  if (!m) gaps.push('standard of mastery');
  if (!s) gaps.push('source edges beyond the uploaded material');
  if (!t) gaps.push('timeline / cadence');

  return [
    'Design intake summary (submitted via the design form — no conversational follow-up ran; flag any thin input in your proposal):',
    `a. Goal — ${g}`,
    `b. Source material — ${s || 'As uploaded at project creation; no additional edges noted.'}`,
    `c. Standard-of-mastery inputs — ${m || "Didn't surface."}`,
    `d. Timeline and cadence — ${t || 'No timeline pressure.'}`,
    `e. Design-weight preference — ${d || 'default — light (propose-and-confirm)'}`,
    `f. What didn't surface — ${gaps.length ? `${gaps.join('; ')}.` : 'Nothing flagged.'}`,
  ].join('\n\n');
}

// -----------------------------------------------------------------------------
// persistDesignExchange — fire-and-forget transcript write for one design turn.
// Mirrors persistProbeExchange (probe-chat.js). Consent sourced per-account.
// -----------------------------------------------------------------------------
function persistDesignExchange(deps, { sessionId, messages, fullResponse, systemPromptChars, consent, testerName, agent }) {
  try {
    if (!deps.db.isEnabled || !deps.db.isEnabled()) return;
    const userMsg = messages[messages.length - 1];
    const userContent = userMsg && userMsg.role === 'user' && typeof userMsg.content === 'string'
      ? userMsg.content
      : '';
    deps.db.recordChatExchange({
      sessionId,
      testerName: testerName || null,
      consent: !!consent,
      userContent,
      assistantContent: fullResponse || '',
      systemPromptChars,
      agent: agent || 'master_architect',
    });
  } catch (err) {
    console.error(`[PERSIST-FAILURE] persistDesignExchange failed session=${sessionId}: ${err.message}`);
  }
}

// -----------------------------------------------------------------------------
// StreamIdleTimeoutError — the design turn's stream went quiet and we gave up.
// -----------------------------------------------------------------------------
// A named class, not a bare Error, for one reason: an aborted stream on this path is
// indistinguishable from a clean end-of-stream (see the AUDIT in
// streamWithToolDetection), so the only thing that can tell a caller "this was a
// stall, not a short answer" is the throw itself. Carries the runner's abort
// diagnostics — streamedMs and event count — so a stall here is as readable in the
// logs as one on the headless path.
class StreamIdleTimeoutError extends Error {
  constructor({ idleMs, streamedMs, events, maxGapMs }) {
    super(`stream idle >${idleMs}ms after ${streamedMs}ms / ${events} events`);
    this.name = 'StreamIdleTimeoutError';
    this.idleMs = idleMs;
    this.streamedMs = streamedMs;
    this.events = events;
    this.maxGapMs = maxGapMs;
  }
}

// -----------------------------------------------------------------------------
// streamWithToolDetection — consume the Anthropic SDK stream, forward text as
// 'token' SSE, accumulate the named tool_use input. Copied from probe-chat.js's
// proven version (SDK Stream → toReadableStream()/getReader(); each reader chunk
// is one complete re-framed JSON event).
// -----------------------------------------------------------------------------
// usageMeta (migration 066, optional): { endpoint, sessionId, startedAt }. When
// supplied, this helper writes the token_usage row itself at stream end. Before
// this the Architect made real, billed calls that recorded NOTHING — it was
// entirely absent from the cost table, so the most expensive design turns read
// as free. Omitting usageMeta preserves the old (silent) behavior for callers
// that haven't been wired, so this is additive.
//
// options.idleTimeoutMs (2026-09-15, shared-todo #361 residue): OPT-IN idle watchdog.
// See StreamIdleTimeoutError below for why this path needs its own timer and why the
// abort alone is not enough.
async function streamWithToolDetection(anthropicStream, res, expectedToolName, usageMeta = null, options = {}) {
  const readable = anthropicStream.toReadableStream();
  const reader = readable.getReader();
  const decoder = new TextDecoder();

  // ── THE IDLE WATCHDOG ──────────────────────────────────────────────────────
  // Same job, same configured value, DIFFERENT mechanism from the headless carve.
  // decompose-runner.js gets its watchdog for free from callModelWithTool, which
  // consumes an SDK MessageStream and hangs the timer on its `streamEvent` emitter
  // (server.js ~L1761). This path does not have that emitter: callModel returns the
  // `Stream` from messages.create({stream:true}), which is drained through
  // toReadableStream()/getReader(). So the timer has to sit on reader.read().
  //
  // AUDIT: DIFFERENT MECHANISM, IDENTICAL FRAME SET — which is what makes reusing the
  // runner's number correct rather than merely convenient. Verified against the SDK
  // 2026-09-15: `messages.create({stream:true})` returns `Stream.fromSSEResponse`
  // (internal/parse.js:18), whose iterator DROPS `ping` events
  // (`if (sse.event === 'ping') continue`, core/streaming.js) and yields only
  // message_*/content_block_* frames. MessageStream — the runner's path — iterates that
  // SAME iterator and emits `streamEvent` per yielded frame (lib/MessageStream.js:153,
  // :367), so `streamEvent` never fires for a ping either. Neither watchdog is re-armed
  // by pings; both are re-armed by exactly the frames this reader loop sees.
  //
  // The consequence to hold onto: the measured 117,496ms silence on the successful
  // Isaiah 53 carve (2026-09-11) was a gap in CONTENT frames, so it transfers to this
  // path one-for-one and the 180s window means the same thing here as there. If this
  // path ever aborts a carve the runner would have survived, pings are NOT the
  // explanation — look instead at where each timer starts (the runner arms before the
  // request is sent; this one arms only after `callModel` has resolved its headers).
  //
  // AUDIT: THE ABORT DOES NOT THROW BY ITSELF — this is the trap, and it is why the
  // timer rejects explicitly. On abort, fromSSEResponse's iterator catches the abort
  // error and `return`s WITHOUT throwing (core/streaming.js: "If the user calls
  // stream.controller.abort(), we should exit without throwing"), so toReadableStream's
  // pull() sees {done:true} and closes cleanly. A watchdog that only aborted would hand
  // the caller a normal-looking end-of-stream carrying a half-accumulated tool input —
  // classified downstream as an empty/elicit turn, blaming the model for a stall the
  // watchdog caused. Naming the failure is the load-bearing half.
  const idleMs = Number.isFinite(options.idleTimeoutMs) && options.idleTimeoutMs > 0
    ? options.idleTimeoutMs
    : null;
  const streamStartedMs = Date.now();
  let lastChunkMs = streamStartedMs;
  let chunkCount = 0;
  // The longest silence this call survived. Tracked on every armed call, not only on an
  // abort, for the same reason the runner tracks it: a green run is otherwise silent
  // about how close it came to the limit, so the window stays guesswork forever.
  let maxGapMs = 0;
  // Set by the watchdog before it rejects. Read only by the margin report below, which
  // is otherwise WRONG on exactly the run that matters — see the AUDIT there.
  let idleFired = false;

  // Wraps ONE reader.read() in the timer. Re-armed per read rather than once per
  // stream on purpose — an overall deadline would kill a healthy long generation,
  // which is the bug this whole line of work exists to undo.
  const readNextChunk = () => {
    if (!idleMs) return reader.read();
    return new Promise((resolve, reject) => {
      const watchdog = setTimeout(() => {
        idleFired = true;
        const streamedMs = lastChunkMs - streamStartedMs;
        console.error(
          `[curriculum-designer] stream idle >${idleMs}ms endpoint=${(usageMeta && usageMeta.endpoint) || expectedToolName}`
          + ` after ${streamedMs}ms / ${chunkCount} events (max_gap=${maxGapMs}ms) — aborting`,
        );
        // Cancel the underlying request so an abandoned Opus turn is not left
        // generating (and billing) behind a caller that has already given up.
        // Both are attempted: controller.abort() is the SDK's own handle, and
        // reader.cancel() drives iter.return(), whose finally aborts as well.
        try { if (anthropicStream.controller) anthropicStream.controller.abort(); } catch (_) { /* already settled */ }
        try {
          const cancelled = reader.cancel();
          if (cancelled && typeof cancelled.catch === 'function') cancelled.catch(() => {});
        } catch (_) { /* already released */ }
        reject(new StreamIdleTimeoutError({ idleMs, streamedMs, events: chunkCount, maxGapMs }));
      }, idleMs);
      // Never hold the process open on a watchdog — same posture as every other
      // timer in this codebase.
      if (typeof watchdog.unref === 'function') watchdog.unref();
      reader.read().then(
        (r) => { clearTimeout(watchdog); resolve(r); },
        (e) => { clearTimeout(watchdog); reject(e); },
      );
    });
  };

  let fullResponse = '';
  let toolDetected = false;
  let toolInputRaw = '';
  let toolInputParsed = null;
  let stopReason = null;
  // Cost capture (migration 066). Separate from the diagnostic input/output
  // counters below: those are nullable "did anything come back?" signals, these
  // are the billing buckets and must default to 0 so a missing cache field
  // doesn't produce a null in the cost row.
  let cacheCreateTokens = 0;
  let cacheReadTokens = 0;
  let usageModel = null;
  // Usage capture (2026-08-03) — feeds the empty_turn_diagnostics row on an
  // 'empty_turn'. For an empty turn the load-bearing question is "did the model
  // emit ANY output tokens?": ~0 means it genuinely returned nothing, a healthy
  // count means text was produced and lost between the stream and the transcript.
  // Nothing else reads these; they stay null if the SDK omits usage.
  let inputTokens = null;
  let outputTokens = null;
  let textDeltaCount = 0;

  // Migration 067: time-to-first-token. This helper drains BOTH shapes of design
  // turn, so "first token" has to mean the first CONTENT-BEARING delta of either
  // kind — a text_delta on a prose turn, or an input_json_delta on the forced-tool
  // decompose turn, which emits no prose at all and would otherwise report null
  // forever. Deliberately NOT stamped on a thinking_delta: native thinking is
  // never forwarded to the professor, so counting it would report progress that
  // nothing on screen reflects — the exact illusion this column exists to break.
  let ttftMs = null;
  const stampTtft = () => {
    // `=== null`, not falsy — a 0ms stamp is real and must not be overwritten.
    if (ttftMs === null && typeof usageMeta?.startedAt === 'number') {
      ttftMs = Date.now() - usageMeta.startedAt;
    }
  };

  try {
    while (true) {
    const { done, value } = await readNextChunk();
    if (done) break;
    // Liveness is stamped on EVERY chunk, before any parsing — a frame we cannot
    // parse still proves the stream is alive, and treating it as silence would abort
    // a working call over a decoding problem.
    if (idleMs) {
      const nowMs = Date.now();
      const gap = nowMs - lastChunkMs;
      if (gap > maxGapMs) maxGapMs = gap;
      lastChunkMs = nowMs;
      chunkCount += 1;
    }
    const chunk = decoder.decode(value, { stream: true });

    let evt;
    try { evt = JSON.parse(chunk); } catch (e) { continue; }

    if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta') {
      stampTtft();
      fullResponse += evt.delta.text;
      textDeltaCount += 1;
      writeSse(res, { type: 'token', content: evt.delta.text });
    } else if (evt.type === 'content_block_start'
               && evt.content_block?.type === 'tool_use'
               && evt.content_block?.name === expectedToolName) {
      toolDetected = true;
      toolInputRaw = '';
    } else if (evt.type === 'content_block_delta'
               && evt.delta?.type === 'input_json_delta'
               && toolDetected && toolInputParsed === null) {
      // The decompose turn's ONLY content-bearing delta type — without this
      // stamp the single most expensive call in the system (32k-cap forced tool,
      // ~5 min) would report ttft null forever.
      stampTtft();
      toolInputRaw += evt.delta.partial_json || '';
    } else if (evt.type === 'content_block_stop' && toolDetected && toolInputParsed === null) {
      try {
        toolInputParsed = JSON.parse(toolInputRaw || '{}');
      } catch (e) {
        console.error(`[curriculum-designer] tool input parse failed: ${e.message} raw=${toolInputRaw}`);
      }
    } else if (evt.type === 'message_delta') {
      // AUDIT: stop_reason and output_tokens are read INDEPENDENTLY. They used
      // to share one `&& evt.delta?.stop_reason` gate, which coupled a billing
      // bucket to a diagnostic condition: a message_delta carrying usage with no
      // stop_reason left outputTokens null, and the row wrote 0 output tokens.
      // On the 32k-cap decompose turn — the most expensive call in the system —
      // that would have read as very nearly free.
      if (evt.delta?.stop_reason) stopReason = evt.delta.stop_reason;
      if (evt.usage?.output_tokens != null) outputTokens = evt.usage.output_tokens;
    } else if (evt.type === 'message_start' && evt.message?.usage != null) {
      const u = evt.message.usage;
      if (u.input_tokens != null) inputTokens = u.input_tokens;
      cacheCreateTokens = u.cache_creation_input_tokens || 0;
      cacheReadTokens = u.cache_read_input_tokens || 0;
      if (evt.message.model) usageModel = evt.message.model;
    }
    }
  } finally {
    // Runs on normal completion AND on a mid-stream throw.
    //
    // EXCEPT ON AN IDLE ABORT (Taylor ruled 2026-09-15). An abort lands after
    // message_start — so usageModel and inputTokens are set and the guard inside
    // recordStreamUsage passes — but before message_delta, which is the only frame
    // carrying output_tokens. The row would therefore be written with
    // output_tokens: 0, and the most expensive call in the system would appear in
    // the cost table as a completed cheap one. That is the same shape the AUDIT at
    // the message_delta branch above says was already fixed once.
    //
    // The choice was between a WRONG row and NO row, and no row wins because a
    // missing row is FINDABLE — count decompose attempts against token_usage rows —
    // while a zero-output row is indistinguishable from a cheap success. It also
    // makes this path wrong in the SAME direction as the headless carve, which
    // writes nothing on its own aborts, so the one fix closes both.
    //
    // AUDIT: this LOSES REAL MONEY from the cost table. Anthropic bills the tokens
    // generated before the abort, and they now accrue outside subscription_period_spend()
    // on this path as well. That gap is pre-existing on the headless side and parked
    // as paywall-adjacent in notes/specs/decompose_dense_source_timeout_spec.md; this
    // makes the two halves consistent rather than closing either. Do NOT "fix" it here
    // by restoring the write — the fix is a real usage capture on the abort path, for
    // both carve routes at once.
    //
    // Scoped to the idle abort ONLY. Any other mid-stream throw still records, because
    // Anthropic bills what it already generated and a broken design turn is exactly the
    // one worth costing.
    if (!idleFired) recordStreamUsage();
    // The margin report. Emitted for an armed stream that SURVIVED, because the only
    // honest evidence for moving DECOMPOSE_IDLE_TIMEOUT_MS is how close a run that
    // WORKED came to the window — a failure tells you the window was too small, never
    // that it was big enough.
    //
    // AUDIT: SUPPRESSED ON AN ABORT, and that is not tidiness. maxGapMs only advances
    // when a chunk ARRIVES (see the stamp in the read loop), so the silence that killed
    // the stream is never measured into it — on an abort this line would print a
    // max_gap BY CONSTRUCTION below idle_budget and read as comfortable headroom on the
    // one run that blew straight through the window. That is the same misread that cost
    // 19 Opus attempts on #361, and it is worse than printing nothing. The abort has its
    // own line, in the watchdog, carrying the numbers that are true there.
    //
    // Render's logs roll off, so this is a weaker record than the runner's
    // decompose_diag.stream. Accepted rather than widened into db.js: the brief asked
    // for the runner's abort diagnostics (streamed-ms and event count), which the
    // watchdog's own log carries, and the Curriculum Designer ships dark.
    if (idleMs && !idleFired) {
      console.log(
        `[curriculum-designer] stream stats endpoint=${(usageMeta && usageMeta.endpoint) || expectedToolName}`
        + ` max_gap=${maxGapMs}ms idle_budget=${idleMs}ms events=${chunkCount}`
        + ` streamed=${lastChunkMs - streamStartedMs}ms`,
      );
    }
  }

  return {
    fullResponse, toolDetected, toolInputRaw, toolInputParsed, stopReason,
    inputTokens, outputTokens, textDeltaCount,
  };

  // AUDIT: fire-and-forget cost capture (migration 066). Hoisted and called from
  // a `finally` so a stream that dies mid-drain still writes its row — Anthropic
  // bills the tokens already generated, and a broken design turn is exactly the
  // one worth costing. Guarded on usageModel so a call that died before
  // message_start (nothing billed) doesn't write a meaningless all-zero row.
  function recordStreamUsage() {
    if (!usageMeta || !usageMeta.endpoint || !usageModel) return;
    try {
      tokenUsage.recordTokenUsage({
        sessionId: usageMeta.sessionId || null,
        endpoint: usageMeta.endpoint,
        model: usageModel,
        inputTokens: inputTokens || 0,
        outputTokens: outputTokens || 0,
        cacheCreationInputTokens: cacheCreateTokens,
        cacheReadInputTokens: cacheReadTokens,
        // Time to the LAST token, matching /api/chat's streaming convention.
        latencyMs: typeof usageMeta.startedAt === 'number'
          ? Date.now() - usageMeta.startedAt
          : null,
        // Migration 067. Already a delta from startedAt (stamped mid-drain), so
        // unlike latencyMs it is NOT recomputed here — recomputing at stream end
        // is exactly the bug that would turn first-token into last-token.
        ttftMs,
      });
    } catch (err) {
      console.error('[curriculum-designer] token usage write failed:', err.message);
    }
  }
}

// -----------------------------------------------------------------------------
// buildDesignContextBlock — append the project's scope + source (AC2: source is
// optional) + any prior draft to the Architect's system prompt, so the model
// can propose against the real material and refine a prior proposal.
// -----------------------------------------------------------------------------
// includeSource=true (Architect): inject the raw source + prior draft + a labeling
// note telling it the transcript shape. includeSource=false (Intake): scope only —
// the Intake elicits from the learner and only confirms "what you brought", so it
// doesn't need the full raw source dump (per the transport ruling).
async function buildDesignContextBlock(deps, {
  userId, projectId, priorDraft, includeSource, includeStoredDecomposition,
  // #257: INTAKE-only. Counts + node labels from the stored carve, so the depth
  // conversation is quantified from the real material instead of guessed at.
  includeDecompositionSummary,
  // MAP-REDUCE (2026-07-29). Both null on every single-chunk / flag-off path, so
  // the context is byte-identical to before unless a source actually needs chunking.
  chunkWindow,        // { index, total, start, end, label } — decompose THIS slice only
  carryForwardUnits,  // [{unit_id,label,canonical_text}] from earlier chunks
  reconcileMode,      // final stitch turn: carryForwardUnits IS the input, no source
}) {
  let scope = null;
  let sourceText = null;
  let probeFindings = null;
  let sourceFiles = null;
  try {
    const project = await deps.db.getProject(userId, projectId);
    scope = project ? project.scopeDescription : null;
  } catch (e) { /* scope stays null */ }

  // Source-file PRESENCE metadata (filenames only, NO raw text) — both stages need
  // it. The Intake must KNOW material was attached so it never falsely tells the
  // learner "the upload didn't come through"; it still doesn't get the raw dump
  // (that's the Architect's, per the transport ruling below). Bug 2026-07-22:
  // master_intake had source_material=null AND no presence signal, so it fabricated
  // "I'm not seeing anything attached" even though the file was on the project and
  // the Architect designed against it.
  // AUDIT: listProjectSourceFiles returns null on DB error (F1) → treated as "none",
  // so the Intake safe-degrades to ELICITING ("what did you bring?") rather than
  // baking a false denial into the turn. A transient read miss never asserts absence.
  // AUDIT: filenames are learner-controlled and land in the system prompt — a
  // prompt-injection surface, but a self-only one (learner's own session) and
  // strictly smaller than the raw source text the Architect already ingests.
  try {
    sourceFiles = await deps.db.listProjectSourceFiles(projectId);
  } catch (e) { /* presence unknown → treated as none (safe-degrade) */ }
  const sourceFilenames = Array.isArray(sourceFiles)
    ? sourceFiles.map((f) => f && f.filename).filter(Boolean)
    : [];
  const sourceMaterialPresent = sourceFilenames.length > 0;

  if (includeSource) {
    try {
      sourceText = await deps.db.getProjectSourceText(projectId);
      // MAP-REDUCE: a chunked decompose turn sees ONLY its slice. Handing it the
      // whole source is what makes the tool call exceed the output cap — the
      // failure this build exists to fix.
      if (chunkWindow && typeof sourceText === 'string') {
        sourceText = sourceText.slice(chunkWindow.start, chunkWindow.end);
      }
    } catch (e) { /* AC2: source-less design — sourceText stays null */ }
  }

  // PROBE-FIRST (2026-07-21): when a diagnostic probe ran BEFORE this design step
  // (probe-first routing), its findings live as a project-scoped learner memory.
  //
  // BOTH stages read it now (Taylor 2026-07-29, registry F2) but in DIFFERENT shapes:
  //   Architect (includeSource) → the full gap map, so the arc is designed around it.
  //   Intake                    → PRESENCE ONLY (a boolean), so it can acknowledge to
  //     the learner that their probe gaps will shape the course and they don't feel
  //     the probe was forgotten. Taylor ruled presence-only over the full map to keep
  //     the Intake's answer-blind character (agent_master_intake.md:21,:37) — it is a
  //     listener, not a verifier, and must not be able to quote findings back.
  // AUDIT: this adds ONE indexed read to every intake turn (the intake path already
  // does getProject + listProjectSourceFiles). Parallelizing the three is the obvious
  // follow-up if intake latency ever matters; not doing it here to keep the diff to
  // the behavior change.
  {
    // AUDIT (2026-07-29): listProjectMemories returns null on a DB ERROR (db.js:2305-2311),
    // which was byte-identical here to "this project has no probe memory" — so a transient
    // read miss made the Architect ASSERT to the learner "No diagnostic probe ran before
    // this session" and design blind. Same false-denial class as the source-file safe-degrade
    // above (:348-350). Retry once (transient errors are the common case), then present the
    // diagnostic as UNAVAILABLE rather than absent, so the Architect can't deny a probe it
    // simply couldn't read. A CLEAN read with no probe memory still yields null — that's a
    // genuine absence and must stay one.
    // AUDIT: this can't tell "DB down AND no probe ever ran" from "DB down AND a probe ran";
    // both present as unavailable. Erring toward vague-but-honest over confidently-wrong.
    // AUDIT: skip entirely when Supabase isn't configured. listProjectMemories returns
    // null on a falsy client (db.js:2280), which is NOT a read failure — without this
    // guard a DB-less environment does two pointless reads AND logs the degrade line on
    // EVERY intake turn (5-8 per session), noise loud enough to bury a real outage.
    // No DB configured ⇒ no probe memory can exist ⇒ genuine absence (probeFindings
    // stays null), NOT an unreadable diagnostic. Skipping the read is what keeps the
    // degrade log meaningful.
    const dbConfigured = typeof deps.db.isEnabled !== 'function' || deps.db.isEnabled();
    try {
      let mems = dbConfigured
        ? await deps.db.listProjectMemories({ userId, projectId, scope: 'project', limit: 20 })
        : [];
      if (mems === null) {
        mems = await deps.db.listProjectMemories({ userId, projectId, scope: 'project', limit: 20 });
      }
      if (mems === null) {
        // AUDIT: also fires when Supabase is unconfigured (db.js:2280 returns null on
        // a falsy client), so this logs on every design turn in a DB-less environment.
        // That's the intended signal — a real outage otherwise shows up only as doubled
        // read latency with nothing distinguishing it.
        console.error(`[buildDesignContextBlock] diagnostic read failed after retry project=${projectId} — degrading to UNAVAILABLE`);
      }
      probeFindings = mems === null
        ? firstSessionProbe.PROBE_DIAGNOSTIC_UNAVAILABLE
        : firstSessionProbe.extractProbeFindings(mems);
    } catch (e) {
      // A THROW is also a read failure, not an absence — degrade the same way.
      console.error(`[buildDesignContextBlock] diagnostic read threw project=${projectId} — degrading to UNAVAILABLE:`, e.message);
      probeFindings = firstSessionProbe.PROBE_DIAGNOSTIC_UNAVAILABLE;
    }
  }

  const context = {
    project_id: projectId,
    scope_description: scope,
    source_material_present: sourceMaterialPresent, // presence signal for BOTH stages
    source_filenames: sourceFilenames,              // filenames only — never raw content here
    source_material: includeSource ? sourceText : null, // Intake gets scope, not raw source
    prior_draft: includeSource ? (priorDraft || null) : null, // draft only matters to the Architect
  };
  const diagnosticUnreadable = probeFindings === firstSessionProbe.PROBE_DIAGNOSTIC_UNAVAILABLE;
  // Architect-only field — the full gap map (or the unavailable marker).
  if (includeSource) context.learner_diagnostic = probeFindings;
  // Intake-only field — presence, never content. PRESENT-ONLY-WHEN-TRUE: the field is
  // emitted ONLY when a probe's findings are actually in hand, and is absent in every
  // other case (no probe ran, thin probe, unreadable read). It is a licence to
  // acknowledge, never a claim of absence.
  // AUDIT: a `diagnostic_present: false` would be a NEGATIVE CLAIM shipped in the prompt
  // of every non-probe project — the majority path — with no Intake rule governing it,
  // and an unprompted model can volunteer "no diagnostic was run." That is the exact
  // false-denial class fixed on the Architect side in e22615e. Emitting only the true
  // case also collapses the false-vs-missing ambiguity: there is nothing for the prompt
  // to distinguish, so the guarantee doesn't depend on wording Scott hasn't written yet.
  // AUDIT: this means "a probe MEMORY exists", not "a probe ran" — server.js:7040 writes
  // the memory only when buildProbeMemoryText returns non-null (a thin probe writes
  // none), and that write is inside a swallowing try/catch (:7026). A scored probe whose
  // memory write failed reads as absent, and the Intake stays quiet. Quiet is the safe
  // side of that error: it under-promises rather than promising a gap map that isn't there.
  // NOTE: inert until Scott's Intake prompt lists `diagnostic_present` in YOUR INPUT
  // and says what to DO with it (acknowledge the gaps will shape the course — it must
  // not start verifying or asking probe-style questions off it). Same ship-inert
  // pattern as `todays_date` and `decomposition` below (shared-todo relay).
  if (!includeSource && !diagnosticUnreadable && probeFindings) context.diagnostic_present = true;

  // W25(a) / Scott 2026-07-24: inject the ACTUAL current date so the Architect can
  // do deadline fit-check math ("can we cover this by X?"). ARCHITECT-ONLY: the
  // Intake is answer-blind and explicitly forbidden from date math (agent_master_intake.md
  // "You do not compute the arc, propose an end date, or run any math — the architect does")
  // so the Intake never receives it. ISO YYYY-MM-DD, deliberately a DIFFERENT shape from
  // the "Month DD" identifier-tag date Scott flagged as a decoy the model may grab as "today".
  // deps.now is an optional test seam; prod uses the wall clock.
  // AUDIT: toISOString() is UTC, so within a few hours of midnight the injected date can
  // differ from the learner's local calendar day. Immaterial for a weeks/months-out fit-check
  // target; revisit only if a same-day cutoff is ever keyed off this field (it is not — this
  // ships as design context, not a gate). NOTE: inert until Scott's Architect prompt lists
  // `todays_date` in YOUR INPUT and references it as the calendar anchor (shared-todo relay).
  if (includeSource) {
    const nowDate = (deps && typeof deps.now === 'function') ? deps.now() : new Date();
    context.todays_date = nowDate.toISOString().slice(0, 10);
  }

  // OPTION A (#195 item 5): the flag-on PROPOSE turn sequences the Decomposer's
  // decomposition (it no longer emits its own), so inject the stored decomposition as the
  // unit list to sequence. FAIL-SOFT: a transient read miss injects nothing and the
  // Architect proposes without the list — approve then re-reads the decomposition
  // authoritatively AND validates curriculum units ⊆ decomposition, so a bad/blind
  // sequence surfaces as a loud approve 409, never a silent bad promote. Only fired for
  // the propose turn (the decompose turn CREATES the decomposition). NOTE: inert until
  // Scott's Architect prompt lists `decomposition` in YOUR INPUT and sequences from it.
  if (includeStoredDecomposition) {
    try {
      const storedDecomp = await deps.db.getProjectDecomposition(projectId);
      if (Array.isArray(storedDecomp) && storedDecomp.length > 0) context.decomposition = storedDecomp;
      // #257: the Architect receives the WHOLE decomposition, which now includes the
      // build-layer links when the Decomposer emitted them structurally. Separate read
      // + separate key: links live in their own column and are OPTIONAL (Scott's
      // published Decomposer emits them as prose — shared-todo #264), so a missing
      // array must not look like an empty one.
      if (typeof deps.db.getProjectDecompositionLinks === 'function') {
        const storedLinks = await deps.db.getProjectDecompositionLinks(projectId);
        if (Array.isArray(storedLinks) && storedLinks.length > 0) context.links = storedLinks;
      }
    } catch (e) { /* fail-soft — approve is the backstop for a bad/missing sequence */ }
  }

  // #257 — INTAKE OPENS WITH THE DECOMPOSITION IN HAND.
  // Scott's published Intake prompt already declares this as YOUR INPUT: "the
  // conceptual-node and leaf counts, and the shape of the material — its arcs, its
  // links, its fluency deck" (agent_master_intake.md:31), and its depth conversation
  // computes plan options from the counts at ~1 conceptual node / 12 minutes (:59-66).
  // Without this block it was doing that arithmetic against nothing.
  //
  // COUNTS + LABELS, NEVER THE WHOLE CARVE. The Intake authors nothing structural and
  // must not be able to read the decomposition back at the learner ("no schema words at
  // them", :93). It gets what it needs to QUANTIFY and to OFFER — how many principles,
  // how many drill elements, and what the principles are called, in dependency order —
  // and not the canonical text, the reasoning, or the leaf-level detail that would let
  // it start teaching.
  //
  // PRESENT-ONLY-WHEN-REAL, same discipline as `diagnostic_present`: on a read error, an
  // absent carve, or a source-less project, the key is OMITTED entirely rather than sent
  // as zeros. A `conceptual_nodes: 0` would be a NEGATIVE CLAIM in the prompt of every
  // not-yet-carved project — and an Intake that reads "0 nodes" can tell the learner
  // their material holds nothing, which is worse than it simply not mentioning counts.
  if (includeDecompositionSummary) {
    try {
      const storedDecomp = await deps.db.getProjectDecomposition(projectId);
      if (Array.isArray(storedDecomp) && storedDecomp.length > 0) {
        let leafCount = 0;
        let conceptualLeaves = 0;
        let recallLeaves = 0;
        for (const u of storedDecomp) {
          const leaves = (u && Array.isArray(u.leaves)) ? u.leaves : [];
          leafCount += leaves.length;
          for (const leaf of leaves) {
            // An unmarked leaf reads as 'conceptual' (Scott: "unmarked defaults to
            // conceptual") — the same default the drill applies at read time, so the
            // deck Intake describes matches the deck the learner will actually get.
            if (leaf && leaf.kind === 'recall') recallLeaves += 1;
            else conceptualLeaves += 1;
          }
        }
        const summary = {
          conceptual_nodes: storedDecomp.length,
          leaves: leafCount,
          // "the fluency deck" — what the drill will hold, split the way the drill
          // routes it.
          fluency_deck: { conceptual: conceptualLeaves, recall: recallLeaves },
          // "the arcs" — the principles by name, in the Decomposer's dependency order.
          // Labels only: enough to offer real options ("we could stop after the
          // covenant material"), not enough to teach from.
          arcs: storedDecomp
            .map((u) => (u && typeof u.label === 'string' ? u.label : null))
            .filter(Boolean),
        };
        // Links are counted, never quoted: Intake offers scope, it does not preview the
        // connections the build session exists to make the learner produce. Omitted
        // entirely while the Decomposer emits links as prose (#264), so the absence of
        // a structural link layer never reads as "this material has no connections."
        if (typeof deps.db.getProjectDecompositionLinks === 'function') {
          const storedLinks = await deps.db.getProjectDecompositionLinks(projectId);
          if (Array.isArray(storedLinks) && storedLinks.length > 0) {
            summary.links = storedLinks.length;
          }
        }
        context.decomposition_summary = summary;
      }
    } catch (e) {
      // Read failure → omit. The Intake degrades to eliciting depth conversationally,
      // which is exactly what it did before this field existed.
      console.error(`[buildDesignContextBlock] decomposition summary read failed project=${projectId}:`, e.message);
    }
  }

  // MAP-REDUCE carry-forward (piece 4, Taylor ruled 2026-07-29). The chunked
  // Decomposer sees the SKELETON of what earlier chunks produced — unit_id, label,
  // canonical_text — and nothing else.
  // AUDIT: the accumulated PROSE is deliberately excluded. Prose is the big thing
  // (55k chars for one 94k chunk); carrying it forward would rebuild the exact
  // overflow this whole build removes. The skeleton is ~100 chars/unit, so three
  // chunks of carry-forward is ~6k chars — a rounding error against a 90k chunk.
  // What it buys: this chunk can write depends_on against a unit from a chapter it
  // has never read. Without it, cross-chunk dependencies are inexpressible at map
  // time and reconcile would have to invent the entire dependency graph.
  if (chunkWindow) {
    context.chunk = {
      index: chunkWindow.index + 1,          // 1-based for the model's benefit
      total: chunkWindow.total,
      label: chunkWindow.label || null,
    };
  }
  if (chunkWindow || reconcileMode) {
    if (Array.isArray(carryForwardUnits) && carryForwardUnits.length) {
      // On a chunk turn this is the SKELETON (three fields). On reconcile it is the
      // full unit objects — reconcile has to merge canonical_branch + leaves and
      // repoint depends_on, so a stripped view would make its job impossible.
      context.already_decomposed_units = reconcileMode
        ? carryForwardUnits
        : carryForwardUnits.map((u) => ({
          unit_id: u.unit_id,
          label: u.label,
          canonical_text: u.canonical_branch ? u.canonical_branch.canonical_text : undefined,
        }));
    }
    if (reconcileMode) context.reconcile_pass = true;
  }

  // Intake labeling — tell the model to acknowledge attached material truthfully.
  // Only meaningful when source is present; empty otherwise so a source-less intake
  // reads exactly as before.
  const intakeSourceNote = sourceMaterialPresent
    ? '\n\nThe learner attached source material at project creation '
      + `(source_material_present=true; files: ${sourceFilenames.join(', ')}). `
      + 'You do NOT receive the raw content here — the Architect designs against it. '
      + 'Treat the material as already in hand: acknowledge it and move on. NEVER tell '
      + 'the learner their upload did not come through or that you see nothing attached.'
    : '';
  // Persistent labeling for the Architect (caveat #1): the history it receives IS
  // the raw intake transcript, ending in the six-field structured summary (its
  // PRIMARY contract). Matches Scott's architect prompt "YOUR INPUT" section.
  const labeling = includeSource
    ? '\n\nThe conversation history above is the Master-Intake session: the raw '
      + 'transcript, ending in the six-field structured summary (your PRIMARY '
      + 'contract). Your own design turns follow after it.'
      // AUDIT (2026-07-29): gated on REAL findings, not on `probeFindings` being
      // truthy. The unavailable marker is a truthy string, so a bare truthy check
      // told the Architect in prose that "the learner completed a probe — treat it
      // as evidence" on a READ FAILURE — replacing the false denial with a false
      // assertion, and asking the model to derive gaps from a parenthetical.
      // Prompt instruction outranks the JSON value, so this gate is load-bearing.
      + (probeFindings && probeFindings !== firstSessionProbe.PROBE_DIAGNOSTIC_UNAVAILABLE
        ? ' The `learner_diagnostic` block holds findings from a diagnostic probe the '
          + 'learner completed BEFORE this design step — treat it as evidence of what '
          + 'they already know vs. where the gaps are, and shape the arc (depth, '
          + 'starting point, emphasis) around it.'
        : '')
    : intakeSourceNote;
  return `\n\n--- DESIGN CONTEXT ---\n${JSON.stringify(context, null, 2)}\n--- END OF DESIGN CONTEXT ---${labeling}`;
}

// -----------------------------------------------------------------------------
// handleDesignChat — entry point, dispatched from /api/chat.
//
// Called (a) on the FIRST turn of a new null-master project session when the
// flag is on (server.js verifies ownership first), which mints the design row;
// and (b) on every resumed turn of a phase='design' session.
// -----------------------------------------------------------------------------
async function handleDesignChat(req, res, deps) {
  const { messages, sessionId } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array required' });
  }
  if (!sessionId || !deps.isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }

  // -- Load session / detect first turn --
  let session = null;
  try {
    session = await deps.db.getSessionMeta(sessionId);
  } catch (err) {
    console.error(`[curriculum-designer] getSessionMeta failed session=${sessionId}:`, err.message);
    // Fail-safe: treat as first turn; insertSessionStub upserts (idempotent).
  }
  const isFirstTurn = (session === null);

  // -- First turn: mint the design-session row --
  // The project id comes from the body (server.js verified ownership + null
  // master before dispatching here). No credit gate — design precedes teaching
  // and consumes no credit (mirrors Probe).
  if (isFirstTurn) {
    const projectId = (req.body && req.body.projectId) || null;
    if (!projectId) {
      return res.status(400).json({ error: 'project_required_for_design' });
    }
    // Migration 099: stamp how this learner is paying, even though the design
    // step itself is free. insertSessionStub defaults accessMode to 'credits',
    // which mislabels a $7.99/mo subscriber's session and — more importantly —
    // 'credits' is the value every decrement site treats as chargeable. No
    // decrement runs on a design session today, so this is a latent bug rather
    // than a live one; it becomes live the moment any design phase gains a
    // charge point. Best-effort: getSubscription is no-throw, and falling back
    // to the default preserves exactly the pre-099 behaviour.
    let designAccessMode = 'credits';
    try {
      const sub = await deps.db.getSubscription(req.user_id);
      if (sub && sub.isActive) designAccessMode = 'subscription';
    } catch (e) {
      console.error('[curriculum-designer] subscription read failed:', e.message);
    }

    try {
      await deps.db.insertSessionStub({
        sessionId,
        userId: req.user_id,
        isBypassSession: false,
        accessMode: designAccessMode,
        projectId,
      });
      await deps.db.updateSessionPhase({ sessionId, phase: DESIGN_PHASE });
    } catch (err) {
      console.error(`[curriculum-designer] insertSessionStub failed:`, err.message);
      return res.status(500).json({ error: 'session_insert_failed' });
    }
    session = { phase: DESIGN_PHASE, userId: req.user_id, projectId, gameplan: null };
  }

  // Ownership re-check on resumed turns (mirror /api/chat's IDOR guard).
  if (!isFirstTurn && session.userId && session.userId !== req.user_id) {
    return res.status(404).json({ error: 'session_not_found' });
  }

  const projectId = session.projectId || (req.body && req.body.projectId) || null;

  // -- Persistence context (per-account research consent) --
  let consentResearch = false;
  try {
    const prof = await deps.db.getProfile(req.user_id);
    consentResearch = !!(prof && prof.consentResearch);
  } catch (err) {
    console.error(`[curriculum-designer] consent read failed session=${sessionId}:`, err.message);
  }
  const testerName = (req.body && typeof req.body.testerName === 'string') ? req.body.testerName : null;

  // -- Stage-branch: intake vs architect --
  // The session's phase is the routing key. New sessions mint in DESIGN_PHASE
  // (intake); on intake_complete the phase flips to DESIGN_ARCHITECT_PHASE and
  // every subsequent turn is the architect (one-way door, AC-S3).
  const phase = session.phase || DESIGN_PHASE;
  const isArchitect = (phase === DESIGN_ARCHITECT_PHASE);

  // Decompose-split sub-mode (todo #158, dark behind deps.decomposeSplitEnabled).
  // When on, the FIRST architect turn with source-but-no-stored-prose is a DECOMPOSE
  // turn; once the prose is stored, every later architect turn PROPOSES. Flag off →
  // decomposeMode is always false and the handler takes the exact current path.
  // AUDIT: getProjectDecomposedSource now THROWS on a genuine read error (returns null
  //        ONLY for genuine absence). A read error → do NOT re-decompose (#187 cost
  //        loop) → fall through to propose. listProjectSourceFiles still fail-soft:
  //        error → treated as no-source → SKIP decompose (AC4 safe-degrade). Neither
  //        read blocks the learner on a transient blip.
  // AMENDED 2026-07-31 (Taylor ruled): "fall through to propose" no longer means the
  //        failure lands at approve. The propose branch now runs its OWN decomposition
  //        read + dependency-completeness gate (~L1140) and FAILS LOUD there — so a
  //        blip surfaces as proposal_error at propose time, not as an approve 409 the
  //        learner cannot recover from. This comment's #187 no-re-decompose rationale
  //        still holds; only its description of WHERE the failure surfaces changed.
  const redecomposeKeyBase = `${projectId}:${sessionId}`; // project+session: catches the single-
  //        session auto-fire loop while keeping two concurrent sessions on the same project
  //        from sharing (and false-tripping) each other's cap counter. The map-reduce flow
  //        appends the chunk index (see the tick below) so a legitimate multi-chunk run
  //        can't trip its own backstop.
  let decomposeMode = false;
  let redecomposeCapped = false;
  // Map-reduce decompose state (Taylor ruled 2026-07-29). All stay null/false for a
  // single-chunk source and when the flag is off → the handler takes today's path.
  let reconcileMode = false;
  let chunkIndex = null;        // which chunk this turn decomposes (null on reconcile)
  let chunkPlan = null;         // [{start,end,label}] — computed once, then reused
  let accumulatedChunks = {};   // { "<index>": {units, prose} } from earlier turns
  if (isArchitect && deps.decomposeSplitEnabled) {
    let storedProse = null;
    let storedDecomp = null;
    let readErrored = false;
    try {
      storedProse = await deps.db.getProjectDecomposedSource(projectId);
    } catch (e) {
      // Read ERROR — NOT genuine absence. getProjectDecomposedSource now THROWS on a
      // real query error and returns null ONLY when the prose is truly absent, so a
      // read-replica-lag / partial-outage blip lands HERE. Do NOT re-decompose on a
      // read error: that is the #187 cost loop (a good write + a flapping read →
      // forced-32k re-decompose → source_decomposed → client auto-fires → repeat
      // until the read recovers). Fall through to propose instead (if the prose is in
      // fact stored, propose is correct; if it genuinely isn't, the propose branch's
      // dependency gate (~L1140) fails loud THERE — amended 2026-07-31; this used to
      // say "approve 409s later", which is the recoverable-dead-end that gate removed).
      // Either way: loud + cheap, never a silent forced-call loop.
      readErrored = true;
      console.error(`[curriculum-designer] decompose-gate prose read error session=${sessionId}:`, e.message);
    }
    // #195 item 5: ALSO check the structured decomposition. Prose + decomposition are
    // written ATOMICALLY (setProjectDecomposeOutput), so for any Option-A-era row
    // prose-present ⟹ decomposition-present. But a LEGACY #158 row (prose stored,
    // master_decomposition NULL) — or any future partial state — would otherwise skip
    // decompose forever → propose emits no decomposition → approve 409s permanently.
    // Re-decompose when EITHER is missing. A read error here is the #187 cost-loop
    // guard again: treat like the prose read error (do NOT re-decompose).
    if (!readErrored) {
      try {
        storedDecomp = await deps.db.getProjectDecomposition(projectId);
      } catch (e) {
        readErrored = true;
        console.error(`[curriculum-designer] decompose-gate decomposition read error session=${sessionId}:`, e.message);
      }
    }
    let sourcePresent = false;
    try {
      const files = await deps.db.listProjectSourceFiles(projectId);
      sourcePresent = Array.isArray(files) && files.some((f) => f && f.filename);
    } catch (e) { /* unknown → treat as absent → skip decompose (AC4 safe-degrade) */ }
    // "Decomposed" now means BOTH artifacts are present. Missing EITHER (genuine absence,
    // not a read error) + source present → decompose.
    const decomposedComplete = (storedProse != null) && Array.isArray(storedDecomp) && storedDecomp.length > 0;
    decomposeMode = !readErrored && !decomposedComplete && sourcePresent;

    // ---- MAP-REDUCE: which chunk are we on? (Taylor ruled 2026-07-29, piece 3) ----
    // The gate stops asking "decompose or propose?" and starts asking "which chunk
    // is next?" — answered by READING stored progress, never by remembering it.
    // That is what makes resume free: a chunk-2 failure leaves doneChunks at 1, so
    // the next turn picks up at chunk 1 (0-indexed) and chunk 0 is never repaid.
    //
    // AUDIT: a source at or under the chunk cap plans to ONE chunk, so
    // totalChunks === 1 and this whole block collapses to today's exact behaviour
    // (decompose once, then reconcile is a passthrough). 62 of 63 prod sources as
    // of 2026-07-29 are in that case — the new path is reachable only by an
    // oversized source, which is why this ships safe without a flag of its own.
    if (decomposeMode) {
      try {
        const sourceText = await deps.db.getProjectSourceText(projectId);
        // AUDIT: typeof-guarded. An older/partial `deps.db` (any caller that wires
        // the designer without the migration-062 helpers) must degrade to "no run in
        // flight" — which plans a fresh single-chunk run, i.e. exactly today's
        // behaviour — NOT to "skip decompose entirely". Treating a missing helper as
        // a hard failure would silently disable decomposition for that caller.
        const progress = typeof deps.db.getDecomposeProgress === 'function'
          ? await deps.db.getDecomposeProgress(projectId)
          : null;
        // The plan is computed ONCE and reused. Never recompute mid-run: a source
        // re-upload between chunks would shift boundaries under the units already
        // collected. (The upload path clears progress, so a re-upload re-plans.)
        chunkPlan = (progress && Array.isArray(progress.plan) && progress.plan.length)
          ? progress.plan
          : planChunks(sourceText || '');
        const doneKeys = Object.keys((progress && progress.chunks) || {});
        accumulatedChunks = (progress && progress.chunks) || {};
        // Next chunk = lowest index not yet stored. Using the lowest MISSING index
        // rather than doneKeys.length is what makes a mid-run gap (chunk 1 written,
        // chunk 0's write lost to a tab race) re-run the gap instead of skipping it.
        chunkIndex = 0;
        while (chunkIndex < chunkPlan.length && doneKeys.includes(String(chunkIndex))) {
          chunkIndex += 1;
        }
        if (chunkIndex >= chunkPlan.length) {
          // Every chunk is in → this turn RECONCILES instead of decomposing.
          reconcileMode = true;
          chunkIndex = null;
        }
      } catch (e) {
        // Progress/source read error → same posture as the other decompose reads
        // (#187): do NOT guess. Fall through to propose; approve 409s loudly later
        // if the decomposition really is missing. Never a silent forced-call loop.
        console.error(`[curriculum-designer] decompose chunk-plan read error session=${sessionId}:`, e.message);
        decomposeMode = false;
        reconcileMode = false;
        chunkIndex = null;
      }
    }

    if (decomposeMode) {
      // Backstop cap: bound forced-32k decompose calls even if some UNFORESEEN cause
      // keeps re-entering decomposeMode. Over cap → refuse (loud, no model call).
      // AUDIT: the key is now per-CHUNK. A multi-chunk run fires this path once per
      // chunk BY DESIGN, so the old project+session key would trip its own backstop
      // mid-run on any source of 4+ chunks (REDECOMPOSE_CAP = 3). Per-chunk keying
      // preserves the original intent exactly — it caught the SAME decompose
      // repeating — while letting distinct chunks through. Effective budget: 3
      // retries per chunk (or per reconcile) inside the window.
      const stageKey = reconcileMode ? 'reconcile' : `c${chunkIndex}`;
      if (tickRedecompose(`${redecomposeKeyBase}:${stageKey}`).capped) {
        decomposeMode = false;
        reconcileMode = false;
        redecomposeCapped = true;
      }
    } else if (decomposedComplete) {
      // Loop broken — both artifacts are stored and we're proposing. Clear the counters so
      // a future legitimate re-decompose (e.g. after a source re-upload) starts fresh.
      // AUDIT: per-chunk keying means there is no single key to delete — sweep the whole
      // project+session prefix, or a stale chunk counter would survive into the next run
      // and shrink that chunk's retry budget.
      resetRedecompose(redecomposeKeyBase);
    }
  }

  // Re-decompose cap hit: refuse the forced call and surface loudly. The client shows a
  // retryable failure instead of the Architect silently burning Opus calls in a loop.
  if (redecomposeCapped) {
    openSse(res);
    console.error(
      `[curriculum-designer] re-decompose cap hit project=${projectId} session=${sessionId} `
      + `— refusing forced decompose (backstop; primary read-error fix should prevent this)`,
    );
    try {
      writeSse(res, { type: 'proposal_error', reason: 'redecompose_capped' });
    } finally {
      try { writeSse(res, { type: 'done' }); res.end(); } catch (e) { /* closed */ }
    }
    return;
  }

  // Prompt by stage. draft* = admin dev-draft when the caller's browser is in DEV mode
  // (cookie-gated, resolved in server.js); else undefined → published prompts/*.md.
  let basePrompt;
  if (decomposeMode) {
    basePrompt = deps.draftDecomposer || loadPrompt('agent_master_decomposer.md');
    if (reconcileMode) {
      // MAP-REDUCE reconcile (piece 5). Same Decomposer prompt + tool — the output
      // shape is identical — with the job swapped from "decompose this text" to
      // "stitch these partial decompositions into one".
      // AUDIT: appended in CODE rather than added to Scott's prompt file on purpose.
      // The prompt is his lane; this instruction is orchestration. It also means a
      // prompt republish can't silently drop the reconcile behaviour.
      basePrompt += RECONCILE_INSTRUCTION;
    }
  } else if (isArchitect) {
    basePrompt = deps.draftArchitect || loadPrompt('agent_master_architect.md');
  } else {
    basePrompt = deps.draftIntake || loadPrompt('agent_master_intake.md');
  }
  const contextBlock = await buildDesignContextBlock(deps, {
    userId: req.user_id,
    projectId,
    priorDraft: session.gameplan || null,
    // decompose + propose need the raw source; intake does not. RECONCILE does not
    // either — it works purely on the accumulated unit skeletons, so re-injecting the
    // source would put the whole corpus back in context on the very last turn.
    includeSource: isArchitect && !reconcileMode,
    // OPTION A (#195 item 5): only the flag-on PROPOSE turn (architect, NOT the decompose
    // turn that creates it) gets the stored decomposition injected to sequence from.
    includeStoredDecomposition: isArchitect && !decomposeMode && !!deps.decomposeSplitEnabled,
    // #257: the INTAKE stage (never the Architect, which gets the whole decomposition
    // above, and never the decompose turn, which creates it) opens with the counts +
    // shape. Flag-gated with the rest of the split: with the flag off there is no
    // pre-carve to summarize, so the intake context stays byte-identical to today.
    includeDecompositionSummary: !isArchitect && !!deps.decomposeSplitEnabled,
    // MAP-REDUCE: both null unless this is a chunked DECOMPOSE turn (never on
    // reconcile, which reads accumulated units rather than the source, and never on
    // a single-chunk run) → context byte-identical to before on every other path.
    chunkWindow: (decomposeMode && !reconcileMode && chunkPlan && chunkPlan.length > 1 && chunkIndex != null)
      ? { ...chunkPlan[chunkIndex], index: chunkIndex, total: chunkPlan.length }
      : null,
    // Chunked decompose gets the skeleton of what came before; RECONCILE gets the
    // same list, which is its entire input (it has no source).
    carryForwardUnits: (decomposeMode && chunkPlan && chunkPlan.length > 1)
      ? Object.keys(accumulatedChunks)
        .sort((a, b) => Number(a) - Number(b))
        .flatMap((k) => (accumulatedChunks[k] && accumulatedChunks[k].units) || [])
      : null,
    reconcileMode,
  });
  const systemPrompt = basePrompt + contextBlock;

  // Tool by sub-mode. Propose uses the no-prose schema when the split is on (the prose
  // came from the decompose turn) — so a big source can't truncate the proposal.
  let tool;
  let expectedToolName;
  if (decomposeMode) {
    // OPTION A (#195 item 5): the Decomposer emits BOTH the teaching prose AND the
    // structured decomposition (unit graph + fluency canonical_branch/leaves). The
    // schema comes from deps (one source of truth = the master schema's decomposition
    // property); fall back to the prose-only module const if a caller didn't pass it.
    tool = {
      name: DECOMPOSE_SOURCE_TOOL_NAME,
      description: deps.DECOMPOSE_SOURCE_TOOL_SCHEMA
        ? 'Decompose this source: emit BOTH the teaching material (decomposed_source_material — the facts, terms, worked examples, analogies a tutor teaches from) AND the structured decomposition (every unit with unit_id, label, depends_on, plus its fluency canonical_branch and leaves). Do NOT sequence the curriculum or propose the session arc — that comes on the Architect turn next. This decomposition is the single source of truth the Architect will sequence.'
        : DECOMPOSE_SOURCE_TOOL.description,
      input_schema: deps.DECOMPOSE_SOURCE_TOOL_SCHEMA || DECOMPOSE_SOURCE_TOOL.input_schema,
    };
    expectedToolName = DECOMPOSE_SOURCE_TOOL_NAME;
  } else if (isArchitect) {
    tool = {
      name: PROPOSE_CURRICULUM_TOOL_NAME,
      description: deps.decomposeSplitEnabled
        ? 'Propose the project curriculum (the master gameplan) when you have gathered enough — goal, standard of mastery, number of sessions, and depth — and can lay out a dependency-ordered session arc. Emit scope, standard_of_mastery, curriculum (ordered sessions naming their units), completion. Do NOT emit decomposed_source_material OR decomposition — the teaching material AND the unit graph were already produced by the Decomposer in the previous step; you SEQUENCE those units (they are in your context) into the curriculum. Every curriculum unit must exist in the decomposition; never sequence a unit before its dependencies; do not leave any decomposed unit untaught.'
        : 'Propose the project curriculum (the master gameplan) when you have gathered enough — goal, standard of mastery, number of sessions, and depth — and can lay out a dependency-ordered session arc. Emit the full master_gameplan: scope, standard_of_mastery, decomposition (every unit with depends_on), curriculum (ordered sessions naming their units), decomposed_source_material, completion. Every curriculum unit must exist in decomposition; never sequence a unit before its dependencies; do not leave any decomposed unit untaught.',
      input_schema: deps.decomposeSplitEnabled
        ? (deps.PROPOSE_CURRICULUM_TOOL_SCHEMA_NO_PROSE_NO_DECOMP || deps.PROPOSE_CURRICULUM_TOOL_SCHEMA_NO_PROSE)
        : deps.PROPOSE_CURRICULUM_TOOL_SCHEMA,
    };
    expectedToolName = PROPOSE_CURRICULUM_TOOL_NAME;
  } else {
    tool = INTAKE_COMPLETE_TOOL;
    expectedToolName = INTAKE_COMPLETE_TOOL_NAME;
  }

  // F-S2 safety net: the architect's OPENING turn can arrive with the messages
  // array ending on the intake summary (assistant) — the API needs a trailing
  // user turn. The client normally supplies a synthetic-user primer (Option A'),
  // but on a resume landing exactly at the handoff boundary it may not, so inject
  // one server-side FOR THE MODEL CALL ONLY (never persisted, never displayed).
  let modelMessages = messages;
  const lastRole = messages[messages.length - 1] && messages[messages.length - 1].role;
  if (isArchitect && lastRole === 'assistant') {
    // AUDIT: array-ends-in-assistant only happens at the intake→architect handoff
    //        (or a resume there). Mid-loop the learner's reply ends it in 'user',
    //        and a proposal never auto-continues — so no false positive.
    modelMessages = messages.concat([{
      role: 'user',
      content: '[The Master-Intake session above is complete. Begin the design now: '
        + 'decompose the source, propose the arc, and put the compact proposal to the learner.]',
    }]);
  }

  openSse(res);

  // Tell the client a DECOMPOSE turn is starting, so it can show a wait built for
  // minutes instead of the generic thinking dots.
  //
  // WHY THIS IS NEEDED AT ALL: the decompose turn forces a tool, so it emits no
  // text — the client sees an open stream and nothing else for ~5 minutes per
  // chunk. Nothing distinguished that from a normal 5-second reply, so the
  // longest wait in the product looked identical to the shortest.
  //
  // AUDIT: purely additive and fire-and-forget-shaped — it carries no state the
  // server later reads, and the client ignores unknown SSE types, so an older
  // frontend is unaffected. `totalChunks` is null on a single-chunk source: that
  // is the honest value (there is no denominator), and the client must render an
  // elapsed-aware wait rather than inventing "1 of 1" progress.
  if (decomposeMode) {
    writeSse(res, {
      type: 'decompose_start',
      reconcile: !!reconcileMode,
      chunkIndex: reconcileMode ? null : chunkIndex,
      totalChunks: (chunkPlan && chunkPlan.length > 1) ? chunkPlan.length : null,
      label: (!reconcileMode && chunkPlan && chunkIndex != null && chunkPlan[chunkIndex])
        ? chunkPlan[chunkIndex].label
        : null,
    });
  }

  // Turn latency — only read by the empty_turn_diagnostics row below (an empty turn
  // that returned in 2s is a different failure from one that took 90s).
  const turnStartMs = Date.now();

  try {
    const stream = await deps.callModel(systemPrompt, modelMessages, {
      tools: [tool],
      // Force the decompose tool so the turn returns ONLY the prose (no chit-chat) —
      // mirrors the Scorer / probe-report forced-tool calls. Propose/intake stay
      // unforced (the model decides when it's ready to call the tool).
      ...(decomposeMode ? { tool_choice: { type: 'tool', name: DECOMPOSE_SOURCE_TOOL_NAME } } : {}),
      // Opus 5 at medium effort for the DECOMPOSE turn only (Taylor 2026-08-13), matching
      // lib/decompose-runner.js — same prompt, same job, so the two paths must not carve
      // at different quality depending on which one a project happened to take.
      // Scoped to decomposeMode deliberately: this params object is shared with the
      // intake and propose turns, and moving the whole design CONVERSATION to Opus 5 is
      // a different (and much more expensive) decision than moving the carve.
      // Thinking is on by default on Opus 5 and needs no flag; effort sets its depth and
      // must live inside output_config (top-level `effort` is ignored without error).
      // The SSE loop (~L499) forwards only text_delta and input_json_delta, so the
      // thinking blocks this turns on are dropped before the browser — no client change.
      ...(decomposeMode
        ? { model: 'claude-opus-5', output_config: { effort: 'medium' } }
        : {}),
      // AUDIT (2026-07-18): the loud-truncation guard (classifyDesignTurn reads
      // stop_reason) covers BOTH the decompose turn and the propose turn. With the
      // decompose split ON, propose_curriculum no longer carries the prose, so the
      // proposal payload is small and won't truncate; the decompose turn IS large but
      // it's the only thing in its own turn (32000 headroom) and a truncation there
      // surfaces loudly as proposal_error instead of a silent 'elicit'. Whole-book
      // chunking (if even 32000 is too small) is the deferred next lever (plan §chunking).
      // 32000 stays for intake/propose (unchanged path). The decompose turn goes to
      // 128000 — Opus 5's ceiling — because max_tokens now caps thinking AND response
      // text together, so the old 32000 would be split between the two and truncate the
      // carve. Truncation here is loud (classifyDesignTurn reads stop_reason →
      // proposal_error), not silent, but a loud failure on every large source is still
      // a broken feature. max_tokens is a cap, not a spend.
      max_tokens: decomposeMode ? 128000 : 32000,
    });
    // Cost/latency capture (migration 066). The decompose turn is labeled
    // separately from the design conversation on purpose: it runs once per
    // source with a 32k output cap and is by far the most expensive turn here,
    // so folding it into a single 'architect' bucket would hide it inside an
    // average dominated by short elicitation turns. Reuses turnStartMs, already
    // stamped above for the empty-turn diagnostics.
    // `let`, not `const`: the #255 re-commit guard below swaps in the forced
    // re-fire's result when an Approval turn ends without its tool call.
    let result = await streamWithToolDetection(stream, res, expectedToolName, {
      endpoint: decomposeMode ? 'architect-decompose' : 'architect',
      sessionId,
      startedAt: turnStartMs,
    }, {
      // ARM THE WATCHDOG ON THE CARVE ONLY, and read the runner's already-resolved
      // value rather than a second number of our own. Two timers that can drift
      // apart is the bug this exists to prevent: DECOMPOSE_IDLE_TIMEOUT_MS, its
      // 30s-600s clamp and its loud fallback all live in decompose-runner.js and are
      // resolved once at ITS module load, so this cannot disagree with the headless
      // carve about how long a silent Opus deserves.
      //
      // AUDIT: required LAZILY on purpose. decompose-runner.js requires THIS module
      // at its top (for RECONCILE_INSTRUCTION), so a top-level require here closes a
      // cycle — and Node resolves a cycle by handing the second requirer a partial
      // exports object. Whichever module loaded first would get `undefined` for the
      // name it destructured, silently: the runner would lose the reconcile
      // instruction, or this would arm no watchdog, with nothing thrown either way.
      // By the time a design turn runs, both modules are fully loaded and this is a
      // require-cache lookup.
      //
      // AUDIT: scoped to decomposeMode, so the intake and propose turns are
      // byte-identical. Deliberate rather than cautious — the 180s default is sized
      // by carve evidence (a measured 117s legitimate silence on a forced-tool Opus-5
      // turn), and that rationale does not transfer to a short conversational turn.
      // Those turns are still unbounded against a stall; that is pre-existing and its
      // own question, not this one.
      ...(decomposeMode
        ? { idleTimeoutMs: require('./decompose-runner.js').MODEL_STREAM_IDLE_TIMEOUT_MS }
        : {}),
    });

    if (decomposeMode) {
      // ── DECOMPOSE turn: store the prose, signal the client to fire the propose turn ──
      // Reuse the loud guard for truncation/unparsed; the tool schema guarantees the
      // field's presence, so the validator is a no-op.
      const decision = classifyDesignTurn(result, () => ({ valid: true }));
      if (decision.kind === 'proposal_error') {
        console.error(
          `[curriculum-designer] decompose ${decision.reason} session=${sessionId} `
          + `stop_reason=${result.stopReason}`,
        );
        writeSse(res, { type: 'proposal_error', reason: decision.reason });
      } else if (decision.kind === 'proposal_ready') {
        const prose = decision.draft && decision.draft.decomposed_source_material;
        const decomposition = decision.draft && decision.draft.decomposition;
        const proseOk = typeof prose === 'string' && prose.trim().length > 0;
        // OPTION A (#195 item 5): the Decomposer now emits the structured decomposition too.
        // Require BOTH (the forced tool schema marks both required, but guard anyway —
        // never store a partial decomposition). Written ATOMICALLY (setProjectDecomposeOutput)
        // so the gate's prose-presence check can't see prose-without-decomposition.
        const decompOk = Array.isArray(decomposition) && decomposition.length > 0;
        // #195 item 9: validate the Decomposer's decomposition INTERNAL integrity (bad
        // depends_on, duplicate/colliding unit or leaf keys) BEFORE storing. A structurally
        // broken decomposition would otherwise store, look "decomposed" to the gate, and
        // dead-end at approve (409) with no route to redo it (the gate treats present-but-
        // invalid as done). Invalid → do NOT store → proposal_error; the learner's retry
        // then re-enters the gate, which sees NO stored decomposition and RE-DECOMPOSES —
        // the route back to the Decomposer (item 9). Curriculum-SEQUENCING errors are NOT
        // checked here (no curriculum yet) — those stay the Architect's job at approve.
        // The #187 cap still bounds a Decomposer that keeps emitting garbage.
        // Fail CLOSED if the validator is somehow unwired on a flag-on path: never store an
        // UNvalidated decomposition (a silent {valid:true} fallback would re-open the exact
        // silent-store→approve-409 dead-end this gate exists to close). proseOk/decompOk
        // false → integrity stays valid so the empty_decompose branch (below) owns that case.
        // MAP-REDUCE: on a multi-chunk run, validate integrity against the MERGED
        // set (prior chunks' units + this chunk's), never this chunk alone.
        // AUDIT: this is load-bearing. A chunk's units legitimately carry
        // depends_on pointing at unit_ids minted in an EARLIER chunk (that is the
        // whole point of the carry-forward). Validating the chunk in isolation
        // would read those as dangling references and reject every chunk after the
        // first. Merging also makes a cross-chunk duplicate unit_id fail HERE,
        // one chunk after it was introduced, instead of at reconcile after every
        // chunk has been paid for.
        const isMultiChunk = Array.isArray(chunkPlan) && chunkPlan.length > 1;
        const priorUnits = isMultiChunk
          ? Object.keys(accumulatedChunks)
            .sort((a, b) => Number(a) - Number(b))
            .flatMap((k) => (accumulatedChunks[k] && accumulatedChunks[k].units) || [])
          : [];
        // #258: the build-layer links the Decomposer authored this turn, plus (on a
        // multi-chunk run) every chunk's staged links. Merged for the SAME reason
        // priorUnits is: a link legitimately spans chunks, so validating one chunk's
        // links against one chunk's units would reject the cross-chunk connections
        // that are the most valuable ones. Reconcile validates ALONE (its output
        // replaces the per-chunk work), matching the toValidate rule directly above.
        const links = (decision.draft && decision.draft.links) || [];
        const priorLinks = isMultiChunk
          ? Object.keys(accumulatedChunks)
            .sort((a, b) => Number(a) - Number(b))
            .flatMap((k) => (accumulatedChunks[k] && accumulatedChunks[k].links) || [])
          : [];
        const linksToValidate = (isMultiChunk && !reconcileMode)
          ? [...priorLinks, ...(Array.isArray(links) ? links : [])]
          : links;
        // AUDIT: reconcile is validated ALONE, never merged with priorUnits. Its output
        // REPLACES the per-chunk work (that is the whole point of the stitch), so
        // concatenating would duplicate every unit_id and fail integrity on a correct
        // reconcile — turning the last, most expensive turn into a guaranteed reject.
        const toValidate = (isMultiChunk && !reconcileMode)
          ? [...priorUnits, ...(decomposition || [])]
          : decomposition;

        // #258 (Taylor ruled REQUIRED 2026-08-10): the Decomposer's payload is now a
        // HARD contract — every node carries canonical_branch + leaves, every leaf
        // carries kind, and `links` is present (possibly empty). validateDecomposePayload
        // is the strict gate; it SUPERSEDES validateDecompositionIntegrity on this path
        // (it runs the same internal invariants plus the required-shape and link checks),
        // so the old validator stays wired only as the fallback for a deps object that
        // predates the cutover. Same fail-CLOSED discipline as before: an unwired
        // validator must never let an unvalidated carve store.
        // AUDIT: this is the hard-cutover line. Until Scott's Decomposer prompt emits
        //        the #258 shape (shared-todo #260), EVERY decompose turn ends here with
        //        proposal_error/decomposition_invalid. Intended — but it is why this
        //        must not deploy ahead of his publish.
        let integrity = { valid: true };
        if (proseOk && decompOk) {
          if (deps.validateDecomposePayload) {
            integrity = deps.validateDecomposePayload({
              decomposition: toValidate,
              links: linksToValidate,
            });
          } else if (deps.validateDecompositionIntegrity) {
            integrity = deps.validateDecompositionIntegrity(toValidate);
          } else {
            integrity = { valid: false, errors: [{ code: 'validator_unwired' }] };
          }
        }
        if (proseOk && decompOk && integrity.valid) {
          try {
            if (reconcileMode) {
              // ── FINAL STITCH: the merged decomposition becomes the real artifact ──
              // Prose = every chunk's prose in order, then the reconcile turn's linking
              // prose last. ONE atomic write, exactly as a single-chunk run does — this
              // is the only moment partial work becomes "decomposed".
              const orderedProse = Object.keys(accumulatedChunks)
                .sort((a, b) => Number(a) - Number(b))
                .map((k) => (accumulatedChunks[k] && accumulatedChunks[k].prose) || '')
                .filter(Boolean);
              const mergedProse = [...orderedProse, prose].join('\n\n');
              await deps.db.setProjectDecomposeOutput(projectId, {
                prose: mergedProse,
                decomposition,
                // #258: the reconcile turn's links are the merged, authoritative set —
                // the same replace-not-append rule the merged decomposition follows.
                links: Array.isArray(links) ? links : [],
              });
              // Staging is dead the moment the real columns are populated. Fail-soft by
              // design (see db.clearDecomposeProgress) — a failed clear must never turn a
              // SUCCESSFUL reconcile into an error the learner sees; the gate ignores
              // stale staging once the real columns are set.
              await deps.db.clearDecomposeProgress(projectId);
              console.log(
                `[curriculum-designer] reconciled ${orderedProse.length} chunks session=${sessionId} `
                + `units=${decomposition.length} prose=${mergedProse.length}c`,
              );
            } else if (isMultiChunk) {
              // Stage this chunk. The finished columns stay untouched until reconcile,
              // so nothing partial can ever satisfy the "decompose is done" check.
              const staged = await deps.db.setDecomposeChunk(projectId, {
                chunkIndex,
                units: decomposition,
                prose,
                plan: chunkPlan,
                links: Array.isArray(links) ? links : [],   // #258: staged, merged at reconcile
              });
              console.log(
                `[curriculum-designer] decomposed chunk ${chunkIndex + 1}/${chunkPlan.length} `
                + `session=${sessionId} units=${decomposition.length} prose=${prose.length}c`,
              );
              // Progress event for a future UI ("decomposing 2 of 3"). Additive — the
              // frontend ignores unknown SSE types today.
              writeSse(res, {
                type: 'decompose_progress',
                chunkIndex,
                doneChunks: staged.doneChunks,
                totalChunks: staged.totalChunks,
                label: chunkPlan[chunkIndex] ? chunkPlan[chunkIndex].label : null,
              });
            } else {
              await deps.db.setProjectDecomposeOutput(projectId, {
                prose,
                decomposition,
                links: Array.isArray(links) ? links : [],   // #258
              });
            }
            // Client auto-fires the next architect turn (AC1). On a single-chunk run
            // that turn PROPOSES (both artifacts stored); on a multi-chunk run the gate
            // sends it to the next chunk, or to reconcile once every chunk is in.
            // AUDIT: reusing the SAME event on purpose — it is what the client already
            // auto-fires on, so multi-chunk needs zero frontend change to advance.
            writeSse(res, { type: 'source_decomposed' });
          } catch (err) {
            console.error(`[curriculum-designer] decompose store failed session=${sessionId}:`, err.message);
            writeSse(res, { type: 'proposal_error', reason: 'store_failed' });
          }
        } else if (proseOk && decompOk && !integrity.valid) {
          // Decomposer emitted a structurally-invalid decomposition → do NOT store → surface
          // loudly. Nothing stored ⇒ the next architect turn re-decomposes (route back).
          console.error(
            `[curriculum-designer] decompose produced an invalid decomposition session=${sessionId}: `
            + JSON.stringify(integrity.errors),
          );
          writeSse(res, { type: 'proposal_error', reason: 'decomposition_invalid' });
        } else {
          // Tool fired but prose or decomposition was empty — loud, never silently "decomposed".
          console.error(
            `[curriculum-designer] decompose incomplete session=${sessionId} proseOk=${proseOk} decompOk=${decompOk}`,
          );
          writeSse(res, { type: 'proposal_error', reason: 'empty_decompose' });
        }
      }
      // 'elicit' cannot happen under forced tool_choice; if it somehow does, nothing is
      // stored and the next architect turn simply re-decomposes.
    } else if (isArchitect) {
      // ── ARCHITECT: propose_curriculum → validate → persist/surface ──
      // Flag-on (OPTION A, #195 item 5): validate with the no-prose-NO-DECOMP proposal
      // validator (SHAPE-only — the prose AND the decomposition live on the project from
      // the decompose turn; dependency-completeness runs at APPROVE on the reassembled
      // whole, where both curriculum and decomposition are present). Flag-off: the full
      // validateMaster (prose + decomposition emitted inline, still required). Defensive
      // fallbacks preserve older callers/tests that only pass the no-prose validator.
      const proposeValidator = deps.decomposeSplitEnabled
        ? (deps.validateMasterProposalNoDecomp || deps.validateMasterProposal || deps.validateMaster)
        : deps.validateMaster;
      // emptyTurnCheck ON here and ONLY here: this is the turn a learner is waiting
      // on an Approve card from, so a zero-text no-tool turn is a dead stop rather
      // than "still clarifying". The intake and decompose call sites stay opt-out.
      let decision = classifyDesignTurn(result, proposeValidator, { emptyTurnCheck: true });
      // ── RE-COMMIT GUARD (#255, 2026-08-07, Taylor ruled) ──
      // An Approval-header turn that produced prose and NO tool call has told the
      // learner it is committing and then committed nothing: the draft is never
      // (re-)persisted, no Approve card renders, and the session sits at
      // design_architect with projects.master_gameplan NULL until someone notices.
      // Re-fire the SAME turn ONCE with propose_curriculum forced, exactly the way
      // the decompose turn is forced (~L1206) — the model is then structurally
      // unable to answer with prose.
      //
      // SCOPE: Approval turns only. Draft turns keep prose-with-no-tool as their
      // normal flow (Taylor 2026-08-07) — forcing there commits a plan the learner
      // has not agreed to. `proposal_error` (truncated / unparsed / empty_turn) is
      // NOT retried either: those are already loud and already surfaced.
      //
      // AUDIT: fires at most once per turn — no loop. A turn therefore costs at
      //        most TWO architect calls, never an unbounded retry chain.
      if (decision.kind === 'elicit' && isApprovalHeaderTurn(result.fullResponse)) {
        console.warn(
          `[curriculum-designer] architect approval turn ended with no tool call — `
          + `re-firing forced session=${sessionId}`,
        );
        try {
          // CARRY THE PROSE THE LEARNER JUST READ (intent-check 2026-08-07). Replaying
          // `modelMessages` unchanged would hide the Approval turn from the re-fire, so
          // the model would re-derive a plan from scratch — and any last commitment made
          // in that turn ("moved unit 3 after 5 as you asked") would be absent from the
          // plan that gets persisted. The learner would then approve a plan that is not
          // the one on their screen. Appending the turn makes the forced call COMMIT what
          // was just said rather than re-sample it.
          const recommitMessages = modelMessages.concat([
            { role: 'assistant', content: result.fullResponse },
            {
              role: 'user',
              content: '[Emit that plan now as a propose_curriculum tool call, exactly as '
                + 'described above. Do not change it and do not restate it in prose.]',
            },
          ]);
          const forcedStream = await deps.callModel(systemPrompt, recommitMessages, {
            tools: [tool],
            tool_choice: { type: 'tool', name: PROPOSE_CURRICULUM_TOOL_NAME },
            max_tokens: 32000,
          });
          const forced = await streamWithToolDetection(forcedStream, res, expectedToolName, {
            endpoint: 'architect-recommit',
            sessionId,
            startedAt: Date.now(),
          }, {
            // ARMED TOO (intent-check 2026-09-15). This looked like it sat outside the
            // brief's scope and does not: it is the same forced-tool shape as the carve,
            // and a stall here is the WORSE of the two. Everything around it is built for
            // a throw — the catch below turns one into `recommit_failed` — but a hang
            // never throws, so the handler would park forever with the professor's SSE
            // open and the project stuck at design_architect with master_gameplan NULL.
            // That is the exact silent strand the #255 re-commit guard exists to close,
            // re-opened at double the cost.
            //
            // Same constant, for the same reason as the carve: one number, one clamp,
            // one place to tune it. It is generous for a 32k propose turn rather than
            // right-sized, and generous-but-bounded beats unbounded.
            idleTimeoutMs: require('./decompose-runner.js').MODEL_STREAM_IDLE_TIMEOUT_MS,
          });
          // Keep the FIRST turn's prose: that is what the learner actually saw and what
          // persistDesignExchange writes to the transcript. Adopt only the tool call from
          // the re-fire, whose own fullResponse is empty by construction (forced tool).
          result = { ...forced, fullResponse: result.fullResponse };
          // emptyTurnCheck OFF on purpose: the forced turn emits no text BY DESIGN, so
          // leaving it on would classify every healthy re-commit as 'empty_turn' — the
          // same trap the decompose call site documents at the guard itself.
          decision = classifyDesignTurn(result, proposeValidator, { emptyTurnCheck: false });
          // NO-TOOL AFTER A FORCED CALL IS LOUD (intent-check 2026-08-07). With
          // emptyTurnCheck off, a re-fire that comes back with no tool block at all
          // (refusal, stream ending before content_block_start) classifies as 'elicit'
          // and falls straight out the bottom of this branch — nothing persisted, no SSE:
          // the EXACT silent strand this guard exists to close, now at double the cost.
          // tool_choice makes it rare, not impossible, so it gets its own loud reason
          // rather than an AUDIT comment claiming it cannot happen.
          if (decision.kind === 'elicit') {
            console.error(
              `[curriculum-designer] forced re-commit returned no tool call session=${sessionId}`,
            );
            decision = { kind: 'proposal_error', reason: 'recommit_no_tool' };
          }
        } catch (e) {
          // Loud, never a silent fall-back to 'elicit' — that IS the strand.
          console.error(
            `[curriculum-designer] forced re-commit failed session=${sessionId}:`, e.message,
          );
          // NO writeSse here: the shared `proposal_error` branch (~L1634) emits it from
          // decision.reason and also writes the empty_turn_diagnostics row. Emitting it
          // here too would send the learner two identical failures for one turn.
          decision = { kind: 'proposal_error', reason: 'recommit_failed' };
        }
      }
      // PROPOSE-TIME DEPENDENCY GATE (2026-07-31, Taylor ruled). The proposeValidator
      // above is SHAPE-only on the flag-on path, because the draft carries no
      // decomposition to check the curriculum against. That deferred dependency-
      // completeness to approve — which is loud but TERMINAL: an orphaning curriculum
      // persisted as the draft, surfaced an Approve button, 409'd on click, and left the
      // learner with no route back (hit live 2026-07-31: 8 units decomposed, 4 taught,
      // orphan_unit x4). Reassemble the stored decomposition HERE and run the same
      // check approve runs, so an unapprovable design never reaches the button.
      //
      // Flag-OFF is untouched: those drafts carry decomposition inline and
      // `deps.validateMaster` (line ~1123) already runs dependency-completeness.
      //
      // AUDIT: prose is deliberately NOT reassembled — checkDependencyCompleteness reads
      // only `decomposition` + `curriculum`. Approve still owns the prose merge and the
      // prose-non-emptiness gate; this is not a second promotion gate.
      if (decision.kind === 'proposal_ready' && deps.decomposeSplitEnabled) {
        // FAIL CLOSED if the checker is unwired — mirrors the decompose-turn integrity gate
        // (~L1033, `validator_unwired`). A typeof guard that skips the check would silently
        // re-open the exact propose→approve-409 dead-end this gate exists to close, and it
        // would do so on the path where a caller forgot to wire a dep — the one place a
        // silent skip is least likely to be noticed.
        const depCheck = typeof deps.checkDependencyCompleteness === 'function'
          ? deps.checkDependencyCompleteness
          : () => ({ valid: false, errors: [{ code: 'dependency_checker_unwired' }] });
        let storedDecomp = null;
        let readFailed = false;
        try {
          storedDecomp = await deps.db.getProjectDecomposition(projectId);
        } catch (e) {
          // FAIL LOUD (Taylor ruled 2026-07-31). The old fail-soft here let the Architect
          // propose blind and pushed the failure to approve — the dead-end this gate
          // exists to close. Mirrors approve's 503 posture: a plan we cannot verify never
          // gets an Approve button.
          console.error(`[curriculum-designer] decomposition read failed session=${sessionId} project=${projectId}:`, e.message);
          readFailed = true;
        }
        // AUDIT: this gate must NEVER early-return. `persistDesignExchange` runs AFTER
        // this whole branch (~L1225) and writes the learner-visible turn to `messages`;
        // returning here would surface the error but silently drop the Architect's turn
        // from the transcript. Downgrade the decision instead and fall through.
        if (readFailed) {
          writeSse(res, { type: 'proposal_error', reason: 'decomposition_unavailable' });
          decision.kind = 'dependency_gate_failed';
        }
        // A genuinely ABSENT decomposition gets its OWN terminal signal, not a fall-through.
        // AUDIT (intent-check 2026-07-31): falling through with [] looked like the friendlier
        // option — it reports a real curriculum_unit_not_in_decomposition per unit. But the
        // schema requires curriculum minItems 1 and units minItems 1, so with an empty
        // decomposition NO shape-valid curriculum can ever satisfy the check. The Architect
        // can only edit the curriculum, so it would retry forever against an unsatisfiable
        // gate — strictly worse than the single approve-409 this case gets today. Reachable
        // via a flag-on project with no source file (sourcePresent false ⇒ no decompose turn
        // ⇒ nothing stored).
        if (decision.kind === 'proposal_ready'
            && !(Array.isArray(storedDecomp) && storedDecomp.length > 0)) {
          console.error(`[curriculum-designer] no stored decomposition to check against session=${sessionId} project=${projectId}`);
          writeSse(res, { type: 'proposal_error', reason: 'decomposition_missing' });
          decision.kind = 'dependency_gate_failed';
        }
        if (decision.kind === 'proposal_ready') {
          // ONE OWNER (intent-check 2026-07-31): the root schema is additionalProperties:true
          // and the no-decomp propose validator only DELETES `decomposition` from properties,
          // so an Architect that emits one inline passes shape unvalidated. Approve prefers an
          // inline decomposition over the stored one (server.js ~L6108 only reads stored when
          // the draft lacks it) — so leaving it would let this gate and approve validate
          // DIFFERENT decompositions and disagree, which defeats the gate. Strip it: the
          // Decomposer is the sole owner of the decomposition on the flag-on path.
          const { decomposition: _discarded, ...draftNoDecomp } = decision.draft;
          decision.draft = draftNoDecomp;
          const merged = { ...draftNoDecomp, decomposition: storedDecomp };
          const dep = depCheck(merged);
          if (!dep.valid) {
            console.error(
              `[curriculum-designer] proposal failed dependency-completeness session=${sessionId} `
              + `errors=${JSON.stringify(dep.errors)}`,
            );
            // Same posture as proposal_invalid: do NOT persist the draft. A curriculum that
            // cannot be approved must never become the draft, or the learner is back in the
            // dead-end. Downgrade rather than return — see the persist AUDIT above.
            // `units` = the closed legal set for repair. storedDecomp is the SAME
            // decomposition this gate just judged against, so the Architect is told the
            // rule and the options in one message rather than only the violation.
            writeSse(res, {
              type: 'proposal_invalid',
              errors: dep.errors,
              units: legalUnitsForRepair(storedDecomp),
            });
            decision.kind = 'dependency_gate_failed';
          }
        }
      }
      if (decision.kind === 'proposal_ready') {
        // Persist the valid draft on the design session row. MUST pass phase to
        // avoid clobbering it (updateSession writes gameplan+phase together).
        try {
          // #315: CARRY THE LEARNER'S PLAN EDITS ACROSS THE RE-PROPOSE. This write
          // replaces the gameplan wholesale, so without the carry-over a learner who
          // cuts three cards and then keeps chatting watches the Architect silently
          // restore all three — and approve promotes the un-edited plan. The overrides
          // are a DELTA of keys, so they re-apply to the new draft on their own, and
          // applyOverrides discards any key the re-carve no longer has.
          const draft = session && session.gameplan && session.gameplan.learner_plan_overrides
            ? { ...decision.draft, learner_plan_overrides: session.gameplan.learner_plan_overrides }
            : decision.draft;
          await deps.db.updateSession({ sessionId, gameplan: draft, phase: DESIGN_ARCHITECT_PHASE });
        } catch (err) {
          console.error(`[curriculum-designer] draft persist failed session=${sessionId}:`, err.message);
        }
        writeSse(res, {
          type: 'proposal_ready',
          curriculum: decision.draft.curriculum,
          scope: decision.draft.scope,
        });
      } else if (decision.kind === 'proposal_invalid') {
        // Do NOT persist — a broken curriculum must never become the draft that
        // approve promotes. Surface so the conversation refines it (F1/F3).
        //
        // LEGAL-SET FOR REPAIR (2026-08-05). Two different sources by flag state:
        //   flag OFF — the Architect emits the decomposition inline, so the draft has it.
        //   flag ON  — the Decomposer owns it and the draft carries none, so read stored.
        // The dependency gate above never ran on this path (it is proposal_ready-only),
        // so storedDecomp is not in scope here and this is its own read.
        let repairUnits = legalUnitsForRepair(decision.draft && decision.draft.decomposition);
        if (repairUnits.length === 0 && deps.decomposeSplitEnabled) {
          try {
            repairUnits = legalUnitsForRepair(await deps.db.getProjectDecomposition(projectId));
          } catch (e) {
            // FAIL-SOFT here, unlike the dependency gate's deliberate fail-loud at
            // ~L1345. That gate decides whether an Approve button appears, so a read it
            // cannot trust must block. This read only ENRICHES an error the learner is
            // already being shown; escalating it would replace a repairable rejection
            // with a hard error and re-open the dead-end this fix closes. Degrades to
            // the pre-fix message (errors, no legal set).
            console.error(
              `[curriculum-designer] repair unit-list read failed session=${sessionId} `
              + `project=${projectId}:`, e.message,
            );
          }
        }
        writeSse(res, { type: 'proposal_invalid', errors: decision.errors, units: repairUnits });
      } else if (decision.kind === 'proposal_error') {
        // LOUD-truncation guard (todo #158): the proposal turn was cut off at the
        // output cap (reason 'truncated') or emitted unparseable tool JSON
        // ('unparsed'). Do NOT persist. Surface loudly so the learner sees a real
        // failure + retry path instead of the Architect appearing to chat forever.
        // AUDIT: 'truncated' on a large source will RE-truncate on retry until the
        //        decompose-out-of-propose split lands (todo #158 part 2) — the
        //        client copy says so rather than implying a transient blip.
        console.error(
          `[curriculum-designer] proposal ${decision.reason} session=${sessionId} `
          + `stop_reason=${result.stopReason} toolDetected=${result.toolDetected}`,
        );
        // INSTRUMENT the empty-turn case into the EXISTING empty_turn_diagnostics
        // table (migration 052, generic `agent` column — A3 already writes 'agent3').
        // Render's logs roll off, and the only honest measure of whether this guard
        // fires often (and whether the learner's retry recovers) is a durable row.
        // Fire-and-forget: a diag failure never touches the learner, who already has
        // the loud error + retry button.
        // AUDIT: the isValidSessionId(...) ?: null conversion is REQUIRED — migration
        //        052's FK (session_id → sessions ON DELETE SET NULL) 23503-rejects a
        //        malformed id, and recordEmptyTurnDiag swallows that to stderr, so the
        //        row would silently vanish. Same guarantee server.js's A3 writer honors.
        if (decision.reason === 'empty_turn' && typeof deps.db.recordEmptyTurnDiag === 'function') {
          const validId = typeof deps.isValidSessionId === 'function'
            ? deps.isValidSessionId(sessionId)
            : false;
          deps.db.recordEmptyTurnDiag({
            sessionId: validId ? sessionId : null,
            agent: 'master_architect',
            stopReason: result.stopReason,
            outputTokens: result.outputTokens ?? null,
            inputTokens: result.inputTokens ?? null,
            model: deps.DESIGN_MODEL ?? null,
            thinkingBlockSeen: null,
            textDeltaCount: result.textDeltaCount ?? null,
            latencyMs: Date.now() - turnStartMs,
            endLoopDetected: null,
            metadata: { phase, projectId, responseChars: (result.fullResponse || '').length },
          });
        }
        writeSse(res, { type: 'proposal_error', reason: decision.reason });
      }
      // 'elicit' (F-S3/F4) → architect still clarifying; nothing to persist.
    } else {
      // ── INTAKE: intake_complete → flip phase → signal handoff ──
      if (result.toolDetected) {
        // F-S3 ordering: flip phase FIRST; only signal handoff if the write
        // succeeds — never strand the learner between agents.
        try {
          await deps.db.updateSessionPhase({ sessionId, phase: DESIGN_ARCHITECT_PHASE });
          writeSse(res, { type: 'intake_complete' }); // → client auto-fires the architect turn (AC-S2)
        } catch (err) {
          console.error(`[curriculum-designer] phase flip failed session=${sessionId}:`, err.message);
          writeSse(res, { type: 'error', error: 'handoff_failed' });
        }
      }
      // else → intake still eliciting; the streamed text WAS the intake talking.
    }

    // Persist the conversational turn. SKIP the decompose turn: it's a background
    // forced-tool transformation with no learner-visible text (fullResponse is empty)
    // and its trigger is a synthetic primer, not learner input — persisting it would
    // write an empty exchange (and would need a new messages_agent_check label, which
    // has caused persist-drift before). The prose is durably stored on the project.
    if (!decomposeMode) {
      persistDesignExchange(deps, {
        sessionId,
        messages, // original (NOT modelMessages) — the synthetic primer is never persisted
        fullResponse: result.fullResponse,
        systemPromptChars: systemPrompt.length,
        consent: consentResearch,
        testerName,
        agent: isArchitect ? 'master_architect' : 'master_intake',
      });
    }
  } catch (err) {
    // A STALL GETS ITS OWN LOG LINE, not the generic one. Both end the same way for the
    // professor (an 'error' SSE and a retry), but in the logs "the model went quiet for
    // three minutes and we cut it off" and "something threw" are different
    // investigations, and the first one is the expensive one to misread as the second.
    // The SSE payload is deliberately unchanged: the client's error copy is not in this
    // change's surface, and an unknown reason string would render as nothing at all.
    if (err instanceof StreamIdleTimeoutError) {
      console.error(
        `[curriculum-designer] design turn ABORTED on stream stall session=${sessionId} `
        + `idle_budget=${err.idleMs}ms streamed=${err.streamedMs}ms events=${err.events} `
        + `max_gap=${err.maxGapMs}ms`,
      );
    } else {
      console.error(`[curriculum-designer] handler failed session=${sessionId}:`, err.message);
    }
    try { writeSse(res, { type: 'error', error: 'handler_failed' }); } catch (e) { /* closed */ }
  } finally {
    try { writeSse(res, { type: 'done' }); res.end(); } catch (e) { /* closed */ }
  }
}

module.exports = {
  DESIGN_PHASE,
  DESIGN_ARCHITECT_PHASE,
  DESIGN_PHASES,
  INTAKE_COMPLETE_TOOL_NAME,
  PROPOSE_CURRICULUM_TOOL_NAME,
  classifyDesignTurn, // exported for unit tests
  streamWithToolDetection, // exported for unit tests (the idle watchdog, 2026-09-15)
  StreamIdleTimeoutError,  // exported for unit tests — and it is the only signal a
                           // stall leaves, since an aborted SDK stream ends cleanly
  isApprovalHeaderTurn, // exported for unit tests (#255 re-commit guard, 2026-08-07)
  legalUnitsForRepair, // exported for unit tests (repair legal-set projection, 2026-08-05)
  buildDesignContextBlock, // exported for unit tests (source-presence signal, 2026-07-22)
  // #256: shared with lib/decompose-runner.js, the headless at-creation Decomposer.
  // Exported rather than duplicated so the two routes can never drift — the reconcile
  // instruction in particular IS orchestration (it is appended in code, not in Scott's
  // prompt file), so a second copy of it would be a second thing to keep in sync.
  RECONCILE_INSTRUCTION,
  loadDesignPrompt: loadPrompt,
  buildFormIntakeSummary, // form-intake mode (todo #162) — pure, unit-tested
  handleDesignChat,
};
