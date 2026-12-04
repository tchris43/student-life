'use strict';

// =====================================================================
// project-session-context.js — what Agent 3 gets instead of an Agent-2 brief
// =====================================================================
// #305. On the project track there is no Agent 1 and no Agent 2, so nothing
// authors a per-session brief. Agent 3 reads the master gameplan directly. This
// module assembles exactly what Scott listed as that input:
//
//   committed spine · curriculum[session_index] · mastery_archetype ·
//   the referenced decomposition · this session's episode ·
//   the cross-session record (owned principles, learner style, prior summaries)
//
// PURE. No db, no network — the caller loads, this shapes. That keeps the payload
// contract unit-testable without a database, which matters because a wrong
// payload is invisible: Agent 3 would open a perfectly fluent session about
// slightly the wrong material.
//
// TRANSPORT (Taylor ruled 2026-08-20): SYSTEM CONTEXT, not a synthetic first user
// message. A fake learner turn would land in the stored transcript, and the same
// transcripts feed A4's scoring and Scott's consent-filtered research views —
// a synthetic turn at position one distorts both. Prompt caching is a secondary win.
//
// AUDIT: the decomposition is FILTERED to this session's units rather than passed
// whole. A full decomposition on a large project is most of the gameplan, and
// Agent 3 does not need the units it is not teaching — it needs the ones it is,
// plus what they depend on. Passing everything is the "safe" default that quietly
// costs a large prompt on every turn of every session.

// ---------------------------------------------------------------------
// buildProjectSessionContext({ master, sessionIndex, episode, crossSession })
//   -> { context, warnings }
// ---------------------------------------------------------------------
// `context` is the object Agent 3 receives. `warnings` names anything the caller
// should log — assembling never fails, because a partial context still runs a
// session and refusing to open one is worse.
function buildProjectSessionContext({
  master, sessionIndex, episode, crossSession,
} = {}) {
  const warnings = [];
  const m = master && typeof master === 'object' ? master : {};

  if (!master) warnings.push('no master gameplan — Agent 3 will open nearly blind');

  const curriculum = Array.isArray(m.curriculum) ? m.curriculum : [];
  const entry = curriculum.find((c) => c && c.session_index === sessionIndex) || null;
  if (!entry) {
    warnings.push(`no curriculum entry for session_index ${sessionIndex}`);
  }

  const unitIds = new Set(entry && Array.isArray(entry.units) ? entry.units : []);

  // This session's units, plus everything they depend on — a learner meets a
  // dependency's LABEL when Agent 3 refers back to it, so dropping dependencies
  // would leave Agent 3 unable to name what it is building on.
  const decomposition = Array.isArray(m.decomposition) ? m.decomposition : [];
  const relevant = [];
  const seen = new Set();
  const want = new Set(unitIds);
  // One expansion pass per unit, following depends_on transitively. Bounded by
  // the decomposition's size, so no cycle can hang it.
  for (let guard = 0; guard < decomposition.length + 1 && want.size > 0; guard += 1) {
    const nextWant = new Set();
    for (const node of decomposition) {
      if (!node || !want.has(node.unit_id) || seen.has(node.unit_id)) continue;
      seen.add(node.unit_id);
      relevant.push(node);
      for (const dep of Array.isArray(node.depends_on) ? node.depends_on : []) {
        if (!seen.has(dep)) nextWant.add(dep);
      }
    }
    want.clear();
    for (const d of nextWant) want.add(d);
  }

  if (unitIds.size > 0 && relevant.length === 0) {
    warnings.push('curriculum names units that appear nowhere in the decomposition');
  }

  // #332 — ONE BET PER SESSION. Taylor ruled 2026-08-26.
  //
  // Scott: "One tension per SESSION, not per principle... if the episode carried
  // every node's tension, A3 would open a bet at each principle and the settle
  // beat would multiply." The episode does carry only one — but `relevant` above
  // is this session's units PLUS every transitive dependency, which means units
  // from PRIOR sessions, each with its own minted tension. So the multiply case
  // arrives through the decomposition even though the episode is clean.
  //
  // WHY IT IS FILTERED HERE AND NOT LEFT TO THE PROMPT. Scott's A3 prompt does
  // say "fire it once at open, never re-take a bet at Bridge Forward" — but a
  // rule the model can violate silently, on a surface where the failure looks
  // like a normal session, is exactly the shape #332 exists to close. Stripping
  // it makes the failure structurally impossible instead of prompt-dependent.
  //
  // FIRST = THE CURRICULUM'S FIRST, not the decomposition's. `relevant` is built
  // in decomposition order, so its [0] is whichever of the session's units the
  // Decomposer happened to emit earliest — which need not be the one the
  // Architect selected off `units_this_session` (that reads curriculum order).
  // Reading a different "first" on the two sides is a silent disagreement about
  // which bet the session is on.
  //
  // COPY, NEVER DELETE IN PLACE. The master object is loaded once per session and
  // handed to several assemblers; `delete node.tension` would empty the field for
  // every later reader in the same process, including the Architect's own payload.
  const firstUnitId = entry && Array.isArray(entry.units) ? entry.units[0] : undefined;
  const decompositionForA3 = relevant.map((node) => {
    if (!node.tension || node.unit_id === firstUnitId) return node;
    const { tension: _tension, ...rest } = node;   // omit-by-destructure; the copy is the point
    return rest;
  });

  if (!episode) {
    // NOT an error here. Scott ruled (#308 q1) that a missing episode blocks the
    // session; lib/episode-gate.js enforces that before the session opens, so a
    // missing episode here means a session that was already under way before the
    // gate existed. This module just reports it.
    warnings.push('no episode authored for this session');
  }

  const cs = crossSession && typeof crossSession === 'object' ? crossSession : {};

  const context = {
    session_index: sessionIndex,
    spine: m.spine,
    mastery_archetype: m.mastery_archetype,
    scope: m.scope,
    standard_of_mastery: m.standard_of_mastery,
    session_length_target_minutes: m.session_length_target_minutes,
    curriculum_this_session: entry,
    decomposition: decompositionForA3,   // #332 — tension survives on the session's first unit only
    episode: episode || null,
    cross_session_record: {
      owned_principles: Array.isArray(cs.ownedPrinciples) ? cs.ownedPrinciples : [],
      learner_style: Array.isArray(cs.learnerStyle) ? cs.learnerStyle : [],
      prior_session_summaries: Array.isArray(cs.priorSummaries) ? cs.priorSummaries : [],
      gaps_from_previous: Array.isArray(cs.gaps) ? cs.gaps : [],
    },
  };

  // Drop keys the master simply does not carry, so the payload never shows Agent 3
  // a field spelled `undefined` and invite it to reason about the absence.
  for (const k of Object.keys(context)) {
    if (context[k] === undefined) delete context[k];
  }

  return { context, warnings };
}

// ---------------------------------------------------------------------
// buildProjectA3SystemPrompt(basePrompt, context) -> string
// ---------------------------------------------------------------------
// Mirrors three-agent.js buildA3SystemPrompt's sentinel style deliberately: the
// standalone track wraps the session gameplan in --- GAMEPLAN --- markers, and
// Agent 3's prompt is written against that convention. Different sentinel name
// because the CONTENTS differ — this is the project context, not a per-session
// gameplan, and Scott's project-mode prompt reads it as such.
function buildProjectA3SystemPrompt(basePrompt, context) {
  const payload = JSON.stringify(context ?? {}, null, 2);
  return `${basePrompt}\n\n--- PROJECT SESSION CONTEXT ---\n${payload}\n--- END OF PROJECT SESSION CONTEXT ---`;
}

module.exports = { buildProjectSessionContext, buildProjectA3SystemPrompt };
