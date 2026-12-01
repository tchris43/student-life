// ==== Jev score session — one probe session through the Jev scorer (#378 + #389, DARK) ====
// PUBLIC API
//   scoreSessionWithJev({ sessionId, transcript, payload, knownNames? }, deps) → Promise<
//       { fallback: 'no_scoring_path' }                       // old payload: use Aug 3 scorer
//     | { lecture, principleResults, stepRows, jevCalls, jevMs, slice }>
//   deps: { jevAsk, bank, cfg }
// USED BY: scripts/jev-scorer-replay.js only. NOT wired into scoring — the Aug 3
//   agent_scorer stays live until Scott signs the replay (#378 deploy gate).
// =====================================================================
//
// IN ONE LINE: decide which seeds were posed (code first, Jev backup), then once per principle about
// its links, count with jev-scorer.js, and keep a record of every Jev call so a number
// can be audited back to the probabilities that produced it.
//
// TWO KINDS OF REQUEST, ON PURPOSE:
//   seed posed — code match first; ONE Jev request per session for the rest, history = the
//     Prober's messages only, because "was this problem asked?" is answered by them.
//   links — one request per principle, history = LEARNER turns only. The
//     prober's wording can carry the canonical; Jev must credit what the learner said.
//     Which learner turns: cfg.linkScope 'whole' (every one, #389 A, default) or
//     'slice' (only that principle's tagged turns, ruling #178).
//
// WHAT LEAVES SUMMIT (ruling #152): jevAsk copies only stage, history, problem and
// code, and de-identifies each (lib/jev-deidentify.js, #392). knownNames = the
// learner's own names, so the door can strip them too.
//
// AUDIT: Jev failures PROPAGATE (ruling #153: no stand-in). A replay over many
// sessions catches per session; a live scorer would retry and then fall back.
// The Prober's own principle tags are NOT used for seed posed (#394). They are wrong often enough (#389 scan: u11 never tagged in 14 of 26
// sessions) that a tag-based "was it asked" would mark answered seeds "not asked".
'use strict';

const { sliceLearnerTurns } = require('./jev-slice.js');
const { _stripFailedTurns } = require('./modes/gapfinder/grading.js');
const { seedCodeMatch } = require('./jev-seed-posed.js');
const {
  buildPrincipleQuestions, buildSeedPosedQuestions, scorePrinciple, scoreLecture, stepVerdictRows,
} = require('./jev-scorer.js');

function _scorableNodes(payload) {
  const nodes = payload && Array.isArray(payload.decomposition) ? payload.decomposition : [];
  return nodes.filter((n) => n && typeof n.unit_id === 'string'
    && Array.isArray(n.scoring_path) && n.scoring_path.some((s) => s && s.kind === 'derivable'));
}

function _conversation(transcript) {
  return _stripFailedTurns(transcript)
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim());
}

async function scoreSessionWithJev({ sessionId, transcript, payload, knownNames = [] }, deps) {
  const { jevAsk, bank, cfg } = deps;
  const nodes = _scorableNodes(payload);
  // Schema-tolerant (#378 weird case): no scoring_path → the Aug 3 scorer, flagged.
  if (!nodes.length) return { fallback: 'no_scoring_path' };

  const jevCalls = [];
  const ask = (unitId, questions, history, problem, turnsSent) => jevAsk(questions, {
    stage: 'probe_scorer',
    history,
    problem,
  }, {
    model: cfg.model,
    knownNames,
    record: (r) => jevCalls.push({
      unit_id: unitId,
      model: r.model,
      model_reported: r.modelReported,
      request_id: r.requestId,
      latency_ms: r.latencyMs,
      theta: cfg.theta,
      turns_sent: turnsSent,
      answers: r.answers,
    }),
  });

  // 1. Which seeds were posed. Code first (#394 change 3): a seed whose code appears in any
  // Prober message is asked, no Jev call. Everything else goes to Jev, which reads ALL the
  // Prober's messages and nothing else.
  const convo = _conversation(transcript);
  const proberTurns = convo.filter((m) => m.role === 'assistant');
  const posedByCode = new Set(nodes.filter((n) => seedCodeMatch(n.seed, proberTurns.map((m) => m.content)) === true).map((n) => n.unit_id));
  const needJev = nodes.filter((n) => !posedByCode.has(n.unit_id));
  const seedAnswers = needJev.length
    ? await ask('_seed_posed', buildSeedPosedQuestions(needJev, bank).questions,
      proberTurns.map((m) => ({ role: m.role, content: m.content })), null, proberTurns.length)
    : {};

  // 2. Links for every principle; a not-posed one is scored on produced links only (partial evidence).
  const slice = sliceLearnerTurns(transcript, payload);
  const learnerTurns = convo.filter((m) => m.role === 'user');
  const principleResults = [];
  const turnIdsByUnit = {};
  for (const node of nodes) {
    const a = seedAnswers[`seed_posed__${node.unit_id}`];
    const seedPosed = posedByCode.has(node.unit_id) || !(a && typeof a.noul === 'number' && a.noul < cfg.seedPosedMin);
    const turns = cfg.linkScope === 'slice'
      ? (slice.byUnit[node.unit_id] || { turns: [] }).turns
      : learnerTurns.map((m) => ({ id: m.id ?? null, content: m.content }));
    turnIdsByUnit[node.unit_id] = turns.map((t) => t.id).filter((id) => id != null);
    const { questions } = buildPrincipleQuestions(node, bank);
    const answers = await ask(node.unit_id, questions,
      turns.map((t) => ({ role: 'user', content: t.content })), node.seed && node.seed.problem, turns.length);
    principleResults.push(scorePrinciple(node, answers, cfg, { seedPosed }));
  }

  return {
    lecture: scoreLecture(principleResults),
    principleResults,
    stepRows: stepVerdictRows(sessionId, principleResults, cfg, turnIdsByUnit),
    jevCalls,
    jevMs: jevCalls.reduce((s, c) => s + (c.latency_ms || 0), 0),
    slice: { scope: cfg.linkScope, untagged: slice.untagged, wholeTranscript: slice.wholeTranscript },
  };
}

module.exports = { scoreSessionWithJev };
