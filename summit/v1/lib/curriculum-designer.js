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

const path = require('path');
const fs = require('fs');
const firstSessionProbe = require('./first-session-probe.js');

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
const INTAKE_COMPLETE_TOOL_NAME = 'intake_complete';
const PROPOSE_CURRICULUM_TOOL_NAME = 'propose_curriculum';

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
// Pure + exported so the branch logic is unit-tested without streaming.
// -----------------------------------------------------------------------------
function classifyDesignTurn({ toolDetected, toolInputParsed, stopReason }, validateMasterFn) {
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
// streamWithToolDetection — consume the Anthropic SDK stream, forward text as
// 'token' SSE, accumulate the named tool_use input. Copied from probe-chat.js's
// proven version (SDK Stream → toReadableStream()/getReader(); each reader chunk
// is one complete re-framed JSON event).
// -----------------------------------------------------------------------------
async function streamWithToolDetection(anthropicStream, res, expectedToolName) {
  const readable = anthropicStream.toReadableStream();
  const reader = readable.getReader();
  const decoder = new TextDecoder();

  let fullResponse = '';
  let toolDetected = false;
  let toolInputRaw = '';
  let toolInputParsed = null;
  let stopReason = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });

    let evt;
    try { evt = JSON.parse(chunk); } catch (e) { continue; }

    if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta') {
      fullResponse += evt.delta.text;
      writeSse(res, { type: 'token', content: evt.delta.text });
    } else if (evt.type === 'content_block_start'
               && evt.content_block?.type === 'tool_use'
               && evt.content_block?.name === expectedToolName) {
      toolDetected = true;
      toolInputRaw = '';
    } else if (evt.type === 'content_block_delta'
               && evt.delta?.type === 'input_json_delta'
               && toolDetected && toolInputParsed === null) {
      toolInputRaw += evt.delta.partial_json || '';
    } else if (evt.type === 'content_block_stop' && toolDetected && toolInputParsed === null) {
      try {
        toolInputParsed = JSON.parse(toolInputRaw || '{}');
      } catch (e) {
        console.error(`[curriculum-designer] tool input parse failed: ${e.message} raw=${toolInputRaw}`);
      }
    } else if (evt.type === 'message_delta' && evt.delta?.stop_reason) {
      stopReason = evt.delta.stop_reason;
    }
  }

  return { fullResponse, toolDetected, toolInputRaw, toolInputParsed, stopReason };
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
async function buildDesignContextBlock(deps, { userId, projectId, priorDraft, includeSource }) {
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
    } catch (e) { /* AC2: source-less design — sourceText stays null */ }
    // PROBE-FIRST (2026-07-21): when a diagnostic probe ran BEFORE this design step
    // (probe-first routing), its findings live as a project-scoped learner memory.
    // Feed them to the Architect so the arc is designed informed by the learner's
    // gaps. Architect-only — the Intake path (includeSource=false) is untouched.
    try {
      const mems = await deps.db.listProjectMemories({ userId, projectId, scope: 'project', limit: 20 });
      probeFindings = firstSessionProbe.extractProbeFindings(mems);
    } catch (e) { /* no findings → design proceeds without them (no probe ran) */ }
  }

  const context = {
    project_id: projectId,
    scope_description: scope,
    source_material_present: sourceMaterialPresent, // presence signal for BOTH stages
    source_filenames: sourceFilenames,              // filenames only — never raw content here
    source_material: includeSource ? sourceText : null, // Intake gets scope, not raw source
    prior_draft: includeSource ? (priorDraft || null) : null, // draft only matters to the Architect
  };
  // Architect-only field.
  if (includeSource) context.learner_diagnostic = probeFindings;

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
      + (probeFindings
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
    try {
      await deps.db.insertSessionStub({
        sessionId,
        userId: req.user_id,
        isBypassSession: false,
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

  // Prompt + tool by stage. draftArchitect/draftIntake = admin dev-draft when the
  // caller's browser is opted into DEV mode (cookie-gated, resolved in server.js);
  // else undefined → published prompts/agent_master_{architect,intake}.md.
  const basePrompt = isArchitect
    ? (deps.draftArchitect || loadPrompt('agent_master_architect.md'))
    : (deps.draftIntake || loadPrompt('agent_master_intake.md'));
  const contextBlock = await buildDesignContextBlock(deps, {
    userId: req.user_id,
    projectId,
    priorDraft: session.gameplan || null,
    includeSource: isArchitect,
  });
  const systemPrompt = basePrompt + contextBlock;

  const tool = isArchitect
    ? {
        name: PROPOSE_CURRICULUM_TOOL_NAME,
        description:
          'Propose the project curriculum (the master gameplan) when you have gathered enough — goal, standard of mastery, number of sessions, and depth — and can lay out a dependency-ordered session arc. Emit the full master_gameplan: scope, standard_of_mastery, decomposition (every unit with depends_on), curriculum (ordered sessions naming their units), decomposed_source_material, completion. Every curriculum unit must exist in decomposition; never sequence a unit before its dependencies; do not leave any decomposed unit untaught.',
        input_schema: deps.PROPOSE_CURRICULUM_TOOL_SCHEMA,
      }
    : INTAKE_COMPLETE_TOOL;
  const expectedToolName = isArchitect ? PROPOSE_CURRICULUM_TOOL_NAME : INTAKE_COMPLETE_TOOL_NAME;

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

  try {
    const stream = await deps.callModel(systemPrompt, modelMessages, {
      tools: [tool],
      // AUDIT (2026-07-18): STOPGAP. The propose_curriculum tool input carries the
      // ENTIRE decomposed_source_material inline (the full verse-by-verse source
      // text + every unit), so on a large source the tool JSON alone can approach/
      // exceed 8192 output tokens. When it does, the stream truncates at
      // stop_reason=max_tokens mid-tool-JSON → no content_block_stop → toolInputParsed
      // stays null → classifyDesignTurn silently degrades to 'elicit' → the plan is
      // built in-model, narrated as prose ("let me lock the design…"), but never
      // emitted as a proposal the UI can approve. Repro: Scott session
      // c884ff18-b525-4eb8-9a20-79c45e59ecb8 (Isaiah 33–35). Raised to 32000 (opus-4-6
      // ceiling) as a stopgap. REAL FIX = split source decomposition out of
      // propose_curriculum so the tool payload is small — see the todo/plan.
      max_tokens: 32000,
    });
    const result = await streamWithToolDetection(stream, res, expectedToolName);

    if (isArchitect) {
      // ── ARCHITECT: propose_curriculum → validate → persist/surface (unchanged) ──
      const decision = classifyDesignTurn(result, deps.validateMaster);
      if (decision.kind === 'proposal_ready') {
        // Persist the valid draft on the design session row. MUST pass phase to
        // avoid clobbering it (updateSession writes gameplan+phase together).
        try {
          await deps.db.updateSession({ sessionId, gameplan: decision.draft, phase: DESIGN_ARCHITECT_PHASE });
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
        writeSse(res, { type: 'proposal_invalid', errors: decision.errors });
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

    persistDesignExchange(deps, {
      sessionId,
      messages, // original (NOT modelMessages) — the synthetic primer is never persisted
      fullResponse: result.fullResponse,
      systemPromptChars: systemPrompt.length,
      consent: consentResearch,
      testerName,
      agent: isArchitect ? 'master_architect' : 'master_intake',
    });
  } catch (err) {
    console.error(`[curriculum-designer] handler failed session=${sessionId}:`, err.message);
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
  buildDesignContextBlock, // exported for unit tests (source-presence signal, 2026-07-22)
  buildFormIntakeSummary, // form-intake mode (todo #162) — pure, unit-tested
  handleDesignChat,
};
