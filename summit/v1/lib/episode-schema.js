'use strict';

// =====================================================================
// episode-schema.js — validation for the two project-mode tokens (#305)
// =====================================================================
// Same two-layer structure as lib/master-gameplan-schema.js, for the same reason:
//   1. validateEpisodeShape       — Ajv, structural.
//   2. checkEpisodeUnitIntegrity  — the invariant Ajv cannot express: every
//      unit_id the episode references is a unit the learner is actually meant to
//      cover in that session.
// validateEpisode runs both and merges.
//
// WHY VALIDATE AT ALL, given the Architect authored it. Because of WHEN the
// failure would otherwise surface. The episode is written after session N and read
// at the open of session N+1, potentially days later. An episode referencing a unit
// that got re-carved out of the curriculum produces an Agent 3 that opens a world
// about material this session is not teaching — no crash, no error, just a session
// pointed at the wrong thing. Catching it at WRITE time turns a silent wrong
// session into a loud failed authoring that the retry can fix before a learner
// ever sees it.
//
// WORLD_STATE IS DELIBERATELY BARELY VALIDATED. Scott specifies its content per
// archetype (artifact stretch / accreted books + task state / situation record /
// case-walk position / lens correspondence map) but no common shape, and it is
// prose-ish state that deepens across sessions. Pinning a structure here would
// reject valid A5 output the first time Scott adds an archetype. So the check is
// only "is this a non-empty object" — enough to catch A5 writing null or a bare
// string, which is the real failure, and nothing more.

const fs = require('fs');
const path = require('path');
const Ajv = require('ajv');

// AUDIT: loaded synchronously at require-time (mirrors master-gameplan-schema.js).
// A missing/malformed schema file throws on require → the app fails to boot, which
// is correct fail-loud-at-startup behavior for a load-bearing contract.
const _ajv = new Ajv({ allErrors: true, strict: false });
const _episodeSchema = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'schemas', 'episode.json'), 'utf8'),
);
const _validateEpisodeShapeFn = _ajv.compile(_episodeSchema);

// ---------------------------------------------------------------------
// validateEpisodeShape(candidate) -> { valid, errors? }
// ---------------------------------------------------------------------
function validateEpisodeShape(candidate) {
  const valid = _validateEpisodeShapeFn(candidate);
  if (valid) return { valid: true };
  return { valid: false, errors: _validateEpisodeShapeFn.errors };
}

// ---------------------------------------------------------------------
// checkEpisodeUnitIntegrity(episode, master) -> { valid, errors, warnings }
// ---------------------------------------------------------------------
// Scott's invariant: "every unit_id is a kept node in that session's curriculum
// set." Two halves, and they are enforced differently on purpose:
//
//   ERROR   — a unit_id that is not in the curriculum entry for this episode's
//             session_index. The episode would steer Agent 3 at material this
//             session is not teaching.
//   WARNING — this episode's session_index has no curriculum entry at all. That
//             happens legitimately at the END of an arc (the Architect authoring
//             one past the last planned session) and is the Architect's judgment
//             to make, not this function's.
//
// Stays defensive: never throws on partial input, returns structured errors
// instead. Called after validateEpisodeShape, but must not assume it passed.
function checkEpisodeUnitIntegrity(episode, master) {
  const errors = [];
  const warnings = [];

  if (!episode || typeof episode !== 'object') {
    return { valid: false, errors: ['episode is not an object'], warnings };
  }
  if (!master || typeof master !== 'object') {
    // No gameplan to check against. Not an error here — the caller decides
    // whether a missing master is fatal; this function simply cannot judge.
    warnings.push('no master gameplan supplied — unit integrity not checked');
    return { valid: true, errors, warnings };
  }

  const curriculum = Array.isArray(master.curriculum) ? master.curriculum : [];
  const entry = curriculum.find((c) => c && c.session_index === episode.session_index);

  if (!entry) {
    warnings.push(
      `episode session_index ${episode.session_index} has no curriculum entry `
      + '(expected past the end of the arc; suspicious anywhere else)',
    );
    return { valid: true, errors, warnings };
  }

  const kept = new Set(Array.isArray(entry.units) ? entry.units : []);

  // AUDIT: both arrays are optional in the schema, so absent is fine — an episode
  // that references no units cannot reference a wrong one.
  const referenced = [];
  for (const key of ['analogical_map', 'moves']) {
    const arr = episode[key];
    if (!Array.isArray(arr)) continue;
    arr.forEach((item, i) => {
      if (item && typeof item.unit_id === 'string') {
        referenced.push({ unitId: item.unit_id, where: `${key}[${i}]` });
      }
    });
  }

  for (const { unitId, where } of referenced) {
    if (!kept.has(unitId)) {
      errors.push(
        `${where} references unit_id "${unitId}", which is not in the curriculum `
        + `for session ${episode.session_index}`,
      );
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

// ---------------------------------------------------------------------
// validateEpisode(candidate, master) -> { valid, errors, warnings }
// ---------------------------------------------------------------------
// The write-time gate. Shape first: if the shape is wrong the integrity check
// would be reading undefined fields, so it is skipped rather than run on garbage.
function validateEpisode(candidate, master) {
  const shape = validateEpisodeShape(candidate);
  if (!shape.valid) {
    return {
      valid: false,
      errors: (shape.errors || []).map(
        (e) => `${e.instancePath || '/'} ${e.message}`,
      ),
      warnings: [],
    };
  }
  return checkEpisodeUnitIntegrity(candidate, master);
}

// ---------------------------------------------------------------------
// validateWorldState(candidate) -> { valid, errors }
// ---------------------------------------------------------------------
// Deliberately minimal — see the header. A non-empty object passes.
function validateWorldState(candidate) {
  if (candidate === null || candidate === undefined) {
    return { valid: false, errors: ['world_state is missing'] };
  }
  if (typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { valid: false, errors: ['world_state must be an object'] };
  }
  if (Object.keys(candidate).length === 0) {
    return { valid: false, errors: ['world_state is empty'] };
  }
  return { valid: true, errors: [] };
}

module.exports = {
  validateEpisodeShape,
  checkEpisodeUnitIntegrity,
  validateEpisode,
  validateWorldState,
};
