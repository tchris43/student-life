// =====================================================================
// Fluency Mode — Drill Runtime (Spec C — Drill Runtime; TD1 + TD2).
// =====================================================================
// Wires Scott's standalone drill prompt to the substrate: assembles the first-
// message context (TD1), exposes the five tool verbs the prompt calls (TD2),
// streams the drill over SSE, persists the exchange. Mirrors lib/probe-chat.js.
//
// CONSOLIDATE-ONLY v1. The originate-cold-leaf surface (slice-2 half) + source-
// material pre-inject (T11) are TOOL-DISPATCHdeferred; entitlement is a stub (Spec D). The
// whole runtime is LATENT until the encoding record populates (Scott's A5 + A2,
// behind FLUENCY_ENCODING_ENABLED) and the v1 prompt is live-tested.
//
// The load-bearing piece is the  LOOP (runDrill): unlike Probe's
// single-expected-tool phase signal, the drill fires MULTIPLE tools mid-
// conversation (tool_choice:auto) as side-effect logs — a manual agentic loop
// with tool_result round-trips. See notes/plans/fluency_drill_runtime_plan.md.
// =====================================================================
'use strict';

const { isFlagOn } = require('./feature-flags.js');  // one flag reader: 1/true/yes/on all mean on

const fs = require('fs');
const path = require('path');
const { buildQueue } = require('./fluency-queue.js');
const { ownsScope, validScope, scopeIdOf } = require('./fluency-scope.js');
const { isUploadScopeId } = require('./fluency-upload.js');
// #283 — the deterministic drill loop. Required unconditionally (it is cheap and
// pure at load); whether it RUNS is the FLUENCY_DETERMINISTIC_DRILL flag below.
const { runDeterministicDrill } = require('./fluency-drill-deterministic.js');
// #324 — the rung ladder, dark behind its own flag.
const {
  buildLadder, escalationEnabled, LEVEL,
} = require('./fluency-escalation.js');
// #282 — one row per generation that never reached the learner (migration 083).
const { recordGenerationFailure, PHASE } = require('./generation-failures.js');
// Cost/latency capture only (migration 066) — fire-and-forget telemetry with no
// bearing on drill behavior, so it's required directly rather than deps-injected.
const tokenUsage = require('../token-usage.js');

// Scott's drill prompt. Lives at prompts/agent_fluency_drill.md so the admin
// panel can view/edit/publish it (agent key 'agent_fluency_drill'). Read per
// request so Scott can iterate without a restart.
// AUDIT: loads the file directly (not via the server draft-override), so a
// "Save dev draft" in admin won't hot-swap this runtime — only Publish (which
// writes the live prompts/agent_fluency_drill.md) takes effect here.
const DRILL_PROMPT_PATH = path.join(
  __dirname, '..', 'prompts', 'agent_fluency_drill.md',
);
function loadDrillPrompt() {
  return fs.readFileSync(DRILL_PROMPT_PATH, 'utf8');
}

// Runaway guard: a prompt that keeps calling tools would loop forever. Cap tool
// round-trips per learner turn. [SCOTT/#50 not relevant — engineering ceiling.]
const MAX_TOOL_HOPS = 8;
const TOP_N = 10; // queue depth injected into context (D1a) [#50-tunable]

// -----------------------------------------------------------------------------
// SSE helpers (mirror probe-chat)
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
// TD2 — the tool surface the drill prompt calls.
//
// input_schema kept FLAT (no nested objects, no top-level allOf) per Anthropic
// tool-schema constraints. Enums align EXACTLY with the scorer: assistance_level
// ∈ fluency-strength config keys (none/operational/conceptual); outcome's fail
// value ∈ isFailure(). A drift here = reps that silently earn no half-life growth.
// -----------------------------------------------------------------------------
const TOOL_NAMES = {
  LOG_REP: 'log_rep',
  EMIT_SPEED_ITEM: 'emit_speed_item',
  WRITE_TRACE: 'write_trace',
  SHARPEN: 'sharpen',
  SET_PARTIAL: 'set_partial',
  GET_CANONICAL: 'get_canonical',
};

const DRILL_TOOLS = [
  {
    name: TOOL_NAMES.LOG_REP,
    description: 'Log one generative drill rep on a node, after the learner produces '
      + '(or fails to produce). outcome is binary; a conceptual nudge is a weak pass '
      + '(outcome=pass, assistance_level=conceptual), never a fail. Multiple reps per '
      + 'node per turn are allowed — call once per rep.',
    input_schema: {
      type: 'object',
      properties: {
        node_key: { type: 'string', description: 'The node key from the DRILL QUEUE (e.g. p3) — not a UUID.' },
        assistance_level: {
          type: 'string',
          enum: ['none', 'operational', 'conceptual'],
          description: 'How much assistance the rep needed. none = unaided; operational = '
            + 'a sequencing/organization nudge; conceptual = a pointer at the concept (weak pass).',
        },
        latency_ms: { type: 'integer', description: 'Time to produce, in ms, if measured.' },
        outcome: {
          type: 'string',
          enum: ['pass', 'fail'],
          description: 'Produced (pass) or genuine non-production (fail).',
        },
      },
      required: ['node_key', 'assistance_level', 'outcome'],
    },
  },
  // AUDIT (#81/TD4, resolved 2026-07-03): v1 lets the agent supply `correct`,
  // following Scott's prompt. When the speed-round slice (TD4) lands, speed-item
  // correctness is rendered by the DETERMINISTIC embedding checker (tight cosine
  // for conceptual links, strict key-match for terminal) — NOT the agent. This
  // tool's `correct` becomes checker-supplied then; the agent-judged path is v1.
  {
    name: TOOL_NAMES.EMIT_SPEED_ITEM,
    description: 'Record one speed-round item (timed production). Correctness gates speed: '
      + 'a fast wrong answer scores zero automaticity.',
    input_schema: {
      type: 'object',
      properties: {
        node_key: { type: 'string', description: 'The node key from the DRILL QUEUE (e.g. p3).' },
        latency_ms: { type: 'integer', description: 'Time to produce, in ms.' },
        correct: { type: 'boolean' },
      },
      required: ['node_key', 'correct'],
    },
  },
  {
    name: TOOL_NAMES.WRITE_TRACE,
    description: "Write the learner's REGENERATED reasoning back as the node's new trace "
      + 'after a repair (they articulated both the error and the fix). Their own words, never yours.',
    input_schema: {
      type: 'object',
      properties: {
        node_key: { type: 'string', description: 'The node key from the DRILL QUEUE (e.g. p3).' },
        regenerated_reasoning: { type: 'string' },
      },
      required: ['node_key', 'regenerated_reasoning'],
    },
  },
  {
    name: TOOL_NAMES.SHARPEN,
    description: "Store the learner's sharpened load-bearing link — their own tightest "
      + 'phrasing of one link, converged through reps. Never authored phrasing; the sharp '
      + "form is always the learner's own production.",
    input_schema: {
      type: 'object',
      properties: {
        node_key: { type: 'string', description: 'The node key from the DRILL QUEUE (e.g. p3).' },
        link_key: { type: 'string', description: 'Stable identifier for the load-bearing link.' },
        sharp_sentence: { type: 'string', description: "The learner's own sharpest phrasing." },
        cue: { type: 'string', description: 'The speed-round question that will elicit this link under the clock (e.g. "what load-bearing link connects the indictment to the call to repentance?"). Stored for the speed round; optional.' },
      },
      required: ['node_key', 'link_key', 'sharp_sentence'],
    },
  },
  // #251 follow-up (Taylor 2026-08-07, ruling: "only the node being drilled right
  // now"). Drill v7.0's cards read the learner's production against the node's
  // canonical_text and quote it back on a miss — but canonical_text is deliberately
  // NOT rendered into the queue payload, because the canonical IS the answer and a
  // queue line carries ~10 of them for nodes the learner hasn't been asked about yet.
  // Handing it over one node at a time, on request, is the same guarantee enforced in
  // CODE rather than by prompt discipline: one call = one node, validated against
  // nodeIndex, and the reveal is a visible event in the tool log instead of an
  // invisible property of the context window.
  {
    name: TOOL_NAMES.GET_CANONICAL,
    description: "Fetch the source's own form for the ONE node you are cueing right now — "
      + 'the text you check the learner\'s production against, and quote back if it '
      + "doesn't come. Call it for the node you are about to cue, never ahead for the "
      + 'queue. Returns nothing to the learner; showing it is your decision, governed by '
      + 'the card.',
    input_schema: {
      type: 'object',
      properties: {
        node_key: { type: 'string', description: 'The node key from the DRILL QUEUE (e.g. p3) — the node you are cueing now.' },
      },
      required: ['node_key'],
    },
  },
  {
    name: TOOL_NAMES.SET_PARTIAL,
    description: 'Flag a leaf partial when consolidating/originating it reveals it needs '
      + 'structural support that was never built. Do the job as far as it honestly goes; '
      + 'do not eject the learner.',
    input_schema: {
      type: 'object',
      properties: { node_key: { type: 'string', description: 'The node key from the DRILL QUEUE.' } },
      required: ['node_key'],
    },
  },
];

// DISPATCH: tool name → async handler(input) → result object. drillSessionId is
// the drill session (= sessionId). The agent references a node by its short
// `node_key`; the handler RESOLVES that against ctx.nodeIndex (the code-held set
// of valid nodes for this scope) to the real node record, then calls the db
// helper with the resolved UUID. An unknown key → {ok:false, error:'unknown_node'}
// — a hallucinated/typo'd reference becomes a visible no-op, never a phantom row.
// This is the "tied to specific nodes through code" binding: server-side lookup,
// not trusting the agent to reproduce a UUID from prose.
function buildDispatch(deps, ctx) {
  const { db } = deps;
  const sid = ctx.sessionId;
  const nodeIndex = ctx.nodeIndex || new Map();
  const withNode = (i, fn) => {
    const node = nodeIndex.get(i.node_key);
    if (!node) return Promise.resolve({ ok: false, error: 'unknown_node' });
    return fn(node);
  };
  return {
    [TOOL_NAMES.LOG_REP]: (i) => withNode(i, (node) => db.appendFluencyRep({
      nodeId: node.id,
      drillSessionId: sid,
      // RULING #69 (2026-09-29): the rep's identity is WHAT THE ATTEMPT IS — this
      // drill session, this node, and the learner turn it answers. appendFluencyRep
      // upserts on migration 084's unique index (drill_session_id, node_id,
      // turn_index) with ignoreDuplicates, so a resend of the same learner turn after
      // a truncated turn (#64) cannot bank the same rep twice. Earlier writes are
      // never undone; the first write stands.
      // AUDIT: OMITTED when the caller passed no turn, so appendFluencyRep takes its old
      // un-keyed insert path and every existing caller's arguments are unchanged.
      ...(Number.isInteger(ctx.turnIndex) ? { turnIndex: ctx.turnIndex } : {}),
      assistanceLevel: i.assistance_level,
      latencyMs: i.latency_ms ?? null,
      outcome: i.outcome,
    })),
    [TOOL_NAMES.EMIT_SPEED_ITEM]: (i) => withNode(i, (node) => db.appendFluencySpeedItem({
      nodeId: node.id,
      speedRoundId: sid,
      latencyMs: i.latency_ms ?? null,
      correct: i.correct,
    })),
    [TOOL_NAMES.WRITE_TRACE]: (i) => withNode(i, (node) => db.appendFluencyTrace({
      nodeId: node.id,
      sourceSessionId: sid,
      reasoningTrace: i.regenerated_reasoning,
    })),
    [TOOL_NAMES.SHARPEN]: (i) => withNode(i, (node) => db.appendSharpSentence({
      nodeId: node.id,
      linkKey: i.link_key,
      sharpSentence: i.sharp_sentence,
      cue: i.cue ?? null, // speed-round question, stored at drill-time (may be absent until Scott's prompt emits it)
      sourceDrillSessionId: sid,
    })),
    [TOOL_NAMES.SET_PARTIAL]: (i) => withNode(i, (node) => db.setFluencyNodePartial(node.id)),
    // Pure read off the code-held node record — no DB round-trip, since nodeIndex
    // already carries canonicalText from listFluencyNodes. A node with no canonical
    // returns an explicit {ok:false, no_canonical} rather than an empty string: the
    // agent must be able to tell "the source has no form for this" from "the form is
    // blank," or it would quote emptiness back at the learner as the answer.
    [TOOL_NAMES.GET_CANONICAL]: (i) => withNode(i, (node) => Promise.resolve(
      node.canonicalText
        ? { ok: true, node_key: node.nodeKey, canonical_text: node.canonicalText }
        : { ok: false, error: 'no_canonical' },
    )),
  };
}

// -----------------------------------------------------------------------------
// TD1 — input contract assembly (consolidate-only v1).
// -----------------------------------------------------------------------------
function groupByNodeId(rows) {
  const out = {};
  for (const r of rows || []) {
    (out[r.node_id] = out[r.node_id] || []).push(r);
  }
  return out;
}

// #249: leaf test for the kind render. Mirrors buildDrillContext's isTrunk
// (`!n.parentNodeKey`) rather than trusting `type`, which is NULL on an
// A5-discovered off-map node. An off-map node renders no kind and the drill
// applies its own 'conceptual' default — same behavior either way.
function isLeafNode(n) {
  return !!n.parentNodeKey || n.type === 'leaf';
}

// One structured queue item, keyed by node_key (the reference the agent echoes
// in tool calls). Legible but explicitly labeled — the "structure" that matters
// for the code binding is nodeIndex, returned separately (Taylor 2026-07-03: the
// queue must tie to specific nodes through code, not a loose markdown blob).
function renderNodeItem(idx, scored, sharp, trace) {
  const n = scored.node;
  const flags = [n.isThin && 'thin', n.isPartial && 'partial'].filter(Boolean).join(',') || 'none';
  const ret = scored.retention === null ? 'unknown' : scored.retention.toFixed(2);
  const auto = scored.automaticity === null ? 'unknown' : scored.automaticity.toFixed(2);
  // AC16: the learner's own encoded production — the tier signal (prompt L69-73:
  // rich vs thin vs zero trace) and the nudge / release-valve source (L96/L190:
  // "their own words, fed back"). Agent-private ground truth; the prompt governs
  // release and never reads it out as the answer. A node with no trace renders as
  // a genuine zero-trace node so the agent scaffolds a cold first contact — never
  // a faked recall. Its absence was the root of shared-todo #124.
  const traceBlock = (trace && (trace.verbatimSnippet || trace.reasoningTrace))
    ? '\n   encoding trace (their own words — nudge from these; do NOT read out as the answer):'
      + (trace.verbatimSnippet ? `\n     verbatim: "${trace.verbatimSnippet}"` : '')
      + (trace.reasoningTrace ? `\n     reasoning: ${trace.reasoningTrace}` : '')
    : '\n   encoding trace: (none — zero-trace node; scaffold a cold first contact)';
  // F9: an empty sharp-bank is omitted with an explicit re-elicit note — never
  // fabricate phrasing to nudge from.
  const bank = sharp.length
    ? sharp.map((s) => `     - [${s.linkKey}] "${s.sharpSentence}"`).join('\n')
    : '     - (none yet — re-elicit a fresh anchor; do NOT invent phrasing)';
  // #249: the LEAF KIND reaches the agent HERE — this rendered line IS the drill's
  // node payload, so a column that never lands in this string is inert (the failure
  // `input: true` already has: authored by the Decomposer, never surfaced, so a
  // non-derivable leaf still gets a "take your best guess" cue). Leaf-level only —
  // a branch is 'reasoned' by definition and renders no kind. A leaf the Decomposer
  // hasn't marked defaults to 'conceptual' (Scott's safe default: a forgotten mark
  // degrades to today's generate-it behavior, never to handing the answer away).
  // #251: the vocabulary is conceptual|recall as of 2026-08-07 — aligned with the
  // principle-level `kind` the Decomposer already authors. The legacy 'reasoned'
  // never reaches here: db.normalizeLeafKind folds it at the write boundary, and
  // anything unrecognized is NULL, which lands on the same safe default.
  const kind = isLeafNode(n) ? ` | kind: ${n.kind === 'recall' ? 'recall' : 'conceptual'}` : '';
  // #266 (Scott's mark, Taylor ruled the behavior 2026-08-11): a NON-DERIVABLE GIVEN.
  // The Decomposer marks a leaf `input: true` when there is nothing for the learner to
  // reason TO — a fact or material they should simply be told. Such a leaf is still
  // drilled (it stays in the rotation for retention), but the drill HANDS it rather than
  // asking the learner to mine it. Without this line the mark is inert: authored,
  // stored, and never seen by the agent — exactly the failure #266 exists to close.
  //
  // Leaf-level only, and the default is "derive as usual": NULL, false and any legacy
  // row all render nothing. Only an explicit true changes the cue, so a forgotten mark
  // makes the learner derive something they could have been handed — never the reverse.
  const given = (isLeafNode(n) && n.isInput === true)
    ? ' | input: GIVEN (non-derivable — HAND this to the learner, never ask them to produce it; drill it for retention only)'
    : '';
  // #261: FIRST CONTACT on an uploaded flashcard. Conditional, so every project and
  // session queue renders byte-identically to before — only an upload scope can set it.
  const neverBuilt = n.isNeverBuilt
    ? ' | first contact: NEVER BUILT (an uploaded flashcard — the learner wrote this card '
      + 'but has never produced this answer in a Summit session, so there is no encoding to nudge from)'
    : '';
  return `${idx}. key: ${n.nodeKey} | type: ${n.type || 'untyped'}${kind}${given}${neverBuilt} | flags: ${flags} | `
    + `retention: ${ret} | automaticity: ${auto}${traceBlock}\n   sharp links:\n${bank}`;
}

// Returns { contextText, nodeIndex } — the agent-facing queue text AND the
// code-held Map(node_key → node record) that the dispatch validates against.
// nodeIndex covers ALL nodes in scope (not just the top-N shown), so free
// selection works: the learner may drill any node, and its key still resolves.
async function buildDrillContext(deps, { scope }) {
  const scopeId = scopeIdOf(scope);
  const nodes = (await deps.db.listFluencyNodes({ scopeId })) || [];
  if (!nodes.length) {
    return { contextText: '\n\n# DRILL QUEUE\n(No consolidated nodes in this scope yet.)\n', nodeIndex: new Map(), drillableCount: 0 };
  }
  const nodeIds = nodes.map((n) => n.id);
  const [repsFlat, speedFlat, tracesByNodeId, sessionReps] = await Promise.all([
    deps.db.getFluencyRepsByNodeIds(nodeIds),
    deps.db.getFluencySpeedItemsByNodeIds(nodeIds),
    deps.db.getFluencyTracesByNodeIds(nodeIds), // AC16: the agent's ground truth per node
    // #324 - node-less session reps, invisible to the node-keyed read above. Only
    // fetched when the ladder is on, so the flag-off path costs no extra query.
    escalationEnabled() && deps.db.getFluencySessionReps
      ? deps.db.getFluencySessionReps(scopeId)
      : Promise.resolve([]),
  ]);

  // BUILT-GATE (2026-07-18). A node is DRILLABLE only if the learner has GENERATED
  // on it — i.e. it carries ≥1 encoding trace. Canonical word-bank nodes the learner
  // never built are excluded: drilling them cold is the #124 generation→exposure
  // inversion (the drill was surfacing never-built canonical nodes at the top of the
  // UNKNOWN-retention bucket and scaffolding them cold — "fluency memory failing").
  // Retention is derived from REPS, and a build writes a TRACE not a rep, so the
  // queue alone cannot tell "built, not yet drilled" from "never built" — this gate
  // supplies that signal. E2 (Taylor 2026-07-18): a TRUNK unlocks when any of its
  // leaves is built — you build the framework by building its parts, so it becomes
  // consolidatable once a part is, even before it has an own trace.
  const builtTrunkKeys = new Set();
  for (const n of nodes) {
    if (tracesByNodeId[n.id] && n.parentNodeKey) builtTrunkKeys.add(n.parentNodeKey);
  }
  const isTrunk = (n) => !n.parentNodeKey; // top-level: parent_node_key is null
  // CANONICAL-GATE (shared-todo #267, Scott ruled 2026-08-11). A drillable node MUST
  // have canonical text. Fluency does not fire on a node with no canonical — such a
  // node is simply NOT DRILLABLE, rather than drilled against a no_canonical fallback.
  //
  // WHY IT COMES UP: under the pre-course redesign the Decomposer mints a canonical for
  // every conceptual source-backed node, so those always have one. Two paths still reach
  // the drill without one, and Scott ruled that NEITHER should fire fluency:
  //   1. standalone sessions — no source ⇒ no Decomposer ⇒ no authored canonical
  //      (the #128 Q4 fork). This is the LIVE population: those learners are drilling
  //      today and will stop. The empty-state line below is what keeps that honest
  //      rather than silent (Taylor ruled 2026-08-11).
  //   2. emergent nodes A5 mints for material that was not in the decomposition.
  //
  // CONSEQUENCE, deliberate: get_canonical's {ok:false, no_canonical} branch should now
  // be unreachable from inside a live drill — a node that would hit it never enters the
  // queue. The branch stays as a guard, not as in-drill handling.
  const hasCanonical = (n) => typeof n.canonicalText === 'string' && n.canonicalText.trim().length > 0;
  // UPLOAD-SCOPE RELAXATION (shared-todo #261, Scott ruled 2026-08-11; built
  // 2026-08-19). An uploaded FLASHCARD DECK is unbuilt BY DEFINITION — the learner
  // wrote the cards, they never produced the answers in a Summit session — so the
  // built-gate would refuse the entire deck and the feature could not exist. Scott's
  // ruling: open the gate for uploaded, isolated-scope never-built nodes, and leave
  // it exactly as-is everywhere else.
  //
  // WHAT KEEPS #124 SAFE: this branch is reachable ONLY for an 'fu_' scope, a
  // namespace neither the project minter nor the session minter can produce
  // (lib/fluency-upload.js). A project or session queue cannot enter it, so the
  // generation→exposure fix still holds everywhere it was written to hold.
  //
  // AUDIT: the relaxation is scope-shaped, not node-shaped. Any node that lands in
  // an upload scope is drillable-if-canonical, including one an A5 encoding attach
  // later adds. That is intended (a deck's nodes are all cards), but it means the
  // gate cannot be re-tightened per-node later without a real never-built column.
  const isUploadScope = isUploadScopeId(scopeId);
  const isDrillable = (n) => hasCanonical(n)                           // #267: nothing to drill toward ⇒ not drillable
    && (isUploadScope                                                  // #261: uploaded deck — unbuilt by definition
      || !!tracesByNodeId[n.id]                                        // built directly (own trace)
      || (isTrunk(n) && builtTrunkKeys.has(n.nodeKey)));               // trunk unlocked by a built leaf (E2)
  const drillable = nodes.filter(isDrillable);
  // The NEVER-BUILT MARKER — the other half of Scott's #261 code contract. Derived,
  // not stored: "in an upload scope AND carries no trace" is exactly never-built, so
  // a column would only duplicate what the join already knows. renderNodeItem surfaces
  // it so the drill prompt can branch on first contact; Scott owns what it then does.
  // A card the learner HAS since produced (a trace attached by a later session) stops
  // being marked automatically, which is the behavior we want.
  for (const n of drillable) n.isNeverBuilt = isUploadScope && !tracesByNodeId[n.id];
  // Which of the two empty-states we are in. A learner whose nodes are BUILT but carry
  // no canonical is not in the "go run a session" case — running another session will
  // not mint one (their material has no Decomposer behind it). Telling them to run a
  // session would be a dead end they could repeat forever.
  const builtButUncanonical = !drillable.length
    && nodes.some((n) => (!!tracesByNodeId[n.id] || (isTrunk(n) && builtTrunkKeys.has(n.nodeKey))) && !hasCanonical(n));

  // nodeIndex holds ONLY drillable nodes → an unbuilt node_key resolves to
  // unknown_node in dispatch (decision 3: an unbuilt node cannot be selected).
  const nodeIndex = new Map(drillable.map((n) => [n.nodeKey, n]));

  // Map exists but nothing is built → nothing to consolidate. The handler's
  // empty-nodeIndex guard 409s (empty_scope, reused) → client redirects to run a
  // Summit session first. drillableCount is the explicit signal for tests/callers.
  if (!drillable.length) {
    // #267 (Taylor ruled 2026-08-11): say WHICH empty this is. "Run a Summit session
    // first" is right for a learner with nothing built, and actively wrong for one whose
    // nodes ARE built but carry no canonical — no number of sessions will mint one, so
    // that advice sends them in a loop. Fluency staying quiet is correct here; looking
    // broken is not.
    const emptyReason = builtButUncanonical
      ? '(Nothing here is drillable yet — this material has no banked canonical to drill toward. '
        + 'Fluency runs on material a Decomposer has framed; a session without source material '
        + 'does not produce one.)'
      : '(No built nodes to consolidate yet — run a Summit session first.)';
    return {
      contextText: `\n\n# DRILL QUEUE\n${emptyReason}\n`,
      nodeIndex,
      drillableCount: 0,
      // Machine-readable so the handler/client can render the right empty state rather
      // than parsing prose out of the context text.
      emptyReason: builtButUncanonical ? 'no_canonical' : 'nothing_built',
    };
  }

  const queue = buildQueue(drillable, groupByNodeId(repsFlat), groupByNodeId(speedFlat), Date.now());
  const topN = queue.slice(0, TOP_N);
  const items = [];
  for (let i = 0; i < topN.length; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const sharp = await deps.db.getSharpSentences({ nodeId: topN[i].node.id });
    const trace = tracesByNodeId[topN[i].node.id] || null;
    items.push(renderNodeItem(i + 1, topN[i], sharp, trace));
  }
  const contextText = '\n\n# DRILL QUEUE (consolidate — v1; priority order)\n'
    + 'Nodes worth practicing now. Free selection — the learner may pick any BELOW. In tool '
    + 'calls (log_rep, sharpen, set_partial, …) reference a node by its `key` below.\n\n'
    + `${items.join('\n')}\n`
    + '<!-- v1: source-material pre-inject (T11) + originate-cold-leaf surface '
    + '(slice-2 half) DEFERRED. Consolidate-only; queue is built-nodes-only. -->\n';
  // #283: the deterministic drill picks from a PRIORITY-ORDERED list, so the
  // ordering computed here has to leave this function. nodeIndex is a Map built
  // from `drillable` in DB order — it answers "is this key valid?", never "what
  // is due first?". Returning the queue's own order is what keeps the rebuilt
  // drill on the same strength scheduler the LLM drill reads from its context.
  const orderedNodes = queue.map((scored) => scored.node);
  // #324 — the escalation ladder needs the WHOLE tree (trunks included), not the
  // drillable leaf queue, plus the rep ledger it derives every rung from. Both
  // are already in hand here; returning them avoids a second round-trip and
  // guarantees the ladder and the queue are built from the same read.
  return {
    contextText,
    nodeIndex,
    orderedNodes,
    drillableCount: drillable.length,
    allNodes: nodes,
    repsByNodeId: groupByNodeId(repsFlat),
    sessionReps,
  };
}

// -----------------------------------------------------------------------------
// Step 2 — the tool-dispatch loop.
//
// streamDrillTurn: drain ONE model turn (lib/model-stream.js), forward text as SSE
// tokens, and collect EVERY tool call (id + name + parsed input) so the loop can
// execute them and continue. The border assembles each call; this function only
// decides what the drill does with it.
// -----------------------------------------------------------------------------
// usageMeta (migration 066, optional): { endpoint, sessionId, startedAt }. Each
// call to this function is ONE billed Anthropic turn, and runDrill can make
// several per learner turn (the tool-hop loop), so the row is written here —
// per hop — rather than once per drill. Before this the drill recorded nothing.
// Ruling #64 helpers: the drill's tool schemas by name, and the shared rule.
const { takesNoArguments } = require('./model-stream.js');
function drillToolSchema(name) {
  const t = DRILL_TOOLS.find((x) => x.name === name);
  // An UNKNOWN tool name is treated as data-carrying: safer to fail the turn than
  // to let an unrecognised truncated call through.
  return t ? t.input_schema : { required: ['unknown_tool'] };
}

async function streamDrillTurn(turn, res, usageMeta = null) {
  let fullText = '';
  let stopReason = null;
  const toolUses = [];
  // Ruling #64: truncated calls to tools that carry data. Non-empty = the turn fails.
  const truncated = [];

  try {
    for (let ev = await turn.read(); ev !== null; ev = await turn.read()) {
      if (ev.type === 'text') {
        fullText += ev.text;
        writeSse(res, { type: 'token', content: ev.text });
      } else if (ev.type === 'tool') {
        // RULING #64 (refines #57): a TRUNCATED call ('incomplete' or 'unparseable')
        // to a tool whose input carries data never runs — runDrill fails the turn
        // visibly instead. Until 2026-09-27 an unparseable one ran with {} and an
        // incomplete one was silently dropped. Decided from the tool's schema.
        if (ev.error && !takesNoArguments(drillToolSchema(ev.name))) {
          console.error(`[fluency-drill] truncated ${ev.name} call (${ev.error})`);
          truncated.push(ev.name);
          continue;
        }
        // A no-argument tool: an incomplete call is dropped (nothing to run), an
        // unparseable one runs with {}.
        if (ev.error === 'incomplete') continue;
        if (ev.error === 'unparseable') {
          // AUDIT: an unparseable input runs as {} (the dispatcher then answers
          // unknown_node and the model is told so) — the pre-border behavior, and the
          // follow-up request needs an OBJECT here: Anthropic rejects input:null.
          console.error(`[fluency-drill] tool input parse failed name=${ev.name}`);
        }
        toolUses.push({ id: ev.id, name: ev.name, input: ev.input || {} });
      } else if (ev.type === 'done') {
        stopReason = ev.stopReason;
      }
    }
  } finally {
    // Runs on normal completion AND on a mid-stream throw.
    recordStreamUsage();
  }

  return { fullText, toolUses, stopReason, truncated };

  // AUDIT: fire-and-forget cost capture (migration 066). Hoisted and called from
  // a `finally` so a hop whose stream dies mid-drain still writes its row —
  // Anthropic bills what it already generated. A telemetry failure must never
  // break a drill rep the learner is mid-way through. Guarded on the model having
  // been reported so a call that died before message_start writes nothing.
  function recordStreamUsage() {
    const u = turn.usage;
    if (!usageMeta || !usageMeta.endpoint || !u || !u.model) return;
    // The border cancelled this request itself (a stall or a frame that was not JSON):
    // no output count ever arrived, and a row would read as a cheap success. No row.
    if (turn.stats && turn.stats.aborted) return;
    try {
      tokenUsage.recordTokenUsage({
        sessionId: usageMeta.sessionId || null,
        endpoint: usageMeta.endpoint,
        model: u.model,
        inputTokens: u.inputTokens || 0,
        outputTokens: u.outputTokens || 0,
        cacheCreationInputTokens: u.cacheCreationInputTokens || 0,
        cacheReadInputTokens: u.cacheReadInputTokens || 0,
        latencyMs: typeof usageMeta.startedAt === 'number'
          ? Date.now() - usageMeta.startedAt
          : null,
        // Migration 067: first CONTENT-BEARING delta (text, or tool JSON on a
        // tool-only turn; never thinking), as stamped by the border.
        ttftMs: (turn.firstContentAt != null && typeof usageMeta.startedAt === 'number')
          ? turn.firstContentAt - usageMeta.startedAt
          : null,
      });
    } catch (err) {
      console.error('[fluency-drill] token usage write failed:', err.message);
    }
  }
}

// runDrill: the manual agentic loop. Streams the turn; if the agent called
// tools, executes them (fault-isolated), returns ALL tool_results in ONE user
// message, and continues until the agent stops calling tools or MAX_TOOL_HOPS.
// Returns the concatenated agent text (for persistence).
async function runDrill(deps, res, { sessionId, systemPrompt, messages, nodeIndex, turnIndex }) {
  // AUDIT (OPEN INTENT — Taylor 2026-07-02, unresolved): mid-turn logging. This
  // loop executes each tool the instant the agent calls it and CONTINUES the
  // conversation (≥2 model calls per logged turn). Whether logging stays mid-turn
  // or becomes terminal (log, end the turn, no continuation) is a "feel" decision
  // Taylor deferred — may change. If it flips to terminal, the loop stops round-
  // tripping and returns after the first tool batch.
  const dispatch = buildDispatch(deps, { sessionId, nodeIndex, turnIndex });
  const convo = messages.slice();
  let textAll = '';

  for (let hop = 0; hop < MAX_TOOL_HOPS; hop += 1) {
    // eslint-disable-next-line no-await-in-loop
    const hopStartedAt = Date.now();
    // eslint-disable-next-line no-await-in-loop
    const turn = await deps.streamModel(systemPrompt, convo, {
      tools: DRILL_TOOLS,
      tool_choice: { type: 'auto' },
    });
    // eslint-disable-next-line no-await-in-loop
    // One row per HOP (migration 066) — each hop is a separate billed call, so
    // a drill that takes three hops must not read as one call in the cost table.
    const { fullText, toolUses, stopReason, truncated } = await streamDrillTurn(turn, res, {
      endpoint: 'fluency-drill',
      sessionId,
      startedAt: hopStartedAt,
    });
    textAll += fullText;

    // Ruling #64: a truncated data-carrying tool call fails the turn visibly and runs
    // NOTHING from it — not even the other, complete calls in the same turn, because
    // the model's batch was cut off and is not a complete set of intentions.
    if (truncated && truncated.length) {
      writeSse(res, { type: 'error', error: 'turn_truncated' });
      return textAll;
    }

    if (stopReason !== 'tool_use' || toolUses.length === 0) return textAll; // agent done

    // Reconstruct the assistant turn (text + tool_use blocks) for the follow-up.
    const assistantContent = [];
    if (fullText) assistantContent.push({ type: 'text', text: fullText });
    for (const tu of toolUses) {
      assistantContent.push({ type: 'tool_use', id: tu.id, name: tu.name, input: tu.input });
    }
    convo.push({ role: 'assistant', content: assistantContent });

    // Execute every tool; collect ALL results into ONE user message (parallel-safe).
    const results = [];
    for (const tu of toolUses) {
      let r;
      try {
        // eslint-disable-next-line no-await-in-loop
        r = dispatch[tu.name] ? await dispatch[tu.name](tu.input) : { ok: false, error: 'unknown_tool' };
      } catch (e) {
        // F12: fault-isolate — a failed logging write costs one row, not the turn.
        console.error(`[FLUENCY-TOOL-FAIL] ${tu.name} node=${tu.input && tu.input.node_key}: ${e.message}`);
        r = { ok: false };
      }
      results.push({ type: 'tool_result', tool_use_id: tu.id, content: JSON.stringify(r == null ? { ok: true } : r) });
    }
    convo.push({ role: 'user', content: results });
    writeSse(res, { type: 'tool', names: toolUses.map((t) => t.name) });
  }

  console.warn(`[fluency-drill] MAX_TOOL_HOPS(${MAX_TOOL_HOPS}) reached session=${sessionId}`);
  return textAll;
}

// -----------------------------------------------------------------------------
// Persistence (mirror persistProbeExchange) — learner text + full agent text;
// tool effects live in their own tables (fluency_reps etc.), not the transcript.
// -----------------------------------------------------------------------------
function persistDrillExchange(deps, { sessionId, messages, fullResponse, systemPromptChars, consent }) {
  try {
    if (!deps.db.isEnabled || !deps.db.isEnabled()) return;
    const userMsg = messages[messages.length - 1];
    const userContent = userMsg && userMsg.role === 'user' && typeof userMsg.content === 'string'
      ? userMsg.content : '';
    deps.db.recordChatExchange({
      sessionId,
      testerName: null,
      // AUDIT: sourced from profiles.consent_research by the handler (2026-09-08).
      // The `!!` stays load-bearing: a caller that omits `consent` entirely must
      // land on false, not undefined, or the column records a non-answer as consent.
      consent: !!consent,
      userContent,
      assistantContent: fullResponse || '',
      systemPromptChars,
      agent: 'fluency_drill',
    });
  } catch (err) {
    console.error(`[PERSIST-FAILURE] persistDrillExchange failed session=${sessionId}: ${err.message}`);
  }
}

// -----------------------------------------------------------------------------
// Entitlement gate (v1 STUB). Fluency is entitlement-gated + unmetered (T15);
// the real mechanism (subscription / per-project unlock) is Spec D. v1: allow
// only when the feature flag is on. Refuses at the HANDLER HEAD, before openSse
// or any side effect — the security boundary.
// -----------------------------------------------------------------------------
function isFluencyEntitled(/* req, deps */) {
  return isFlagOn('FLUENCY_ENCODING_ENABLED');
}

// -----------------------------------------------------------------------------
// buildEscalationContext — everything the ladder needs, split out of ONE read.
//
// The rep ledger is partitioned by GRAIN here rather than in the ladder, because
// migration 094's rule is a storage fact, not a pedagogy one: NULL level means a
// row written before chunk drilling existed and reads as a leaf. Getting that
// backwards would let a movement recitation inflate the retention of every leaf
// inside it -- the exact failure 094 exists to prevent.
// -----------------------------------------------------------------------------
function buildEscalationContext(ctx, scope) {
  const byGrain = (rows, want) => (rows || []).filter((r) => (
    want === LEVEL.LEAF ? (r.level == null || r.level === LEVEL.LEAF) : r.level === want
  ));
  const all = Object.values(ctx.repsByNodeId || {}).flat();
  const repsByLeafId = {};
  for (const [nodeId, rows] of Object.entries(ctx.repsByNodeId || {})) {
    repsByLeafId[nodeId] = byGrain(rows, LEVEL.LEAF);
  }
  return {
    ladder: buildLadder(ctx.allNodes || []),
    repsByLeafId,
    movementReps: byGrain(all, LEVEL.MOVEMENT),
    // Node-less by construction, so they arrive from their OWN scope-keyed read
    // (db.getFluencySessionReps) rather than from the node-keyed one above.
    sessionReps: ctx.sessionReps || [],
    sessionLabel: null,
    scopeId: scopeIdOf(scope),
  };
}

// #283 — is the rebuilt deterministic loop live for this process? Read PER CALL,
// never cached at module load, so the flag can be flipped on Render without a
// code change and so tests can toggle it without re-requiring the module.
// DEFAULT OFF: absent env var = the existing LLM drill, unchanged.
function isDeterministicDrill() {
  return isFlagOn('FLUENCY_DETERMINISTIC_DRILL');
}

// -----------------------------------------------------------------------------
// handleFluencyDrill — entry point (mirror handleProbeChat). The caller is a
// thin app.post that injects { db, streamModel, isValidSessionId }.
// -----------------------------------------------------------------------------
async function handleFluencyDrill(req, res, deps) {
  const { messages, sessionId, scope } = req.body || {};

  // -- validation --
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'invalid_request' });
  }
  if (!sessionId || !deps.isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_request' });
  }
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }
  // scope must be EXACTLY ONE of projectId / sessionId / uploadId.
  // Counting beats the old two-way `hasProject === hasSession` XOR: with a third
  // kind that comparison would wave through {projectId, uploadId} (both set, so
  // not equal), silently letting a caller name two scopes and letting the first
  // one win. Counting refuses it.
  if (!validScope(scope)) {
    return res.status(400).json({ error: 'invalid_request' });
  }

  // -- entitlement gate at the head, before openSse / any side effect --
  if (!isFluencyEntitled(req, deps)) {
    return res.status(402).json({ error: 'not_entitled' });
  }

  // -- ownership: the caller must own the scope (IDOR fix, 2026-07-03) --
  if (!(await ownsScope(deps, req.user_id, scope))) {
    return res.status(403).json({ error: 'forbidden' });
  }

  // -- assemble context BEFORE opening SSE, so a context error is a clean JSON 500 --
  let systemPrompt;
  let nodeIndex;
  let orderedNodes;
  try {
    const ctx = await buildDrillContext(deps, { scope });
    // deps.draftPrompt = the admin dev-draft for this agent when the caller's
    // browser is opted into DEV mode (server resolves it via getDraftPromptForAgent);
    // else undefined → published prompts/agent_fluency_drill.md. Lets Scott test a
    // drill-prompt edit live from his own browser without publishing.
    systemPrompt = (deps.draftPrompt || loadDrillPrompt()) + ctx.contextText;
    nodeIndex = ctx.nodeIndex;
    orderedNodes = ctx.orderedNodes || [];
  } catch (err) {
    console.error(`[fluency-drill] context assembly failed session=${sessionId}: ${err.message}`);
    return res.status(500).json({ error: 'handler_failed' });
  }

  // -- AC14 + BUILT-GATE (2026-07-18): refuse BEFORE opening SSE when there is
  // nothing the learner has BUILT to consolidate. The drill must NOT improvise a
  // cold "produce it yourself" session — that degrades generation→exposure (the
  // governing-law violation in the plan's WHY, and the root of #124's cold-first
  // symptom). nodeIndex now holds ONLY drillable (≥1-trace, or trunk-unlocked-by-a-
  // built-leaf) nodes, so size===0 covers BOTH "zero encoded nodes" (AC14) AND
  // "canonical map exists but nothing built yet" (the new case). The client renders
  // a redirect to run a Summit session first.
  if (!nodeIndex || nodeIndex.size === 0) {
    return res.status(409).json({ error: 'empty_scope' });
  }

  // -- Resolve research consent BEFORE opening SSE (Taylor ruled 2026-09-08) --
  // The per-row consent flag on a persisted drill exchange is the PER-ACCOUNT
  // research consent, `profiles.consent_research`, exactly as probe-chat.js:583
  // and curriculum-designer.js:996 already read it. Until now this file passed a
  // hardcoded `false`, which is the SAFE direction but makes the drill a second
  // surface deciding consent for itself — oracle C-2, and the mechanism by which
  // C-1 ("exactly one source of truth") stops being true.
  //
  // AUDIT: fails CLOSED. A read error leaves `false`, so a database wobble
  // under-collects rather than over-collecting. The asymmetry is deliberate: an
  // over-collected row is an unrecoverable consent breach, an under-collected one
  // is a lost research row. Never invert this to default true.
  //
  // Placed after the empty-scope 409 so a refused drill never pays for the read,
  // and before openSse so a failure is still a clean JSON error path.
  let consentResearch = false;
  try {
    const prof = await deps.db.getProfile(req.user_id);
    consentResearch = !!(prof && prof.consentResearch);
  } catch (err) {
    console.error(`[fluency-drill] consent read failed session=${sessionId}:`, err.message);
  }

  // -- mint the drill's own session row BEFORE persist (todo #134). The drill
  // sessionId is client-minted and has no pre-created stub; without this row the
  // transcript INSERT fails the sessions FK (user_id NOT NULL) and is silently
  // dropped by the fire-and-forget persist. Awaited so the FK is satisfied before
  // runDrill/persistDrillExchange run; wrapped so a mint failure logs but never
  // bricks the drill (persistence is best-effort, the drill itself is not). Only
  // reached once the scope is non-empty, so empty-scope 409s create no orphan row.
  try {
    await deps.db.mintFluencyDrillSession({ sessionId, userId: req.user_id });
  } catch (err) {
    console.error(`[fluency-drill] session mint failed session=${sessionId}: ${err.message}`);
  }

  // -- stream the drill; any mid-loop throw becomes an SSE error + clean end --
  openSse(res);
  try {
    // #283 — the DETERMINISTIC path. Ships DARK: default off, so deploying this
    // does not change a single live drill until the flag is flipped. The LLM path
    // below stays intact and is what runs otherwise; this is a fork, not a
    // replacement, until the rebuilt loop has been watched through a real session.
    //
    // The branch sits INSIDE the SSE block, after every gate above (entitlement,
    // ownership, scope, built-gate) — so the deterministic drill inherits all of
    // them rather than re-implementing a second, drifting copy.
    if (isDeterministicDrill()) {
      const learnerMsg = messages[messages.length - 1];
      const learnerText = (learnerMsg && learnerMsg.role === 'user' && typeof learnerMsg.content === 'string')
        ? learnerMsg.content : '';
      // The SAME drillable set the gates above computed, in the SAME strength
      // priority order the LLM path renders into its context — reused rather
      // than re-derived, so the two paths cannot drift on who is due next.
      // (Deliberately NOT Array.from(nodeIndex.values()): that Map is built in
      // DB order and would silently drop the scheduler on the floor.)
      const detQueue = orderedNodes;
      // #324 — dark by default. With the flag off this stays null and the drill
      // is the leaf-only loop it has always been.
      const escalation = escalationEnabled()
        ? buildEscalationContext(ctx, scope)
        : null;
      const fullResponse = await runDeterministicDrill(deps, res, {
        sessionId, learnerText, queue: detQueue, escalation,
      });
      persistDrillExchange(deps, {
        sessionId, messages, fullResponse, systemPromptChars: 0, consent: consentResearch,
      });
      return undefined;
    }

    // #69: the learner turn this request answers = how many learner messages the
    // client has sent so far. A resend of a failed turn replays the same history (the
    // client drops a failed turn from it), so it carries the same number.
    const learnerTurn = messages.filter((m) => m && m.role === 'user').length;
    const fullResponse = await runDrill(deps, res, { sessionId, systemPrompt, messages, nodeIndex, turnIndex: learnerTurn });
    persistDrillExchange(deps, {
      sessionId, messages, fullResponse, systemPromptChars: systemPrompt.length, consent: consentResearch,
    });
    writeSse(res, { type: 'done' });
  } catch (err) {
    console.error(`[fluency-drill] handler failed session=${sessionId}: ${err.message}`);
    // #282 — the exact surface Scott's report came from: a full-screen "Something
    // went wrong" that left NOTHING in the database. Not awaited (see probe-chat).
    // systemPromptChars is passed because Scott's first hypothesis was context
    // overflow; the next person should be able to rule that in or out from the row.
    recordGenerationFailure(deps, {
      sessionId,
      userId: req.user_id || null,
      endpoint: 'fluency-drill',
      agent: 'agent_fluency_drill',
      phase: PHASE.STREAM,
      error: err,
      systemPromptChars: systemPrompt ? systemPrompt.length : null,
      meta: { deterministic: isDeterministicDrill() },
    });
    writeSse(res, { type: 'error', error: 'handler_failed' });
  } finally {
    res.end();
  }
  return undefined;
}

module.exports = {
  handleFluencyDrill,
  buildDrillContext,
  buildEscalationContext,
  buildDispatch,
  streamDrillTurn,
  runDrill,
  isFluencyEntitled,
  isDeterministicDrill,
  DRILL_TOOLS,
  TOOL_NAMES,
  MAX_TOOL_HOPS,
};
