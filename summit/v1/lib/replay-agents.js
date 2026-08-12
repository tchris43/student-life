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
    probeMode,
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

const AGENTS = {
  gapfinder: proberFamily('gapfinder'),
  prober: proberFamily('prober'),
  pretest: proberFamily('pretest'),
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
