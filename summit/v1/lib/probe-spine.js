// probe-spine.js — the SESSION SPINE: what the stepper rail on the probe screen
// is allowed to know. Pure functions, no DOM, no fetch, no DB.
//
// IN ONE LINE: turn the decomposition + the probe counter into an ordered concept
// list, a current concept, and a progress figure — without letting any part of the
// answer key out of the building.
//
// WHY THIS EXISTS (2026-08-20, spec notes/specs/probe_session_redesign_spec.md).
// The session screen's only sense of length was public/probe-progress.js, which
// parses an "area 3 of 6" counter out of the Prober's own prose. That counter
// depends on a prompt edit (shared-todo #220) that never landed, so the parser has
// hit its null path on every real turn and the learner has never seen a progress
// bar at all. The runtime already knows where the learner is:
//
//   principle_hierarchy (probe_materials.probe_payload)  -> the concepts, in order
//   sessions.probe_state (migration 076)                 -> the current one + count
//
// Reading the runtime's own state beats parsing what the model happened to type.
// probe-progress.js is retired once this is wired.
//
// ── THE PRIVACY LINE (the reason this is its own module) ───────────────
// probe_payload IS THE ANSWER KEY. It carries seed answers, rubrics, and
// bridge_value — a hand-over premise so sensitive that sealProberPayload strips it
// from some of the Prober's OWN modes (lib/probe-v2.js). This module's output goes
// to a BROWSER.
//
// So the mapper is an ALLOWLIST — it names the two fields it wants and drops
// everything else — not a denylist that filters known-bad fields out. A denylist
// leaks by default the day the Decomposer schema grows a field, and nothing fails
// loudly when it does. AUDIT: if you ever change `pickConcept` to spread the
// source object, you have inverted that and the bridge_value test is what should
// stop you.
//
// ── THE SLOT MATH ─────────────────────────────────────────────────────
// Progress counts slots RETIRED, not questions asked. Every concept holds CAP
// question slots (the runtime cap the Prober is held to — buildScanStateLine in
// lib/probe-v2.js states "The cap is TWO"). A CLOSED concept retires all CAP of
// them however few it actually spent; an OPEN one retires only what it has spent.
//
// The consequence is the point: a learner who closes a concept in one question
// jumps two slots for one answer, so the bar moves FASTER for someone who is
// solid, and still lands on exactly 100%. The obvious alternative — asked over
// total-possible — was rejected because a strong learner would top out near 50%,
// i.e. the bar would read as a penalty for being right (Taylor, 2026-08-20).
//
// The transfer problem holds one final slot so the bar cannot read 100% while a
// step remains.
//
// ── WHAT THE DENOMINATOR IS (and what it is NOT) ──────────────────────
// A Gap-Finder does NOT probe the whole decomposition. It scans
// `gapfinder_target_areas` concepts — derived from the longest dependency chain and
// clamped 3..8 (deriveGapfinderTargetAreas, lib/probe-v2.js). Live materials on
// 2026-08-20: "Interview Prep" 31 concepts / 5 scanned, "AI building" 24 / 8,
// "Maze" 11 / 5.
//
// Counting against the hierarchy therefore made the rail read "1 of 31" for an
// entire session and left the bar near 16% at the end. It counts against the SCAN.
//
// Which concepts the scan picks is not knowable up front — the Prober declares each
// one as it arrives — so the rail NAMES the ones visited, in visit order, and shows
// the rest of the scan as unnamed placeholders. Listing all 31 greyed out was the
// alternative; it makes a finished 5-concept session look 84% undone.

'use strict';

// The Prober's per-principle question cap. Mirrors buildScanStateLine's "The cap
// is TWO" — pinned by a test, because if the runtime cap moves and this does not,
// the bar silently misreports every session.
const CAP = 2;

// The transfer problem is one slot at the end of the denominator.
const TRANSFER_SLOTS = 1;

// pickConcept — THE ALLOWLIST. Two fields, named explicitly. Returns null for
// anything that isn't a usable concept, so a half-formed hierarchy row is dropped
// rather than rendered as a blank step in the rail.
function pickConcept(p) {
  if (!p || typeof p !== 'object') return null;
  if (typeof p.id !== 'string' || !p.id.trim()) return null;
  if (typeof p.label !== 'string' || !p.label.trim()) return null;
  return { id: p.id, label: p.label };
}

function conceptsFrom(payload) {
  const raw = payload && Array.isArray(payload.principle_hierarchy)
    ? payload.principle_hierarchy
    : [];
  return raw.map(pickConcept).filter(Boolean);
}

// mergeSeen — accumulate the ids the scan has actually visited.
//
// WHY: sessions.probe_state holds ONE principle, not a history — migration 076
// says so deliberately ("a per-principle history would be storing something
// nothing reads"). The rail is now the thing that reads it. Taylor ruled 2026-08-20
// for recording visits over inferring them from list position: the Prober declares
// whichever principle_id it likes, in any order, so position would put a green
// check on a concept nobody probed.
//
// FAIL-SOFT in the direction that PRESERVES history. An empty validIds means the
// payload was unreadable this turn, so the visit cannot be checked — it is recorded
// anyway rather than dropped. That is safe because shapeSessionSpine filters `seen`
// against the known ids at READ time: an id that turns out to be bogus is inert,
// while a dropped one is a checkmark gone for the rest of the session.
function mergeSeen(prevState, declaredId, validIds) {
  const prior = (prevState && Array.isArray(prevState.seen))
    ? prevState.seen.filter((id) => typeof id === 'string')
    : [];
  if (typeof declaredId !== 'string' || !declaredId) return prior;
  if (Array.isArray(validIds) && validIds.length > 0 && !validIds.includes(declaredId)) {
    return prior;                       // an id the decomposition doesn't know
  }
  if (prior.includes(declaredId)) return prior;
  return prior.concat([declaredId]);
}

// mergeClosedIn — bank how many questions a concept took, at the moment the scan
// leaves it.
//
// WHY IT HAS TO HAPPEN HERE: probe_state tracks `probes` for the LIVE concept only.
// Once the scan moves on, that number is overwritten and the count for the concept
// just finished is gone. So it is captured on the transition, when prev still holds
// both the outgoing id and its final count — the rail's "Closed in 1" label is not
// reconstructable afterwards.
//
// NEVER OVERWRITES. A learner can be brought back to a concept; relabelling it with
// the revisit's count would erase the fact that they closed it in one the first time.
function mergeClosedIn(prevState, declaredId) {
  const prior = (prevState && prevState.closedIn && typeof prevState.closedIn === 'object')
    ? { ...prevState.closedIn }
    : {};
  if (!prevState || typeof prevState.principle_id !== 'string') return prior;
  if (typeof declaredId !== 'string' || !declaredId) return prior;   // same concept
  if (declaredId === prevState.principle_id) return prior;           // same concept
  const spent = Number(prevState.probes);
  if (!Number.isFinite(spent) || spent < 1) return prior;
  if (prevState.principle_id in prior) return prior;                 // already banked
  prior[prevState.principle_id] = Math.min(Math.floor(spent), CAP);
  return prior;
}

// shapeSessionSpine — { payload, probeState, onTransfer } -> the rail's whole view.
//
// Returns:
//   concepts    [{id, label}]  in DECOMPOSITION order, never visit order
//   currentId   string|null    null when nothing is picked yet, or the picked id
//                              is not in the decomposition (never guessed)
//   closedIds   string[]       visited, minus the current one
//   closedCount number
//   probes      number         questions spent on the current concept
//   cap         number
//   progress    {retired,total,pct} | null   null when there is nothing to measure
function shapeSessionSpine({ payload, probeState, onTransfer = false, scanTarget = null } = {}) {
  const all = conceptsFrom(payload);
  const known = new Set(all.map((c) => c.id));
  const labelOf = new Map(all.map((c) => [c.id, c.label]));

  const state = (probeState && typeof probeState === 'object') ? probeState : {};

  // An unknown current id is dropped rather than shown: the rail would otherwise
  // mark a concept the learner is not on, and a wrong "you are here" is worse than
  // no "you are here".
  const declared = typeof state.principle_id === 'string' ? state.principle_id : null;
  const currentId = declared && known.has(declared) ? declared : null;

  const seen = Array.isArray(state.seen) ? state.seen.filter((id) => known.has(id)) : [];
  const closedIds = seen.filter((id) => id !== currentId);

  // How many concepts this probe will actually visit. A target at or above the
  // hierarchy size means the scan covers everything, so the rail can just list it.
  const rawTarget = Number(scanTarget);
  const target = (Number.isFinite(rawTarget) && rawTarget >= 1)
    ? Math.min(Math.floor(rawTarget), all.length || Math.floor(rawTarget))
    : null;
  const partial = target !== null && target < all.length;

  // NAMED steps: in a partial scan only what has actually been reached, in VISIT
  // order — hierarchy order would show concepts 1..5 of 31, which are usually not
  // the five the Prober chose. A full scan keeps decomposition order.
  const visitOrder = [];
  for (const id of seen) if (!visitOrder.includes(id)) visitOrder.push(id);
  if (currentId && !visitOrder.includes(currentId)) visitOrder.push(currentId);
  const concepts = partial
    ? visitOrder.map((id) => ({ id, label: labelOf.get(id) }))
    : all;
  // The rest of the scan, as a count. Never a name — the Prober has not chosen
  // them yet and inventing one would be a lie about what is coming.
  const remaining = partial ? Math.max(0, target - concepts.length) : 0;

  // Questions spent on the CURRENT concept. Clamped: a scan that blew past the cap
  // is a prompt bug, not extra progress, and must not overflow the bar.
  const rawProbes = Number(state.probes);
  const probes = Number.isFinite(rawProbes) && rawProbes > 0 ? Math.floor(rawProbes) : 0;
  const spentOnCurrent = currentId ? Math.min(probes, CAP) : 0;

  // How many questions each CLOSED concept took — the rail's "Closed in 1" label.
  // Filtered to concepts that are actually closed, and clamped, so a stale or
  // over-cap entry cannot print a count next to a concept still in progress.
  const bank = (state.closedIn && typeof state.closedIn === 'object') ? state.closedIn : {};
  const closedIn = {};
  for (const id of closedIds) {
    const n = Number(bank[id]);
    if (Number.isFinite(n) && n >= 1) closedIn[id] = Math.min(Math.floor(n), CAP);
  }

  if (all.length === 0) {
    return {
      concepts: [], currentId: null, closedIds: [], closedCount: 0, closedIn: {},
      probes: 0, cap: CAP, scanTarget: target, remaining: 0, progress: null,
    };
  }

  // The denominator is the SCAN, not the material.
  const steps = target !== null ? target : all.length;
  const total = steps * CAP + TRANSFER_SLOTS;
  const retired = Math.min(
    total,
    closedIds.length * CAP + spentOnCurrent + (onTransfer ? TRANSFER_SLOTS : 0),
  );

  return {
    concepts,
    currentId,
    closedIds,
    closedCount: closedIds.length,
    closedIn,
    probes: spentOnCurrent,
    cap: CAP,
    scanTarget: target,
    remaining,
    progress: { retired, total, pct: Math.min(100, Math.round((retired / total) * 100)) },
  };
}

module.exports = { shapeSessionSpine, mergeSeen, mergeClosedIn, pickConcept, CAP, TRANSFER_SLOTS };

// ── The endpoint handler ──────────────────────────────────────────────
// GET /api/probe/v2/:sessionId/spine — the rail's read.
//
// Mirrors handleProbeV2TranscriptRead (lib/probe-v2.js) exactly: 401 unauthed,
// 400 on a malformed id, and 404 — never 403 — for a session that isn't yours, so
// the response cannot be used to probe which session ids exist.
//
// FAIL-SOFT THROUGHOUT. The rail is orientation, never a precondition for
// answering a question: every read below degrades to an empty spine rather than an
// error, because a 500 here would break a session screen that is otherwise fine.
// AUDIT: that is also the risk — a permanently failing getProbePayload shows every
// learner an empty rail with no signal anywhere but the console.
//
// deps: { isValidSessionId, getSessionMeta, getProbePayload, getProbeState,
//         getProbeTransfer? }
async function handleProbeV2Spine(req, res, deps) {
  const { isValidSessionId, getSessionMeta, getProbePayload, getProbeState, getProbeTransfer } = deps;

  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });

  const sessionId = req.params && req.params.sessionId;
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }

  const meta = await getSessionMeta(sessionId);
  if (!meta || meta.userId !== req.user_id) {
    return res.status(404).json({ error: 'session_not_found' });
  }

  const EMPTY = { concepts: [], currentId: null, closedIds: [], closedCount: 0, closedIn: {}, probes: 0, cap: CAP, scanTarget: null, remaining: 0, progress: null };
  if (!meta.materialId) return res.status(200).json(EMPTY);

  let payload = null;
  let scanTarget = null;
  try {
    const row = await getProbePayload(meta.materialId);
    payload = row && row.payload ? row.payload : null;
    // probe_config.gapfinder_target_areas — how many concepts this probe scans.
    // Absent on older materials (it is derived at session-create); null then means
    // "no opinion", and the rail falls back to the hierarchy rather than inventing
    // a floor. Same null-is-load-bearing rule as deriveGapfinderTargetAreas.
    const cfg = row && row.config;
    const t = cfg && Number(cfg.gapfinder_target_areas);
    if (Number.isFinite(t) && t >= 1) scanTarget = t;
  } catch (err) {
    console.error(`[probe-spine] payload read failed ${sessionId}: ${err && err.message}`);
    return res.status(200).json(EMPTY);
  }

  let probeState = null;
  try { probeState = await getProbeState(sessionId); } catch (_) { probeState = null; }

  // On the transfer step once a problem is posed and not yet answered — the same
  // condition poseTransfer uses to decide whether to re-show it (makePoseTransfer,
  // server.js). Optional dep: without it the bar simply never claims the last slot.
  let onTransfer = false;
  if (typeof getProbeTransfer === 'function') {
    try {
      const t = await getProbeTransfer(sessionId);
      onTransfer = !!(t && t.problem && !t.learner_answer);
    } catch (_) { onTransfer = false; }
  }

  return res.status(200).json(shapeSessionSpine({ payload, probeState, onTransfer, scanTarget }));
}

module.exports.handleProbeV2Spine = handleProbeV2Spine;
