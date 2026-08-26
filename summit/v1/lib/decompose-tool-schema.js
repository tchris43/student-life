'use strict';

// =====================================================================
// decompose-tool-schema.js — the `decompose_source` tool's input schema.
// =====================================================================
// EXTRACTED FROM server.js (2026-08-14, unchanged in behavior) so that a caller
// which is not the Express app can send production's EXACT schema. The reason it
// had to move: the Master-Decomposer diff rig (lib/decompose-diff.js) compares two
// prompts against one another, and the only way that comparison means anything is
// if both runs are shaped by the same tool contract the learner's carve is shaped
// by. Rebuilding a copy inside the rig would have worked on day one and then
// drifted silently the first time this schema was tightened — and a drifted schema
// does not error, it just produces a carve that differs from production's for a
// reason that has nothing to do with the prompt edit under test. That is precisely
// the failure a comparison harness must not have.
//
// Requiring server.js instead was not an option: importing it boots the app —
// routes, timers, the replay worker — as a side effect of building a schema. Same
// reasoning as the re-implemented tool caller in lib/replay-agents.js.
//
// -----------------------------------------------------------------------------
// The original comment, preserved verbatim because it carries the #258 ruling:
//
// The decompose_source tool's OUTPUT schema (#195 item 5): the Decomposer emits BOTH the
// teaching prose AND the structured decomposition (the SAME per-unit shape the master
// schema defines — one source of truth: the base schema's `decomposition` property).
// #258 (Taylor ruled REQUIRED 2026-08-10): the Decomposer now owns the WHOLE structure,
// so its tool schema is the strict one — every node must carry canonical_branch + leaves,
// every leaf must carry kind, and `links` (the build layer) rides alongside. Built from
// the same base sub-schemas (one source of truth), tightened here; the base schema FILE
// stays permissive so legacy masters still promote at approve.
// -----------------------------------------------------------------------------

const MASTER_GAMEPLAN_SCHEMA = require('../schemas/master_gameplan.json');
const { isFlagOn } = require('./feature-flags');

// AUDIT: built ONCE at require time and exported as a shared frozen-by-convention
// object. Every consumer deep-copies out of MASTER_GAMEPLAN_SCHEMA below, so this
// module never mutates the base schema — but a consumer that mutates the EXPORT
// would corrupt it for every other consumer in the process. Nobody does today
// (server.js and the diff rig both only read it), and a test pins the shape.
const DECOMPOSE_SOURCE_TOOL_SCHEMA = (() => {
  const items = JSON.parse(JSON.stringify(MASTER_GAMEPLAN_SCHEMA.properties.decomposition.items));
  items.required = ['unit_id', 'label', 'depends_on', 'canonical_branch', 'leaves'];
  // #320 (Scott 2026-08-25) — `open_question` is ACCEPTED unconditionally (it rides
  // in from the base schema's properties) and REQUIRED only behind
  // OPEN_QUESTION_REQUIRED, matching the gate in lib/master-gameplan-schema.js.
  //
  // It has to be named in the TOOL CONTRACT and not only in the prompt prose: a
  // field the model is merely told about in prose is one it omits under load, and
  // an omitted open question is the exact condition that makes Agent 3 improvise.
  // But requiring it before Scott's Decomposer publishes would fail every carve —
  // his prompt cannot emit a field it has never been told about. Scott's gate:
  // "current prompts stay live until the decompose_source tool schema ACCEPTS both
  // fields." Accepting ships now; requiring flips with his publish.
  // #332 — `tension` rides the SAME flag (Taylor 2026-08-26). One Decomposer
  // publish emits both fields, so one flip covers both; two flags would only be two
  // chances to half-flip, and either half flipped early takes decompose down.
  if (isFlagOn('OPEN_QUESTION_REQUIRED')) items.required.push('open_question', 'tension');
  if (items.properties && items.properties.canonical_branch) {
    items.properties.canonical_branch.required = ['label', 'canonical_text'];
  }
  if (items.properties && items.properties.leaves && items.properties.leaves.items) {
    // `kind` offered, not required — Scott's prompt says "unmarked defaults to
    // conceptual" (agent_master_decomposer.md:127). The enum stays strict.
    items.properties.leaves.items.required = ['leaf_key', 'label'];
  }
  return {
    type: 'object',
    properties: {
      decomposed_source_material: { type: 'string' },
      decomposition: { ...JSON.parse(JSON.stringify(MASTER_GAMEPLAN_SCHEMA.properties.decomposition)), items },
      links: JSON.parse(JSON.stringify(MASTER_GAMEPLAN_SCHEMA.properties.links)),
    },
    // `links` is offered but NOT required (Taylor ruled 2026-08-10): Scott's published
    // Decomposer emits the build-layer links as PROSE inside decomposed_source_material,
    // not as structured data (agent_master_decomposer.md:143-144). Requiring the array
    // would demand a field his instructions never mention. Open question: shared-todo #264.
    required: ['decomposed_source_material', 'decomposition'],
    additionalProperties: false,
  };
})();

// The forced tool's NAME and the content-free user message. Both were private to
// decompose-runner.js; the rig needs them to build the identical request, and
// duplicating a string literal across two files is how the two quietly diverge.
const DECOMPOSE_SOURCE_TOOL_NAME = 'decompose_source';

const DECOMPOSE_SOURCE_TOOL_DESCRIPTION = 'Decompose this source: emit BOTH the teaching material '
  + '(decomposed_source_material) AND the structured decomposition (every unit with '
  + 'unit_id, label, depends_on, its canonical_branch and its leaves), plus the '
  + 'build-layer links between units. Do NOT sequence a curriculum — that is the '
  + 'Architect\'s job, later, from what you produce here.';

module.exports = {
  DECOMPOSE_SOURCE_TOOL_SCHEMA,
  DECOMPOSE_SOURCE_TOOL_NAME,
  DECOMPOSE_SOURCE_TOOL_DESCRIPTION,
};
