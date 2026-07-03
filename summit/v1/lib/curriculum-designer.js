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

// Phase carried by a design-session row. Any session with this phase routes to
// handleDesignChat (server.js dispatch), regardless of profile state.
const DESIGN_PHASE = 'design';
const DESIGN_PHASES = new Set([DESIGN_PHASE]);

// The tool name the Architect calls to emit a proposed curriculum. The
// input_schema (= schemas/master_gameplan.json) is passed in via deps so there
// is one source of truth (server.js builds PROPOSE_CURRICULUM_TOOL).
const PROPOSE_CURRICULUM_TOOL_NAME = 'propose_curriculum';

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
//
// Pure + exported so the branch logic is unit-tested without streaming.
// -----------------------------------------------------------------------------
function classifyDesignTurn({ toolDetected, toolInputParsed }, validateMasterFn) {
  if (!toolDetected || toolInputParsed == null) {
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
// persistDesignExchange — fire-and-forget transcript write for one design turn.
// Mirrors persistProbeExchange (probe-chat.js). Consent sourced per-account.
// -----------------------------------------------------------------------------
function persistDesignExchange(deps, { sessionId, messages, fullResponse, systemPromptChars, consent, testerName }) {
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
      agent: 'master_architect',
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
async function buildDesignContextBlock(deps, { userId, projectId, priorDraft }) {
  let scope = null;
  let sourceText = null;
  try {
    const project = await deps.db.getProject(userId, projectId);
    scope = project ? project.scopeDescription : null;
  } catch (e) { /* scope stays null */ }
  try {
    sourceText = await deps.db.getProjectSourceText(projectId);
  } catch (e) { /* AC2: source-less design — sourceText stays null */ }

  const context = {
    project_id: projectId,
    scope_description: scope,
    source_material: sourceText, // null → source-less design (AC2)
    prior_draft: priorDraft || null, // the last VALID proposed curriculum, if any
  };
  return `\n\n--- DESIGN CONTEXT ---\n${JSON.stringify(context, null, 2)}\n--- END OF DESIGN CONTEXT ---`;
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

  // -- Build the Architect turn --
  // deps.draftArchitect = admin dev-draft when the caller's browser is opted into
  // DEV mode (cookie-gated, resolved in server.js); else undefined → published
  // prompts/agent_master_architect.md. Lets Scott test a prompt edit live.
  const basePrompt = deps.draftArchitect || loadPrompt('agent_master_architect.md');
  const contextBlock = await buildDesignContextBlock(deps, {
    userId: req.user_id,
    projectId,
    priorDraft: session.gameplan || null,
  });
  const systemPrompt = basePrompt + contextBlock;

  const proposeTool = {
    name: PROPOSE_CURRICULUM_TOOL_NAME,
    description:
      'Propose the project curriculum (the master gameplan) when you have gathered enough — goal, standard of mastery, number of sessions, and depth — and can lay out a dependency-ordered session arc. Emit the full master_gameplan: scope, standard_of_mastery, decomposition (every unit with depends_on), curriculum (ordered sessions naming their units), decomposed_source_material, completion. Every curriculum unit must exist in decomposition; never sequence a unit before its dependencies; do not leave any decomposed unit untaught.',
    input_schema: deps.PROPOSE_CURRICULUM_TOOL_SCHEMA,
  };

  openSse(res);

  try {
    const stream = await deps.callModel(systemPrompt, messages, {
      tools: [proposeTool],
      max_tokens: 8192,
    });
    const result = await streamWithToolDetection(stream, res, PROPOSE_CURRICULUM_TOOL_NAME);

    const decision = classifyDesignTurn(result, deps.validateMaster);

    if (decision.kind === 'proposal_ready') {
      // Persist the valid draft on the design session row. MUST pass phase to
      // avoid clobbering it (updateSession writes gameplan+phase together).
      try {
        await deps.db.updateSession({ sessionId, gameplan: decision.draft, phase: DESIGN_PHASE });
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
    }
    // 'elicit' → nothing to persist; the streamed text was the designer talking.

    persistDesignExchange(deps, {
      sessionId,
      messages,
      fullResponse: result.fullResponse,
      systemPromptChars: systemPrompt.length,
      consent: consentResearch,
      testerName,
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
  DESIGN_PHASES,
  PROPOSE_CURRICULUM_TOOL_NAME,
  classifyDesignTurn, // exported for unit tests
  handleDesignChat,
};
