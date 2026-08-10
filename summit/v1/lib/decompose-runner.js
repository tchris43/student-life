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

const { planChunks } = require('./source-truncate.js');
const {
  buildDesignContextBlock,
  RECONCILE_INSTRUCTION,
  loadDesignPrompt,
} = require('./curriculum-designer.js');

const DECOMPOSE_SOURCE_TOOL_NAME = 'decompose_source';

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
// extractToolInput — pull the forced tool call's input out of an Anthropic message.
// -----------------------------------------------------------------------------
// Returns null on anything unexpected (no tool block, wrong tool, truncation). A null
// is always a loud caller-side failure here, never a silent empty carve.
function extractToolInput(message, toolName) {
  if (!message || !Array.isArray(message.content)) return null;
  // AUDIT: a max_tokens stop lands here as a MISSING tool block, not a partial one —
  // Anthropic does not emit a truncated tool_use. Checking stop_reason as well keeps
  // the log honest about WHY the block is absent (truncation vs. the model declining).
  const block = message.content.find((c) => c && c.type === 'tool_use' && c.name === toolName);
  if (!block || !block.input || typeof block.input !== 'object') return null;
  return block.input;
}

// -----------------------------------------------------------------------------
// runProjectDecompose({ projectId, userId, deps }) → { ran, reason?, units?, chunks? }
// -----------------------------------------------------------------------------
// NEVER throws. Every failure path returns { ran: false, reason } and logs; the design
// handler's gate is the backstop for all of them.
async function runProjectDecompose({ projectId, userId, deps, logger = console }) {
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

    const basePrompt = loadDesignPrompt('agent_master_decomposer.md');
    // AUDIT: the PUBLISHED prompt, never a dev draft. A draft is resolved from the
    //        caller's browser cookie in server.js and there is no browser here. This
    //        matters for Scott specifically — his sessions run drafts, so a Decomposer
    //        change he has only drafted will NOT be exercised by this background run
    //        until he publishes.
    if (!basePrompt) return { ran: false, reason: 'no_prompt' };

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
        reconcileMode: false, logger,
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

    // ---- Store (atomic — prose + decomposition + links in one UPDATE) --------
    try {
      await deps.db.setProjectDecomposeOutput(projectId, {
        prose: finalProse,
        decomposition: finalUnits,
        links: Array.isArray(finalLinks) ? finalLinks : [],
      });
    } catch (e) {
      logger.error(`[decompose-runner] store failed project=${projectId}:`, e.message);
      return { ran: false, reason: 'store_failed' };
    }

    logger.log(
      `[decompose-runner] decomposed project=${projectId} units=${finalUnits.length} `
      + `links=${Array.isArray(finalLinks) ? finalLinks.length : 0} `
      + `chunks=${multi ? chunkPlan.length : 1} prose=${finalProse.length}c `
      + `in ${Date.now() - startedAt}ms`,
    );
    return { ran: true, units: finalUnits.length, chunks: multi ? chunkPlan.length : 1 };
  } catch (e) {
    // Belt-and-suspenders: this runs detached from any request, so an escaped throw
    // would be an unhandled rejection that can take the process down.
    logger.error(`[decompose-runner] unexpected failure project=${projectId}:`, e && e.message);
    return { ran: false, reason: 'unexpected_error' };
  } finally {
    _inFlight.delete(projectId);
  }
}

// -----------------------------------------------------------------------------
// runOneTurn — one forced decompose_source call. Returns { ok, payload | reason }.
// -----------------------------------------------------------------------------
async function runOneTurn({
  deps, userId, projectId, basePrompt, chunkWindow, carryForwardUnits, reconcileMode, logger,
}) {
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

  let message;
  try {
    message = await deps.callModelWithTool(
      basePrompt + contextBlock,
      [{ role: 'user', content: DECOMPOSE_USER_MESSAGE }],
      {
        name: DECOMPOSE_SOURCE_TOOL_NAME,
        description: 'Decompose this source: emit BOTH the teaching material '
          + '(decomposed_source_material) AND the structured decomposition (every unit with '
          + 'unit_id, label, depends_on, its canonical_branch and its leaves), plus the '
          + 'build-layer links between units. Do NOT sequence a curriculum — that is the '
          + 'Architect\'s job, later, from what you produce here.',
        input_schema: deps.DECOMPOSE_SOURCE_TOOL_SCHEMA,
      },
      {
        tool_choice: { type: 'tool', name: DECOMPOSE_SOURCE_TOOL_NAME },
        max_tokens: 32000,
        endpoint: 'decompose-runner',
      },
    );
  } catch (e) {
    logger.error(`[decompose-runner] model call failed project=${projectId}:`, e.message);
    return { ok: false, reason: 'model_failed' };
  }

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
    return { ok: false, reason: 'empty_decompose' };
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
    return { ok: false, reason: 'decomposition_invalid' };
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
      const r = await runProjectDecompose({ projectId, userId, deps, logger });
      if (!r.ran && r.reason !== 'already_decomposed' && r.reason !== 'no_source') {
        logger.error(`[decompose-runner] background run did not complete project=${projectId} reason=${r.reason}`);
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
  scheduleProjectDecompose,
  extractToolInput,      // exported for unit tests
  DECOMPOSE_USER_MESSAGE,
  DEBOUNCE_MS,
};
