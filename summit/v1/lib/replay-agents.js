'use strict';

// =====================================================================
// replay-agents.js — which agents the replay harness can score, and how
// to build a request for each one.
// =====================================================================
// The Gap-Finder harness (experiments/gapfinder/replay.js) was written against
// one agent. Everything in it is agent-agnostic EXCEPT two things: how the
// model-facing messages get built from a recorded transcript, and which tools
// the turn is offered. This registry is those two things, per agent.
//
// The prober family (prober / gapfinder / pretest) shares ONE runtime — per
// agent_models, "gapfinder is a Prober VARIANT; only the prompt variant
// differs" — so all three collapse to a single builder. That is why
// generalizing from Gap-Finder to the Prober is nearly free, and why A1–A5
// are not: each has its own call path in server.js with a different message
// shape, and each needs its own entry here before it can be replayed.
//
// AUDIT: an agent absent from this registry must THROW, never fall back to the
// prober builder. A silently mis-built request still returns a plausible-looking
// turn, which would be scored and written to replay_results as if it meant
// something. A missing builder is a "not supported yet", not a default.

const probeV2 = require('./probe-v2.js');

// probeMode is what production passes to the seal gate. It decides whether the
// bridge_value premise survives into the payload, so it is NOT cosmetic — see
// the swapped-argument bug fixed 2026-08-12 in experiments/gapfinder/replay.js.
function proberFamily(probeMode) {
  return {
    kind: 'turn',
    probeMode,
    defaultModelEnv: 'PROBER_MODEL',
    defaultModel: 'claude-haiku-4-5',
    maxTokens: 1500,
    promptFile: `agent_${probeMode}.md`,
    // The draft the prompt editor writes for this agent (prompt_drafts.agent).
    draftKey: probeMode,
    tools: () => [probeV2.END_PROBE_TOOL],
    // fixture: a snapshot of one recorded session (see fetchFixture in the worker).
    // clientMessages: the replayed transcript prefix, ending on a learner turn.
    buildMessages(fixture, clientMessages) {
      const keepBridge = probeV2._shouldKeepBridgeValue(probeMode, fixture.probeConfig);
      // Production's own chokepoint. Going through it is what makes the replay's
      // payload byte-identical to the live one — including the answer-key seal,
      // so a raw payload can never reach a model from here.
      return probeV2.buildProberMessages(
        fixture.payload,
        clientMessages,
        fixture.probeConfig,
        keepBridge,
      );
    },
  };
}

// ---------------------------------------------------------------------------
// Artifact agents — Scorer and Decomposer.
// ---------------------------------------------------------------------------
// These do not take a conversational turn, so almost none of the turn machinery
// applies: there is no cut point, no "what did it say next", no learner reading
// the output. They consume a whole recorded input and emit a structured object.
//
// They are also EASIER to replay than the prober family, because production
// already injects their prompt: runScorer / runDecomposer take `systemPrompt` as
// a dependency. The harness passes the candidate prompt in through that same
// seam, so the replayed call is production's call with one substituted argument
// — a narrower difference than the prober path can claim.
//
// AUDIT: `callModelWithTool` is re-implemented here rather than imported from
// server.js. Importing it would boot the Express app (routes, timers, the
// replay worker itself) as a side effect of scoring a case. The contract is
// narrow — send a forced-tool request, return the raw Anthropic response — and
// it is pinned by a test. If server.js's version grows behavior the scorer
// depends on, this diverges silently; that is the cost of not booting a server
// inside a test harness, and it is the right trade at this size.
function toolCaller(anthropic, model, maxTokens) {
  return async function callModelWithTool(systemPrompt, messages, tool) {
    return anthropic.messages.create({
      model,
      max_tokens: maxTokens,
      system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
      messages,
      tools: [tool],
      tool_choice: { type: 'tool', name: tool.name },
    });
  };
}

const scorer = {
  kind: 'artifact',
  promptFile: 'agent_scorer.md',
  draftKey: 'scorer',
  defaultModelEnv: 'SCORER_MODEL',
  defaultModel: 'claude-sonnet-4-6',
  maxTokens: 8192,
  // The recorded session IS the input. No cut point: the Scorer grades the whole
  // thing, so replaying half of it would grade a conversation that never happened.
  async run({ promptText, fixture, anthropic, model }) {
    const out = await probeV2.runScorer(
      {
        transcript: fixture.messages.map((m) => ({ role: m.role, content: m.content })),
        payload: fixture.payload,
        probeMode: fixture.probeMode,
        sessionId: fixture.sessionId,
      },
      {
        callModelWithTool: toolCaller(anthropic, model, 8192),
        systemPrompt: promptText,
        // No schema validation here ON PURPOSE. Production rejects a malformed
        // score so a learner never sees one; the harness must SHOW it, because
        // "this prompt edit makes the Scorer emit an invalid shape" is exactly
        // the finding a replay exists to surface. Swallowing it as a throw would
        // report the edit as an error instead of as a failing case.
        validateReports: null,
      },
    );
    return out;
  },
};

const decomposer = {
  kind: 'artifact',
  promptFile: 'agent_decomposer.md',
  draftKey: 'decomposer',
  defaultModelEnv: 'DECOMPOSER_MODEL',
  defaultModel: 'claude-sonnet-4-6',
  maxTokens: 16000,
  // Input is the professor's source material, not a transcript. The recorded
  // session is only how we find WHICH material to re-decompose.
  async run({ promptText, fixture, anthropic, model }) {
    if (!fixture.sourceMaterial) {
      throw new Error('decomposer replay needs the source material — the recorded '
        + 'session\'s probe_materials row has no source_text to re-decompose');
    }
    return probeV2.runDecomposer(fixture.sourceMaterial, {
      callModelWithTool: toolCaller(anthropic, model, 16000),
      systemPrompt: promptText,
      validatePayload: null,   // same reasoning as the Scorer above
      assessmentFormat: fixture.assessmentFormat || null,
    });
  },
};

const AGENTS = {
  gapfinder: proberFamily('gapfinder'),
  prober: proberFamily('prober'),
  pretest: proberFamily('pretest'),
  scorer,
  decomposer,
};

function getAgent(name) {
  const a = AGENTS[name];
  if (!a) {
    throw new Error(
      `replay: agent "${name}" has no request builder. Supported: ${Object.keys(AGENTS).join(', ')}. `
      + 'Add an entry to lib/replay-agents.js before queueing runs for it — do NOT reuse another '
      + "agent's builder, which would score a request production never makes.",
    );
  }
  return a;
}

function supportedAgents() {
  return Object.keys(AGENTS);
}

module.exports = { getAgent, supportedAgents, AGENTS };
