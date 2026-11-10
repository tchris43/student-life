// ==== Jev score session — one probe session through the Jev scorer (#378, DARK) ====
// PUBLIC API
//   scoreSessionWithJev({ sessionId, transcript, payload }, deps) → Promise<
//       { fallback: 'no_scoring_path' }                       // old payload: use Aug 3 scorer
//     | { lecture, principleResults, stepRows, jevCalls, slice }>
//   deps: { jevAsk, bank, cfg, extensionIndexFor?(node) → index|null }
// USED BY: scripts/jev-scorer-replay.js only. NOT wired into scoring — the Aug 3
//   agent_scorer stays live until Scott signs the replay (#378 deploy gate).
// =====================================================================
//
// IN ONE LINE: slice the transcript per principle, ask Jev one request per principle,
// count with jev-scorer.js, and keep a record of every Jev call so a number can be
// audited back to the probabilities that produced it.
//
// WHAT LEAVES SUMMIT (ruling #152): jevAsk copies only stage, history, problem and
// code. history = that principle's LEARNER turns (role + content, no ids); problem =
// the seed problem. The canonicals ride in the question instructions — Jev is on the
// scorer side of the answer firewall and emits no text (#378 step 2).
//
// AUDIT: Jev failures PROPAGATE (ruling #153: no stand-in). A replay over many
// sessions catches per session; a live scorer would retry and then fall back.
'use strict';

const { sliceLearnerTurns } = require('./jev-slice.js');
const { buildPrincipleQuestions, scorePrinciple, scoreLecture, stepVerdictRows } = require('./jev-scorer.js');

function _scorableNodes(payload) {
  const nodes = payload && Array.isArray(payload.decomposition) ? payload.decomposition : [];
  return nodes.filter((n) => n && typeof n.unit_id === 'string'
    && Array.isArray(n.scoring_path) && n.scoring_path.some((s) => s && s.kind === 'derivable'));
}

async function scoreSessionWithJev({ sessionId, transcript, payload }, deps) {
  const { jevAsk, bank, cfg } = deps;
  const extensionIndexFor = deps.extensionIndexFor || (() => null);
  const nodes = _scorableNodes(payload);
  // Schema-tolerant (#378 weird case): no scoring_path → the Aug 3 scorer, flagged.
  if (!nodes.length) return { fallback: 'no_scoring_path' };

  const slice = sliceLearnerTurns(transcript, payload);
  const principleResults = [];
  const jevCalls = [];
  for (const node of nodes) {
    const extensionIndex = extensionIndexFor(node);
    const { questions } = buildPrincipleQuestions(node, bank, { extensionIndex });
    const turns = (slice.byUnit[node.unit_id] || { turns: [] }).turns;
    const answers = await jevAsk(questions, {
      stage: 'probe_scorer',
      history: turns.map((t) => ({ role: 'user', content: t.content })),
      problem: node.seed && node.seed.problem,
    }, {
      model: cfg.model,
      record: (r) => jevCalls.push({
        unit_id: node.unit_id,
        model: r.model,
        model_reported: r.modelReported,
        request_id: r.requestId,
        latency_ms: r.latencyMs,
        theta: cfg.theta,
        turns_sent: turns.length,
        answers: r.answers,
      }),
    });
    principleResults.push(scorePrinciple(node, answers, cfg, { extensionIndex }));
  }

  const turnIdsByUnit = Object.fromEntries(Object.entries(slice.byUnit).map(([u, v]) => [u, v.turnIds]));
  return {
    lecture: scoreLecture(principleResults),
    principleResults,
    stepRows: stepVerdictRows(sessionId, principleResults, cfg, turnIdsByUnit),
    jevCalls,
    slice: { untagged: slice.untagged, wholeTranscript: slice.wholeTranscript },
  };
}

module.exports = { scoreSessionWithJev };
