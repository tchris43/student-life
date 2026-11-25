// ==== Jev scorer — Jev decides, code counts (shared-todo #378 + #389, DARK) ====
// PUBLIC API
//   readJevScorerConfig(env)                       → thresholds, link scope, model pin
//   loadScorerBank(file?)                          → the question bank (data file Scott edits)
//   buildPrincipleQuestions(node, bank)            → { questions } — the links + term check for one principle
//   buildSeedPosedQuestions(nodes, bank)           → { questions } — one "was this seed asked?" per principle
//   scorePrinciple(node, answers, cfg, { seedPosed }) → per-principle result (verdicts, k/n, score, class)
//   scoreLecture(principleResults)                 → { lecture_score, principle_gaps, gap_classes, not_asked, omitted }
//   stepVerdictRows(sessionId, results, cfg, ids)  → rows for the step_verdicts table
// USED BY: nothing live yet. Wired only into the replay harness until Scott signs the
//   replay (#378 deploy gate). The Aug 3 agent_scorer stays the live scorer.
// HIDES: question naming, the produced/uncertain/absent bands, the gap-class rule,
//   the "not asked" handling.
// =====================================================================
//
// IN ONE LINE: Jev answers one yes/no per link; this file turns those probabilities
// into k/n, a principle score and a lecture score. No model ever sets a number here
// (#356: "as long as the model can emit a score, it does, and it wins").
//
// SCOTT'S RULES (#378, as amended by #389 on 2026-11-20):
//   p >= 0.70 → produced; 0.40 <= p < 0.70 → uncertain (not in k, reported); p < 0.40 → absent
//   principle score = round(100 × k/n). NO extension / transfer on the probe (#389 pick 2).
//   n = the number of derivable links in scoring_path; a disagreeing scoring_n is flagged (#389 pick 4).
//   gap class, one per probed principle (#389 pick 3 + B):
//     k < n → "concept";  k = n AND term check < θ → "term";  else → "none"
//   seed never posed → every link row kept as "not_asked" (no p), out of k/n and out of
//     every score; professor sees "<unit> not asked for this student", student sees
//     "not covered this time", never "absent" (#389 pick 5).
//   lecture_score = simple unweighted mean of the probed principle scores, rounded
//
// BORDER QUESTIONS (CLAUDE.md "outside-code borders"):
// 1. If Jev's answer format changes, lib/jev.js checkAnswers throws; this file only
//    reads answers[name].noul, in one function (_p).
// 2. Running twice: pure functions; the same answers give the same score every time.
// 3. Tests run on hand-written answers. Real Jev may answer a question with a p that
//    sits exactly on a threshold — the bands below are closed at the bottom (>=).
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_BANK_FILE = path.join(__dirname, '..', '..', 'prompts', 'jev', 'probe_scorer_bank.json');
const LINK_SCOPES = ['whole', 'slice'];

// Config, not prompt (Scott: "Thresholds are config, not prompt").
function readJevScorerConfig(env = process.env) {
  const num = (name, fallback) => {
    const v = Number(env[name]);
    return Number.isFinite(v) ? v : fallback;
  };
  return {
    theta: num('JEV_THETA', 0.70),
    uncertainFloor: num('JEV_UNCERTAIN_FLOOR', 0.40),
    seedPosedMin: num('JEV_SEED_POSED_MIN', 0.50),
    // #389 A: whole = every learner turn in the session per link (default);
    // slice = only the turns tagged with that principle. Scott's scope test decides.
    linkScope: LINK_SCOPES.includes(env.JEV_LINK_SCOPE) ? env.JEV_LINK_SCOPE : 'whole',
    model: env.JEV_SCORER_MODEL || 'jev-1.14.0',   // #389 C: Scott tests on 1.14.0
  };
}

function loadScorerBank(file = DEFAULT_BANK_FILE) {
  const bank = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const key of ['step', 'term_used', 'seed_posed']) {
    if (!bank[key] || typeof bank[key].instructions !== 'string') {
      throw new Error(`jev scorer bank: missing question "${key}"`);
    }
  }
  return bank;
}

// Fill {placeholders} in a bank question. Unknown placeholders stay as written, so a
// typo in Scott's bank is visible in the logged request rather than silently blank.
function _fill(question, values) {
  const fill = (s) => String(s).replace(/\{(\w+)\}/g, (m, k) => (values[k] != null ? String(values[k]) : m));
  const out = { type: question.type, instructions: fill(question.instructions) };
  if (question.criteria) {
    out.criteria = Object.fromEntries(Object.entries(question.criteria).map(([k, v]) => [k, fill(v)]));
  }
  return out;
}

function derivableSteps(node) {
  return (Array.isArray(node && node.scoring_path) ? node.scoring_path : [])
    .filter((s) => s && s.kind === 'derivable');
}

function buildPrincipleQuestions(node, bank) {
  const questions = {};
  for (const step of derivableSteps(node)) {
    questions[`step__${step.step_key}`] = _fill(bank.step, { canonical: step.canonical, element: step.element });
  }
  // #389 B (Scott's rule J1: atomic questions, AND/OR in code). Asked once per
  // PRINCIPLE: {element} gets the node's name. AUDIT: if Scott's bank asks it per
  // link, this changes shape.
  questions.term_used = _fill(bank.term_used, { element: node.name || node.unit_id });
  return { questions };
}

// One request per session: "was this principle's seed problem put to the learner?"
// It has to see the PROBER's turns, so it is asked apart from the link questions,
// which see learner turns only.
function buildSeedPosedQuestions(nodes, bank) {
  const questions = {};
  for (const node of nodes) {
    questions[`seed_posed__${node.unit_id}`] = _fill(bank.seed_posed, { seed_problem: node.seed && node.seed.problem });
  }
  return { questions };
}

// The ONE place a Jev answer is read.
function _p(answers, name) {
  const a = answers && answers[name];
  return a && typeof a.noul === 'number' ? a.noul : null;
}

function _band(p, cfg) {
  if (p >= cfg.theta) return 'produced';
  if (p >= cfg.uncertainFloor) return 'uncertain';
  return 'absent';
}

// opts.seedPosed: false → the principle's seed was never asked; nothing is scored.
function scorePrinciple(node, answers, cfg, opts = {}) {
  const steps = derivableSteps(node);
  const n = steps.length;
  const nMismatch = (Number.isInteger(node.scoring_n) && node.scoring_n !== n)
    ? { scoring_n: node.scoring_n, derivable: n } : null;
  if (nMismatch) console.warn(`[jev-scorer] ${node.unit_id}: scoring_n ${nMismatch.scoring_n} but ${n} derivable links; n = ${n}`);

  if (opts.seedPosed === false) {
    return {
      unit_id: node.unit_id,
      stepVerdicts: steps.map((s) => ({ step_key: s.step_key, p: null, verdict: 'not_asked' })),
      k: null, n, nMismatch, termUsedP: null,
      notAsked: true, omitted: true, omitReason: 'seed_not_posed',
      score: null, gapClass: null,
    };
  }

  const stepVerdicts = [];
  for (const step of steps) {
    const p = _p(answers, `step__${step.step_key}`);
    // A step Jev did not answer is a hard error, never an "absent": lib/jev.js already
    // throws when any asked question comes back missing, so reaching here means a
    // caller passed the wrong answers object.
    if (p === null) throw new Error(`jev scorer: no answer for ${node.unit_id}/${step.step_key}`);
    stepVerdicts.push({ step_key: step.step_key, p, verdict: _band(p, cfg) });
  }
  const k = stepVerdicts.filter((v) => v.verdict === 'produced').length;
  const termUsedP = _p(answers, 'term_used');

  // Schema-tolerant (#378 weird case): no derivable steps → never a phantom 0 or a
  // divide by zero. The caller falls back to the Aug 3 scorer for this session.
  const scorable = n > 0;
  const score = scorable ? Math.round(100 * (k / n)) : null;

  let gapClass = null;
  if (scorable) {
    if (k < n) gapClass = 'concept';
    // AUDIT: a missing term answer counts as "used correctly" (no term gap). The door
    // throws on a missing answer, so this only matters for a hand-built answers object.
    else if (termUsedP !== null && termUsedP < cfg.theta) gapClass = 'term';
    else gapClass = 'none';
  }

  return {
    unit_id: node.unit_id,
    stepVerdicts, k, n, nMismatch, termUsedP,
    notAsked: false,
    omitted: !scorable,
    omitReason: scorable ? null : 'no_derivable_steps',
    score,
    gapClass,
  };
}

function scoreLecture(principleResults) {
  const probed = principleResults.filter((r) => !r.omitted);
  const principle_gaps = probed.map((r) => ({ principle_id: r.unit_id, score: r.score }));
  const gap_classes = probed.map((r) => ({ principle_id: r.unit_id, class: r.gapClass }));
  // Zero probed principles → null, never 0: nothing was measured (computed-score.js
  // ruling, 2026-08-25). The caller falls back to the Aug 3 scorer.
  const lecture_score = probed.length
    ? Math.round(probed.reduce((s, r) => s + r.score, 0) / probed.length)
    : null;
  return {
    lecture_score,
    principle_gaps,
    gap_classes,
    not_asked: principleResults.filter((r) => r.notAsked).map((r) => ({
      principle_id: r.unit_id,
      professor_label: `${r.unit_id} not asked for this student`,
      student_label: 'not covered this time',
    })),
    omitted: principleResults.filter((r) => r.omitted && !r.notAsked).map((r) => ({ principle_id: r.unit_id, reason: r.omitReason })),
  };
}

// turnIdsByUnit: unit_id → the learner message ids the principle's links were judged on.
// theta + jev_model ride on every row (migration 116 NOT NULL): a verdict read
// without the threshold it was banded at cannot be audited once θ is tuned.
// A never-posed principle writes "not_asked" rows with p = null — that needs
// migration 121 (p nullable, verdict 'not_asked'); 116 alone rejects them.
function stepVerdictRows(sessionId, principleResults, cfg, turnIdsByUnit = {}) {
  const rows = [];
  for (const r of principleResults) {
    if (r.omitted && !r.notAsked) continue;
    for (const v of r.stepVerdicts) {
      rows.push({
        session_id: sessionId,
        unit_id: r.unit_id,
        step_key: v.step_key,
        p: v.p,
        verdict: v.verdict,
        theta: cfg.theta,
        jev_model: cfg.model,
        turn_ids: r.notAsked ? [] : (turnIdsByUnit[r.unit_id] || []),
      });
    }
  }
  return rows;
}

module.exports = {
  readJevScorerConfig,
  loadScorerBank,
  buildPrincipleQuestions,
  buildSeedPosedQuestions,
  scorePrinciple,
  scoreLecture,
  stepVerdictRows,
  DEFAULT_BANK_FILE,
};
