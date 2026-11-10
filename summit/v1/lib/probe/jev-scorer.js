// ==== Jev scorer — Jev decides, code counts (shared-todo #378, DARK) ====
// PUBLIC API
//   readJevScorerConfig(env)                       → thresholds + weights (Scott's defaults)
//   loadScorerBank(file?)                          → the question bank (data file Scott edits)
//   buildPrincipleQuestions(node, bank, opts)      → { questions } — one Jev request per principle
//   scorePrinciple(node, answers, cfg, opts)       → per-principle result (verdicts, k/n, j/m, score)
//   scoreLecture(principleResults)                 → { lecture_score, principle_gaps, gap_classes, omitted }
//   stepVerdictRows(sessionId, results, cfg, ids)  → rows for the step_verdicts table (omitted principles: none)
// USED BY: nothing live yet. Wired only into the replay harness until Scott signs the
//   replay (#378 deploy gate). The Aug 3 agent_scorer stays the live scorer.
// HIDES: question naming, the produced/uncertain/absent bands, the transfer blend,
//   the seed-not-posed omission, the gap-class rule.
// =====================================================================
//
// IN ONE LINE: Jev answers one yes/no per derivable step; this file turns those
// probabilities into k/n, a principle score and a lecture score. No model ever sets
// a number here (#356: "as long as the model can emit a score, it does, and it wins").
//
// SCOTT'S RULES, VERBATIM (#378):
//   p >= 0.70 → produced; 0.40 <= p < 0.70 → uncertain (not in k, reported); p < 0.40 → absent
//   term_gap >= 0.70 → class "term"; else if k < n → class "concept"
//   seed_posed < 0.50 → principle omitted from principle_gaps and lecture_score
//   principle score = round(100 × [0.70·k/n + 0.30·j/m]) when an extension was posed,
//                     else round(100 × k/n)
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
    transferWeight: num('TRANSFER_WEIGHT', 0.30),
    model: env.JEV_SCORER_MODEL || 'jev-1.13.0',
  };
}

function loadScorerBank(file = DEFAULT_BANK_FILE) {
  const bank = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const key of ['step', 'extension_bullet', 'term_gap', 'seed_posed']) {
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

// A rubric string → its bullets. [ASSUMED] the Decomposer writes one point per line,
// optionally bulleted; a rubric with no line breaks is ONE bullet (m = 1).
function rubricBullets(rubric) {
  const lines = String(rubric || '').split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  return lines;
}

// opts.extensionIndex: which seed.extensions[] entry was posed and answered, or null.
// Who decides that is an open seam (see notes/specs/jev_scorer_spec.md).
function buildPrincipleQuestions(node, bank, opts = {}) {
  const questions = {};
  for (const step of derivableSteps(node)) {
    questions[`step__${step.step_key}`] = _fill(bank.step, { canonical: step.canonical, element: step.element });
  }
  const ext = _posedExtension(node, opts);
  if (ext) {
    rubricBullets(ext.rubric).forEach((b, i) => {
      questions[`ext__${i}`] = _fill(bank.extension_bullet, { rubric_bullet: b });
    });
  }
  // AUDIT: term_gap is asked once per PRINCIPLE, so {element} gets the node's name,
  // not a step's. If Scott's bank asks it per step, this changes shape.
  questions.term_gap = _fill(bank.term_gap, { element: node.name || node.unit_id });
  questions.seed_posed = _fill(bank.seed_posed, { seed_problem: node.seed && node.seed.problem });
  return { questions };
}

function _posedExtension(node, opts) {
  const i = opts.extensionIndex;
  const list = node && node.seed && Array.isArray(node.seed.extensions) ? node.seed.extensions : [];
  return Number.isInteger(i) && list[i] ? list[i] : null;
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

function scorePrinciple(node, answers, cfg, opts = {}) {
  const steps = derivableSteps(node);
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
  // n is the DERIVABLE count, not scoring_n. The carve validator records a drift between
  // the two as a warning only (#300); counting what was actually asked keeps k <= n.
  // AUDIT: Scott's text says n = scoring_n. They agree on every valid carve; on a
  // drifted one this uses the real step count. Flagged for Scott.
  const n = steps.length;

  const ext = _posedExtension(node, opts);
  let j = null;
  let m = null;
  if (ext) {
    const bullets = rubricBullets(ext.rubric);
    m = bullets.length;
    j = bullets.filter((_, i) => (_p(answers, `ext__${i}`) ?? 0) >= cfg.theta).length;
  }

  const seedPosedP = _p(answers, 'seed_posed');
  const termGapP = _p(answers, 'term_gap');
  // Schema-tolerant (#378 weird case): no derivable steps → never a phantom 0 or a
  // divide by zero. The caller falls back to the Aug 3 scorer for this session.
  const scorable = n > 0;
  const omitted = !scorable || (seedPosedP !== null && seedPosedP < cfg.seedPosedMin);

  let score = null;
  if (scorable) {
    const coverage = k / n;
    const raw = (m && m > 0)
      ? 100 * ((1 - cfg.transferWeight) * coverage + cfg.transferWeight * (j / m))
      : 100 * coverage;   // renormalised, NOT coverage × 0.70 (same rule as computed-score.js)
    score = Math.round(raw);
  }

  let gapClass = null;
  if (termGapP !== null && termGapP >= cfg.theta) gapClass = 'term';
  else if (k < n) gapClass = 'concept';

  return {
    unit_id: node.unit_id,
    stepVerdicts, k, n, j, m,
    seedPosedP, termGapP,
    omitted,
    omitReason: !scorable ? 'no_derivable_steps' : (omitted ? 'seed_not_posed' : null),
    score,
    gapClass,
  };
}

function scoreLecture(principleResults) {
  const probed = principleResults.filter((r) => !r.omitted);
  const principle_gaps = probed.map((r) => ({ principle_id: r.unit_id, score: r.score }));
  // AUDIT: Scott's text says gap_classes is "one entry per probed principle", but a
  // principle with k = n and no term gap has no class in his rule. It gets NO entry
  // here (a fully produced principle is not a gap). Open question to Scott.
  const gap_classes = probed.filter((r) => r.gapClass).map((r) => ({ principle_id: r.unit_id, class: r.gapClass }));
  // Zero probed principles → null, never 0: nothing was measured (computed-score.js
  // ruling, 2026-08-25). The caller falls back to the Aug 3 scorer.
  const lecture_score = probed.length
    ? Math.round(probed.reduce((s, r) => s + r.score, 0) / probed.length)
    : null;
  return {
    lecture_score,
    principle_gaps,
    gap_classes,
    omitted: principleResults.filter((r) => r.omitted).map((r) => ({ principle_id: r.unit_id, reason: r.omitReason })),
  };
}

// turnIdsByUnit: unit_id → the learner message ids that principle's slice covered.
// theta + jev_model ride on every row (migration 116 NOT NULL): a verdict read
// without the threshold it was banded at cannot be audited once θ is tuned.
// AUDIT: an OMITTED principle (seed never posed) writes NO rows. Session Review and
// "resolve only what they got wrong" read this table, and a never-asked principle
// would otherwise show the learner a row of "absent" steps. Open to Scott (#382).
function stepVerdictRows(sessionId, principleResults, cfg, turnIdsByUnit = {}) {
  const rows = [];
  for (const r of principleResults) {
    if (r.omitted) continue;
    for (const v of r.stepVerdicts) {
      rows.push({
        session_id: sessionId,
        unit_id: r.unit_id,
        step_key: v.step_key,
        p: v.p,
        verdict: v.verdict,
        theta: cfg.theta,
        jev_model: cfg.model,
        turn_ids: turnIdsByUnit[r.unit_id] || [],
      });
    }
  }
  return rows;
}

module.exports = {
  readJevScorerConfig,
  loadScorerBank,
  buildPrincipleQuestions,
  scorePrinciple,
  scoreLecture,
  stepVerdictRows,
  rubricBullets,
  DEFAULT_BANK_FILE,
};
