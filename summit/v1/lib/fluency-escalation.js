// =====================================================================
// Fluency Mode — the ESCALATION LADDER (shared-todo #324). STUB + the settled half.
// PURE — no DB, no I/O, no model call, and no clock of its own.
// =====================================================================
// IN ONE LINE: work out which rung the learner has earned — leaf, movement, or a
// cumulative span — and assemble the cue for it out of stored fields.
//
// WHY PURE, and why that is not a style preference: lib/fluency-drill-machine.js
// is pure so that a resent turn reproduces the same rep and collapses onto the row
// it already wrote (#271). This module is called from inside that step. A clock or
// a DB read in here would silently break that idempotency guarantee, and the
// symptom would be double-banked productions inflating retention — not a crash.
// `now` is therefore always PASSED IN.
//
// WHAT IS BUILT vs WHAT IS NOT — read escalationOpenForks() below before extending.
// Scott's backend doc settles the ladder's SHAPE: the three rungs, the accretion
// order, the cue frames, "a movement opens when all its leaves are chunk-ready",
// "a span advances on one clean unaided recitation". All of that is here.
// It does NOT settle the pedagogy underneath: what makes two encounters separate,
// what a demotion does. Those are shared-todo #345 forks 1-4 and are DELIBERATELY
// NOT IMPLEMENTED. There is no demotion path in this file at all.
//
// THE FLAG. Nothing here runs in production: FLUENCY_ESCALATION_ENABLED is off and
// stays off until Scott's forks are answered AND the runner passes an end-to-end
// run on scope baee2201 (6 movements / 23 leaves) — his coordinated-cutover rule,
// which also governs when the v7 LLM agent_fluency_drill may finally be retired.
// =====================================================================
'use strict';

const { isFlagOn } = require('./feature-flags.js');
const { step, hydrate } = require('./fluency-drill-machine.js');
const { gradeSlots, gradeSequence } = require('./fluency-grader.js');
// NOTE the dependency DIRECTION: this module knows the drill machine; the drill
// machine does not know this one. That is what keeps option B cycle-free.

const LEVEL = { LEAF: 'leaf', MOVEMENT: 'movement', SESSION: 'session' };

// [SCOTT-unruled where marked — #345.] The STRUCTURE is engineering; these numbers
// and rules are pedagogy, exactly as fluency-strength.js says of its own config.
const DEFAULT_ESCALATION_CONFIG = {
  // Scott: "N = 2 and 'separate encounter' are config."
  encountersToChunkReady: 2,
  // [#345 FORK 1 — UNRULED.] What makes two encounters SEPARATE. Scott named the
  // failure ("a leaf nailed twice five minutes apart promotes, then collapses a
  // week later") but not the bar. This is Claude's recommendation standing in for
  // his answer: a different drill session AND a different calendar day, so the
  // queue's own spacing had to bring the leaf back. Swap the value, not the
  // machinery, when he rules.
  separateEncounter: 'session_and_day',
};

// The FLAG. Off by default; the whole ladder is dark until Scott's forks land.
function escalationEnabled() {
  return isFlagOn('FLUENCY_ENCODING_ENABLED') && isFlagOn('FLUENCY_ESCALATION_ENABLED');
}

// The forks this module is knowingly incomplete on. Asserted by a test so that
// deleting an entry without answering it turns the suite red — the omission is
// otherwise invisible, because a ladder with no demotion path still runs fine.
function escalationOpenForks() {
  return [
    'separate_encounter',    // #345 fork 1 — running on the recommendation above
    'faded_leaf_span',       // #345 fork 2 — NOT BUILT: does a reached span hold?
    'order_grain',           // #345 fork 3 — order demotion inert at movement grain
    'association_strength',  // #345 fork 4 — NOT BUILT: where it lives
  ];
}

// -----------------------------------------------------------------------------
// buildLadder — the ordered movements, each with its leaves.
//
// ORDER IS PARSED, NOT SORTED. Scott writes the arc as unit_1..unit_6; the live
// keys on baee2201 are `unit_1_servant_presented` … `unit_6_verdict_owned`, so the
// integer is read out of the key. A lexical sort agrees on six movements and
// mis-orders at unit_10 — and a mis-ordered ladder turns every CORRECT session
// recitation into an order failure, which demotes a learner who did it right.
//
// A trunk with no parseable unit number has no place in the arc and is dropped,
// rather than defaulted to one end of the recitation. Same for a trunk with no
// leaves: nothing to produce, so it must not occupy a rung or block the movements
// after it.
// -----------------------------------------------------------------------------
const UNIT_NUMBER = /^unit_(\d+)(?:_|$)/;

function unitNumberOf(nodeKey) {
  const m = UNIT_NUMBER.exec(String(nodeKey || ''));
  return m ? Number(m[1]) : null;
}

function buildLadder(nodes) {
  const list = Array.isArray(nodes) ? nodes : [];
  const trunks = list.filter((n) => !n.parentNodeKey && unitNumberOf(n.nodeKey) !== null);

  return trunks
    .map((trunk) => ({
      id: trunk.id,
      nodeKey: trunk.nodeKey,
      label: trunk.label,
      canonicalText: trunk.canonicalText,   // FRAME ONLY. Never a scored slot, never cued.
      unitNumber: unitNumberOf(trunk.nodeKey),
      leaves: list.filter((n) => n.parentNodeKey === trunk.nodeKey),
    }))
    .filter((unit) => unit.leaves.length > 0)
    .sort((a, b) => a.unitNumber - b.unitNumber);
}

// -----------------------------------------------------------------------------
// renderRungCue — Scott's fixed frames, assembled from stored fields.
//
// Ruling 3: place-label + fixed frame, no generation, no content hint, each cue
// self-contained. The leaf rung already works this way (fluency-drill-machine's
// renderCue returns the authored label verbatim and does not even restyle it),
// and the reason is in the wiki: a chunk fires at near-zero cost only against a
// STABLE cue, so varying the wording quietly makes the drill worse at its one job.
//
// The session cue deliberately does NOT list the movements. Naming them would hand
// the learner the retrieval structure the cumulative rung exists to test.
// -----------------------------------------------------------------------------
function renderRungCue(rung) {
  if (!rung) return '';
  if (rung.level === LEVEL.MOVEMENT) {
    const unit = (rung.units || [])[0];
    if (!unit) return '';
    return `${(unit.label || unit.nodeKey || '').trim()} — give me the whole movement, in order.`;
  }
  if (rung.level === LEVEL.SESSION) {
    return `Produce all of ${(rung.sessionLabel || 'this session').trim()}, movement by movement.`;
  }
  return '';   // the LEAF rung's cue belongs to the drill machine, unchanged.
}

// -----------------------------------------------------------------------------
// unaidedEncounters — the mechanical half of Scott's promotion gate.
//
// Counts CLEAN UNAIDED LEAF productions, collapsed into encounters. Three filters,
// each from his text:
//   assistance_level === 'none'  — "cleared unaided". A recovered miss banks
//                                  'operational' (drill machine, ruling 7) and
//                                  must not buy promotion.
//   outcome is not a failure     — "correctness-gated".
//   level is leaf                — a movement or session recitation must never
//                                  count toward a LEAF's promotion. This is the
//                                  stated reason migration 094 exists: without the
//                                  grain column a movement rep inflates the
//                                  retention of every leaf inside it. A NULL level
//                                  is legacy and reads as leaf (094's convention).
//
// [#345 FORK 1 — UNRULED] is the grouping key only. Everything above is Scott's.
// -----------------------------------------------------------------------------
function isFailureOutcome(outcome) {
  return outcome === 'fail' || outcome === 'failed' || outcome === 'incorrect';
}

function dayKeyOf(ts) {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? String(ts) : d.toISOString().slice(0, 10);
}

function unaidedEncounters(reps, config = DEFAULT_ESCALATION_CONFIG) {
  const list = Array.isArray(reps) ? reps : [];
  const clean = list.filter((r) => r
    && r.assistance_level === 'none'
    && !isFailureOutcome(r.outcome)
    && (r.level == null || r.level === LEVEL.LEAF));

  const seen = new Map();
  for (const r of clean) {
    const key = config.separateEncounter === 'session'
      ? String(r.drill_session_id)
      : `${r.drill_session_id}::${dayKeyOf(r.created_at)}`;
    if (!seen.has(key)) seen.set(key, r);
  }
  return [...seen.values()];
}

// A leaf is CHUNK-READY once it has cleared unaided on N separate encounters.
function isChunkReady(reps, config = DEFAULT_ESCALATION_CONFIG) {
  return unaidedEncounters(reps, config).length >= config.encountersToChunkReady;
}

// -----------------------------------------------------------------------------
// openMovements — "a movement rung opens when ALL its leaves are chunk-ready"
// (Scott, Ruling 2). ALL, not any and not most: a movement produced against a leaf
// the learner has not earned is the #124 generation-to-exposure inversion at chunk
// grain — drilling them cold on material they never built.
//
// NOTE what this function does NOT do: it does not consider whether a leaf has
// since FADED. Scott's de-certification is derived and silent, but what a fade
// does to a span already reached is #345 fork 2 and is not built.
// -----------------------------------------------------------------------------
function openMovements(ladder, repsByLeafId = {}, config = DEFAULT_ESCALATION_CONFIG) {
  return (ladder || []).filter((unit) => unit.leaves.length > 0
    && unit.leaves.every((leaf) => isChunkReady(repsByLeafId[leaf.id] || [], config)));
}

// -----------------------------------------------------------------------------
// currentSpan — how far the cumulative rung has accreted, DERIVED from the ledger.
//
// Scott, Ruling 1: accrete 1-2, then 1-3, … "NOT a single 0-to-all-6 jump."
// Ruling 2: a step advances on ONE clean unaided recitation of the current span.
//
// Returns the span END the learner is due to attempt next. The first cumulative
// rung is 1-2, so an empty ledger returns 2 — a 1-1 span is the movement rung
// under another name and is never offered (spec AC13).
//
// Nothing is stored: the span is read off the session-grain reps, in keeping with
// Scott's derived-not-stored rule for everything above leaf grain.
// -----------------------------------------------------------------------------
function currentSpan(sessionReps, config = DEFAULT_ESCALATION_CONFIG) {  // eslint-disable-line no-unused-vars
  const clean = (Array.isArray(sessionReps) ? sessionReps : []).filter((r) => r
    && r.level === LEVEL.SESSION
    && r.assistance_level === 'none'
    && !isFailureOutcome(r.outcome)
    && Number.isFinite(Number(r.span_end)));
  if (!clean.length) return 2;
  const best = Math.max(...clean.map((r) => Number(r.span_end)));
  return best + 1;
}

// -----------------------------------------------------------------------------
// nextRung — the ONE rung offered now. Climbs in order and never skips.
//
//   1. any movement not yet cleanly produced, whose leaves are all chunk-ready
//   2. the cumulative span, once every movement in it has been produced
//   3. otherwise the LEAF rung — the existing drill, unchanged
//
// Checking the movement rung BEFORE the cumulative one is the ladder's whole
// shape: the cumulative rung tests order and association over movements the
// learner has already assembled, so offering it first would test an association
// that was never built.
//
// NO DEMOTION LIVES HERE. Scott's two failure modes (#345 forks 2-4) are not built;
// this function only ever climbs.
// -----------------------------------------------------------------------------
function nextRung(ladder, state = {}, config = DEFAULT_ESCALATION_CONFIG) {
  const units = ladder || [];
  const {
    repsByLeafId = {}, sessionReps = [], movementReps = [], sessionLabel = null,
  } = state;

  const open = openMovements(units, repsByLeafId, config);
  const producedTrunkIds = new Set(
    movementReps
      .filter((r) => r && r.level === LEVEL.MOVEMENT && r.assistance_level === 'none'
        && !isFailureOutcome(r.outcome))
      .map((r) => r.node_id),
  );

  const nextMovement = open.find((u) => !producedTrunkIds.has(u.id));
  if (nextMovement) {
    return { level: LEVEL.MOVEMENT, units: [nextMovement], cue: renderRungCue({ level: LEVEL.MOVEMENT, units: [nextMovement] }) };
  }

  // The cumulative rung needs at least TWO movements to exist at all — a 1-1 span
  // is the movement rung wearing a different name (spec AC13).
  if (units.length >= 2 && open.length === units.length) {
    const spanEnd = Math.min(currentSpan(sessionReps, config), units.length);
    const span = units.slice(0, spanEnd);
    return {
      level: LEVEL.SESSION,
      units: span,
      spanEnd,
      sessionLabel,
      cue: renderRungCue({ level: LEVEL.SESSION, units: span, sessionLabel }),
    };
  }

  return { level: LEVEL.LEAF, units: [], cue: '' };
}

// =====================================================================
// runEscalatedTurn — THE WRAPPER (Taylor ruled option B, 2026-09-01).
// =====================================================================
// The chunk rungs are handled HERE, and the leaf rung is delegated to
// fluency-drill-machine.step() completely untouched.
//
// WHY NOT WIDEN step() INSTEAD: step()'s purity is the mechanism that makes a
// resent turn reproduce the same rep, so the caller can collapse it onto the row
// it already wrote (#271). Widening its signature to carry the ladder and the rep
// ledger would put the ladder inside that guarantee — and a regression there is
// silent, showing up as double-banked productions inflating retention rather than
// as a crash. This direction also keeps the dependency one-way: the drill machine
// does not know the ladder exists, so there is no require cycle.
//
// CHUNK STATE rides in the SAME persisted blob under its own `chunk` key, which
// fluency-drill-machine.hydrate() neither reads nor preserves — so the wrapper
// hydrates and re-attaches it itself. A corrupted blob restarts the chunk turn
// rather than erroring, matching the machine's own posture.
//
// A CHUNK RUNG IS ONLY OFFERED WHEN THE LEAF MACHINE IS IDLE OR DONE. Offering one
// while a leaf cue is outstanding would drop the question the learner is currently
// answering, and their next message would be graded against the wrong thing.
//
// THERE IS STILL NO DEMOTION. A failed movement or span logs its rep and says what
// came apart; nothing is demoted, because what a demotion DOES is #345 forks 2-4
// and is Scott's to rule. Read escalationOpenForks() before extending this.

function hydrateChunk(raw) {
  const c = (raw && typeof raw === 'object') ? raw.chunk : null;
  if (!c || typeof c !== 'object') return { asked: null, turn: 0 };
  return {
    asked: (c.asked && typeof c.asked === 'object') ? c.asked : null,
    turn: Number.isInteger(c.turn) ? c.turn : 0,
  };
}

// The rep a chunk production banks. `turn` is the ENTRY turn, exactly as the leaf
// machine does it: the same key that lets a resent turn collapse onto its row
// instead of banking the production twice. Migration 094's second partial index
// covers the node-less session case, which 084's index cannot see.
function chunkRep({
  level, nodeId, scopeId, spanEnd, pass, turn,
}) {
  return {
    type: 'rep',
    nodeId: nodeId || null,
    scopeId: scopeId || null,
    level,
    spanEnd: spanEnd || null,
    outcome: pass ? 'pass' : 'fail',
    // A chunk production is unaided by construction — there is no reveal-and-retry
    // path above leaf grain yet, so every rep here is a cold pull.
    assistanceLevel: pass ? 'none' : 'conceptual',
    turn,
  };
}

function runEscalatedTurn(prior, learnerText, ctx = {}) {
  const {
    queue = [], ladder = [], repsByLeafId = {}, sessionReps = [], movementReps = [],
    sessionLabel = null, scopeId = null, config = DEFAULT_ESCALATION_CONFIG,
  } = ctx;

  const chunk = hydrateChunk(prior);
  const leafState = hydrate(prior);

  // ---- a chunk cue is outstanding: this turn is the answer to it. -----------
  if (chunk.asked) {
    return gradeChunkTurn(prior, learnerText, chunk, {
      ladder, scopeId, leafState,
    });
  }

  // ---- mid-leaf-ask: the leaf machine owns this turn, untouched. ------------
  const leafIdle = leafState.state === 'idle' || leafState.state === 'done';
  if (!leafIdle) {
    const r = step(prior, learnerText, queue);
    return { ...r, state: { ...r.state, chunk }, rung: { level: LEVEL.LEAF } };
  }

  const rung = nextRung(ladder, {
    repsByLeafId, sessionReps, movementReps, sessionLabel,
  }, config);

  if (rung.level === LEVEL.LEAF) {
    const r = step(prior, learnerText, queue);
    return { ...r, state: { ...r.state, chunk }, rung };
  }

  // ---- ASK the chunk cue. Ends the turn: no grading rides along. ------------
  return {
    state: {
      ...leafState,
      chunk: {
        turn: chunk.turn,
        asked: {
          level: rung.level,
          unitKeys: rung.units.map((u) => u.nodeKey),
          spanEnd: rung.spanEnd || null,
        },
      },
    },
    emissions: [{ kind: 'say', text: rung.cue }],
    effects: [],
    rung,
  };
}

function gradeChunkTurn(prior, learnerText, chunk, { ladder, scopeId, leafState }) {
  const { level, unitKeys, spanEnd } = chunk.asked;
  const units = unitKeys
    .map((k) => ladder.find((u) => u.nodeKey === k))
    .filter(Boolean);

  const cleared = {
    ...leafState,
    chunk: { turn: chunk.turn + 1, asked: null },
  };

  // A ladder that changed under the learner (scope edited, a leaf ignored) cannot
  // be graded against — re-ask rather than grade against a stale target.
  if (units.length !== unitKeys.length) {
    return {
      state: cleared,
      emissions: [{ kind: 'say', text: 'Let us take that one again.' }],
      effects: [],
      rung: { level },
    };
  }

  // NO PENALTY for a not-yet (Scott's rider, carried up from the leaf rung). The
  // grader flags it; nothing is banked in either direction.
  const verdict = level === LEVEL.SESSION
    ? gradeSequence(learnerText, units)
    : gradeSlots(learnerText, units[0].leaves);

  if (verdict.nonAttempt) {
    return {
      state: cleared,
      emissions: [{ kind: 'say', text: 'No problem — that one comes back around.' }],
      effects: [],
      rung: { level },
    };
  }

  const effects = [chunkRep({
    level,
    nodeId: level === LEVEL.MOVEMENT ? units[0].id : null,
    scopeId,
    spanEnd: level === LEVEL.SESSION ? spanEnd : null,
    pass: verdict.pass,
    turn: chunk.turn,
  })];

  const emissions = [];
  if (verdict.pass) {
    emissions.push({
      kind: 'say',
      text: level === LEVEL.SESSION
        // Scott, Ruling 6: the whole-session production is the CLOSE, in capacity
        // language — never a grade, never "permanently mastered."
        ? 'That is the whole thing, in order. Watch how much of it fired at once.'
        : 'Clean — the whole movement, in one pull.',
    });
  } else if (verdict.failureMode === 'order') {
    // The association is the weak thing, not the leaves. What to DO about that is
    // #345 fork 4 and is not built, so this SAYS it and demotes nothing.
    emissions.push({ kind: 'say', text: 'Every piece was there, but the order came apart. That link is the thing to work.' });
  } else {
    const weak = verdict.slots.filter((s) => !s.pass).map((s) => s.nodeKey);
    emissions.push({
      kind: 'say',
      text: weak.length
        ? `Close — these came up short: ${weak.join(', ')}.`
        : 'Not quite yet.',
    });
  }

  return {
    state: cleared, emissions, effects, rung: { level }, verdict,
  };
}

module.exports = {
  LEVEL,
  DEFAULT_ESCALATION_CONFIG,
  escalationEnabled,
  escalationOpenForks,
  buildLadder,
  unitNumberOf,
  renderRungCue,
  unaidedEncounters,
  isChunkReady,
  openMovements,
  currentSpan,
  nextRung,
  runEscalatedTurn,
  hydrateChunk,
};
