// ==== Jev scoring, LIVE but beside the stored scorer (Taylor 2026-12-04) ====
// IN ONE LINE: when a probe session has been scored the usual way, score it again with Jev in the
// background and keep the per-step rows in step_verdicts.
//
// WHAT THE LEARNER AND PROFESSOR SEE: nothing different. The Aug 3 scorer's report is still the
// one shown. Jev's rows are for Scott (and the report page) to read next to it, because the
// replay trials had Jev far below the stored scores and Scott has not signed the wording (#396).
// Switching a report over to Jev's numbers is a separate, deliberate step.
//
// OFF SWITCH: JEV_SCORING=0. No TYPESAFE_API_KEY → jevAsk throws → logged, nothing stored.
// BORDER QUESTIONS: (1) Jev's answer format changes → lib/jev.js checkAnswers throws, caught here.
// (2) Runs twice → upsert on (session, unit, step), one set of rows. (3) Tests use a fake jevAsk.
'use strict';

const { scoreSessionWithJev } = require('./jev-score-session.js');
const { readJevScorerConfig, loadScorerBank } = require('./jev-scorer.js');

function enabled(env = process.env) {
  const v = String(env.JEV_SCORING == null ? '1' : env.JEV_SCORING).trim().toLowerCase();
  return !['0', 'false', 'no', 'off'].includes(v);
}

// deps: { jevAsk, db: { getLearnerNamesForSession, upsertStepVerdicts }, bank?, cfg? }
async function scoreAndStore({ sessionId, transcript, payload }, deps) {
  if (!enabled()) return { skipped: 'off' };
  // De-identification needs the learner's names; if they cannot be read, send nothing (ruling #152).
  const knownNames = await deps.db.getLearnerNamesForSession(sessionId);
  if (!Array.isArray(knownNames)) return { skipped: 'names_unavailable' };
  const result = await scoreSessionWithJev(
    { sessionId, transcript, payload, knownNames },
    { jevAsk: deps.jevAsk, bank: deps.bank || loadScorerBank(), cfg: deps.cfg || readJevScorerConfig() },
  );
  if (result.fallback) return { skipped: result.fallback };
  const stored = await deps.db.upsertStepVerdicts(result.stepRows);
  console.log(`[jev-score] session=${sessionId} rows=${result.stepRows.length} stored=${stored} ms=${result.jevMs}`);
  return { stored, rows: result.stepRows.length, lecture: result.lecture };
}

module.exports = { scoreAndStore, enabled };
