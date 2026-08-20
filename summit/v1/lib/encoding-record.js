const { isFlagOn } = require('./feature-flags.js');  // one flag reader: 1/true/yes/on all mean on
// =====================================================================
// Fluency Mode — Encoding Record emitter ("A5"), Spec A / Plan A.
// =====================================================================
// runEncodingRecord is the testable seam the close path fires (fire-and-
// forget) after A4, and the retry path re-fires on next visit (Plan A §5,
// Option B). It is a server-side job that:
//   1. loads the closed session's transcript + gameplan + existing nodes,
//   2. calls A5 (a standalone structured-output prompt) to extract a
//      per-node encoding record,
//   3. upserts nodes (match-or-create dedup on scope_id+node_key) and
//      appends a versioned trace per node.
//
// Captured after EVERY clean Close — project AND standalone (Taylor
// 2026-06-23). scope_id = projectId (project session) or sessionId
// (standalone). See notes/specs/fluency_mode_encoding_record_spec.md.
//
// AUDIT: this function NEVER throws. Every path ends in a status write
// ('complete' or 'failed'), so the fire-and-forget caller in scoreSession
// can't trip an unhandled rejection (Plan A §3).
// =====================================================================

const fs = require('fs');
const path = require('path');

const MAX_A5_RETRIES = 2; // AC11: retry the A5 call, then mark 'failed' + defer

// The structured-output contract A5 must satisfy. Forced via tool_choice.
// AUDIT: no top-level allOf / additionalProperties pitfalls (known Anthropic
// 400s) — flat object + one array of flat objects.
const A5_TOOL = {
  name: 'record_encoding',
  description:
    'Emit the per-node encoding record for the nodes the learner ENGAGED this '
    + 'session. Only engaged nodes (a node the session merely named but the '
    + 'learner produced nothing on is NOT engaged → omit it).',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['nodes'],
    properties: {
      nodes: {
        type: 'array',
        description: 'One entry per engaged node.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['node_key', 'verbatim_snippet', 'is_thin'],
          properties: {
            // NOTE: A5 does NOT emit structure (type/parent). Per Scott
            // (2026-06-24), trunk/leaf + the tree are owned by A2 (derived from
            // the gameplan's depends_on graph). Decision B (Taylor 2026-06-24):
            // those columns ship `null` until A2's prompt emits them — the lib
            // does not derive them. A5 captures only the learner-specific data.
            node_key: {
              type: 'string',
              description:
                'The node this production belongs to. MATCH the production to the '
                + 'closest CANONICAL node in the provided list by its '
                + 'canonical_text / label and emit THAT node\'s node_key (a branch '
                + 'OR a leaf — attach to whichever the learner actually engaged). '
                + 'Only mint a NEW node_key when the production maps to no canonical '
                + 'node (an off-map production). Never duplicate an existing node.',
            },
            verbatim_snippet: {
              type: ['string', 'null'],
              description:
                "The single most important snippet of the learner's OWN words "
                + 'as they built this node. EXACT words — you may TRIM to the '
                + 'tightest verbatim span, but NEVER reword/paraphrase. Null '
                + 'only when the learner produced no usable phrasing (then set is_thin).',
            },
            reasoning_trace: {
              type: ['string', 'null'],
              description: 'The reasoning the learner built/regenerated for this node.',
            },
            is_thin: {
              type: 'boolean',
              description:
                'True when the learner engaged the node but produced no clear '
                + 'phrasing/reasoning — flags it for Fluency to re-elicit a fresh '
                + 'durable anchor later (AC9).',
            },
            analogy_landed: {
              type: ['string', 'null'],
              description:
                'The analogy or domain that LANDED for this node (the one that '
                + 'made it click for this learner), or null.',
            },
            correction: {
              type: ['string', 'null'],
              description:
                'If the learner held a misconception and corrected it on this '
                + 'node, the misconception → fix. Null if there was none.',
            },
          },
        },
      },
    },
  },
};

// A5's system prompt (Scott owns it). Two published variants, selected by the
// SAME flag that gates whether A5 fires at all (FLUENCY_ENCODING_ENABLED):
//   flag ON  → agent5_v2.md — Scott's create→attach rework (#171 / #141 item 3):
//              attach the learner's production to a pre-authored canonical node,
//              or omit; never mint. It requires the canonical-nodes input that
//              only exists once encoding is live, so it is correctly bound to the
//              same flag that turns encoding on.
//   flag OFF → agent5.md    — the prior serving copy, UNCHANGED. Retained so an
//              un-flip is an instant rollback to v1 (Scott #171: retire the old
//              copy AT the flip, not before). Note A5 does not even FIRE when the
//              flag is off (both call sites are gated), so this branch is the
//              rollback/safety copy more than a live path.
// Read on every call — hot-reload pattern matching probe-chat's loadPrompt /
// server's loadPromptFile, so Scott iterates without a server restart.
// NOTE: an admin dev-draft (a5Prompt, cookie-gated at the call site) still
// OVERRIDES this entirely — Scott's draft slot wins, so he can dry-run either
// variant on his own close before the flip.
// AUDIT: NO silent fallback if the selected file is missing — readFileSync
// throws, callA5 retries then marks the record 'failed' (loud, visible via the
// encoding-status endpoint). A fallback-to-v1 here would silently serve the OLD
// prompt while you believe v2 is live — exactly the go-live failure #171 exists
// to prevent.
function loadA5Prompt() {
  const file = isFlagOn('FLUENCY_ENCODING_ENABLED')
    ? 'agent5_v2.md'
    : 'agent5.md';
  return fs.readFileSync(path.join(__dirname, '..', 'prompts', file), 'utf8');
}

// A5 IS NOT SHOWN THE ANSWER KEY (Taylor ruled 2026-08-20; #276 item 3 residue).
//
// Since 9ad25ab the session brief carries each principle's element substrate —
// `scoring_path`, whose derivable steps each hold a `canonical`: the correct
// produced relation, the key Agent 4's correctness gate reads against. That is
// deliberate for Agent 3 (which descends against it) and Agent 4 (which grades
// over it). It is wrong for Agent 5.
//
// A5's whole job is to record what the LEARNER produced, and those productions
// are what Fluency later drills. Show it the right answer next to the transcript
// and the plausible failure is that it records the canonical instead of the
// learner's own words — which would quietly replace the drill's material with
// text the learner never said. Nothing about that looks wrong downstream: the
// node has a production, it just isn't theirs.
//
// #276 routes the substrate to A3 and A4 and never mentions A5 (Scott's own "A5
// element-grain attachment" is parked and unanswered), so this strips rather than
// forwards. It is one line to reverse if he opts A5 in.
//
// AUDIT: strips by ALLOW-list, not by deleting the two known field names. A
// deny-list silently stops working the day a third answer-bearing field is added
// to the substrate — and the failure would be invisible, because a leaked answer
// key reads as a slightly longer prompt.
const A5_PRINCIPLE_FIELDS = ['id', 'label', 'depends_on', 'analogical_rating', 'type', 'unit_id'];

function withoutAnswerKey(principleHierarchy) {
  if (!Array.isArray(principleHierarchy)) return principleHierarchy;
  return principleHierarchy.map((p) => {
    if (!p || typeof p !== 'object') return p;
    const safe = {};
    for (const key of A5_PRINCIPLE_FIELDS) {
      if (key in p) safe[key] = p[key];
    }
    return safe;
  });
}

// Builds the single user message handed to A5: transcript + plan + existing nodes.
function buildA5Messages(messages, gameplan, existingNodes) {
  const transcript = (messages || [])
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n\n');
  const plan = gameplan
    ? JSON.stringify(withoutAnswerKey(gameplan.principle_hierarchy) ?? gameplan, null, 2)
    : '(no gameplan)';
  // Surface the CANONICAL word bank (branch + leaf) the Architect pre-wrote so
  // A5 attaches each production to the closest node BY CONTENT (canonical_text /
  // label) — not by relying on the session-gameplan ids matching the master's
  // unit_ids (option A, Taylor 2026-07-17). canonical_text is null on nodes for
  // which Scott's Architect prompt hasn't emitted it yet; A5 falls back to label.
  const existing = (existingNodes || []).map((n) => ({
    node_key: n.nodeKey,
    type: n.type,                     // 'trunk' (branch) | 'leaf'
    parent_node_key: n.parentNodeKey,
    label: n.label ?? null,           // human name: branch principle / leaf term
    canonical_text: n.canonicalText ?? null, // the drill target — MATCH productions to THIS
    is_canonical: n.isCanonical ?? false,
  }));
  const content =
    `--- SESSION PLAN (principle hierarchy) ---\n${plan}\n\n`
    + `--- CANONICAL NODES IN SCOPE (the word bank — match each production to the `
    + `closest one by its canonical_text / label and reuse its node_key; only mint `
    + `a new node_key if a production matches none) ---\n`
    + `${JSON.stringify(existing, null, 2)}\n\n`
    + `--- TRANSCRIPT ---\n${transcript}`;
  return [{ role: 'user', content }];
}

// Calls A5 with retry. Returns the parsed { nodes: [...] } input, or throws
// after MAX_A5_RETRIES so the caller flips status to 'failed'.
// sessionId is used ONLY to attribute the cost/latency row (migration 066) —
// it does not affect the A5 call itself, so an omitted one degrades to an
// unattributed row rather than changing behavior.
async function callA5(messages, callModelWithTool, a5Prompt, sessionId) {
  let lastErr;
  for (let attempt = 0; attempt <= MAX_A5_RETRIES; attempt++) {
    try {
      // a5Prompt = admin dev-draft passed in when the closing browser is opted
      // into DEV mode (server resolves it cookie-gated); else undefined →
      // published prompts/agent5.md. Lets Scott test an A5 edit on his own close.
      const resp = await callModelWithTool(a5Prompt || loadA5Prompt(), messages, A5_TOOL, {
        tool_choice: { type: 'tool', name: A5_TOOL.name },
        // A5 = close-time structured extraction (like the Scorer); Scott #43 sets
        // Sonnet (Haiku risks slipping the no-reach + verbatim discipline). Default
        // here so it's correct without an env; A5_MODEL env still overrides.
        model: process.env.A5_MODEL || 'claude-sonnet-4-6',
        // Cost/latency attribution (migration 066) — previously unrecorded.
        endpoint: 'encoding',
        sessionId,
      });
      const block = (resp.content || []).find((b) => b.type === 'tool_use');
      if (!block || !block.input || !Array.isArray(block.input.nodes)) {
        throw new Error('A5 returned no record_encoding tool_use with a nodes array');
      }
      return block.input;
    } catch (err) {
      lastErr = err;
      console.error(`[encoding-record] A5 attempt ${attempt + 1} failed:`, err.message);
    }
  }
  throw lastErr;
}

// The job. sessionId is the only required input (retry path has nothing else).
// deps: { db, callModelWithTool, a5Prompt? }. a5Prompt is an optional pre-resolved
// admin dev-draft (cookie-gated at the server call site); absent → published
// prompts/agent5.md. Never throws.
async function runEncodingRecord(sessionId, { db, callModelWithTool, a5Prompt }) {
  try {
    const loaded = await db.getSession(sessionId);
    const meta = loaded && loaded.meta;
    if (!meta) return; // unknown session — nothing to do

    // AC13: only a clean Close. phase 'closed' covers a formally-closed
    // incomplete_session too (Taylor 2026-06-23). An open/abandoned session
    // is skipped until it reaches a clean close.
    if (meta.phase !== 'closed') return;

    // fluency_nodes.user_id is NOT NULL — a session with no owner can't be
    // scoped. Skip (legacy/anonymous); nothing to retry.
    if (!meta.userId) return;

    // scope: project session → scope_id = projectId; standalone → sessionId.
    const projectId = meta.projectId || null;
    const scopeId = projectId || sessionId;

    // ATOMIC JOB CLAIM: transition status to 'pending' only if it is currently
    // null or 'failed' (the runnable states) — a single conditional UPDATE that
    // Postgres serializes on the row lock. If we don't win the claim, another
    // run already owns this session (the close-path fire and the status-endpoint
    // retry can race) → bail, so we never double-call A5 or double-append a
    // trace version. Replaces the old non-atomic setEncodingStatus('pending').
    if (!(await db.claimEncodingJob(sessionId))) return;

    // includeIgnored (migration 060): the attach read must see IGNORED nodes too —
    // learner "Ignore" excludes a node from drilling, not from encoding capture.
    const existingNodes = await db.listFluencyNodes({ scopeId, includeIgnored: true });
    const a5Messages = buildA5Messages(loaded.messages, meta.gameplan, existingNodes);

    let out;
    try {
      out = await callA5(a5Messages, callModelWithTool, a5Prompt, sessionId);
    } catch {
      // AC11: retries exhausted → 'failed'. The retry path re-fires on next
      // visit (server status endpoint, Option B), so no permanent gap.
      await db.setEncodingStatus(sessionId, 'failed');
      return;
    }

    for (const node of out.nodes) {
      if (!node || !node.node_key) continue; // skip malformed entries defensively
      // Canonical structure (type/parent_node_key/label/canonical_text) is now
      // owned by the Architect's word-bank write (db.writeCanonicalFluencyNodes)
      // at approve-time. A5 only ATTACHES: it upserts by (scope_id, node_key) —
      // matching a pre-written canonical node when node.node_key = its unit_id —
      // and appends the learner's production as a trace below. upsertFluencyNode
      // no longer writes structure, so this attach can't clobber the canonical
      // node; an off-map node_key (plan F1) creates a bare non-canonical node.
      const { nodeId } = await db.upsertFluencyNode({
        userId: meta.userId,
        scopeId,
        projectId,
        nodeKey: node.node_key,
        isThin: !!node.is_thin,
      });
      // Scott v1 metadata: { analogy_landed, correction }. Store null when A5
      // gave neither (keeps the column clean rather than {a:null,c:null} noise).
      const meta2 = {};
      if (node.analogy_landed != null) meta2.analogy_landed = node.analogy_landed;
      if (node.correction != null) meta2.correction = node.correction;
      await db.appendFluencyTrace({
        nodeId,
        sourceSessionId: sessionId,
        verbatimSnippet: node.verbatim_snippet ?? null,
        reasoningTrace: node.reasoning_trace ?? null,
        encodingMetadata: Object.keys(meta2).length ? meta2 : null,
      });
    }

    await db.setEncodingStatus(sessionId, 'complete');
  } catch (err) {
    // Last-resort guard: any unexpected throw still ends in a status write so
    // the fire-and-forget caller can't see an unhandled rejection.
    console.error(`[encoding-record] runEncodingRecord crashed session=${sessionId}:`, err.message);
    try {
      await db.setEncodingStatus(sessionId, 'failed');
    } catch { /* swallow — best effort */ }
  }
}

module.exports = {
  runEncodingRecord,
  buildA5Messages,
  loadA5Prompt,
  A5_TOOL,
  MAX_A5_RETRIES,
};
