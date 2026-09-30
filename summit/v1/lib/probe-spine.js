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

// HOW LONG A SCAN USUALLY RUNS — an expectation, never a denominator.
//
// The second live walk (2026-08-20) surfaced the complaint the rail could not answer:
// "surely there is a way to give the user a sense of when they'll be done." There is
// no fraction to show — the Prober decides turn by turn when it has the picture, and
// gapfinder_target_areas does not bind it. But there IS a distribution, and a learner
// asking how much longer deserves a real answer rather than a column of grey dots.
//
// Measured 2026-08-20 over the 43 sessions that had been scored at that point:
//
//   select jsonb_array_length(probe_principle_gaps) from sessions
//   where probe_principle_gaps is not null;
//   -> median 8, p25 7, p75 10, range 4-28
//
// The middle half. RECOMPUTE THIS as the sample grows — it is a stated fact about
// real sessions, and a stale one quietly becomes a false claim. Deliberately a
// constant rather than a live query: this is read on every rail refresh, and an
// aggregate over the sessions table per turn is not worth a percentile that moves
// a fraction of a concept per month.
const TYPICAL_SCAN = { low: 7, high: 10, measuredOn: '2026-08-20', sampleSize: 43 };

// ── conceptName — THE LABEL IS NOT A NAME (2026-08-26) ────────────────
// `principle_hierarchy[].label` is GROUND TRUTH, not a heading. agent_decomposer.md
// tells the Decomposer everything it produces is "confidential ground truth — never
// shown to a learner" and to "be fully explicit: state the correct answer and the
// reasoning plainly", and it obeys:
//
//   P7  "Memoized Fibonacci runtime: O(n) time because each of the O(n) distinct
//        subproblems is computed exactly once"
//   P11 "Triple Step recurrence: ways(n) = ways(n-1) + ways(n-2) + ways(n-3), with
//        base cases ways(0)=1, ways(1)=1, ways(2)=2"
//
// The session redesign spec asked for "concept names, in order" and pointed at this
// field, so the rail and the "Now:" heading printed the answer to the learner before
// the question was asked. The 2026-08-26 walk caught it live. That does not degrade
// the diagnostic — it invalidates it, along with every score from a scan that did it.
//
// So the name is DERIVED here, at the allowlist, and only the name crosses the wire.
// Deterministic on purpose: a model call to shorten a label would put an LLM on the
// rail's hot path to solve a string problem.
//
// AUDIT: the rule cannot tell a short NAME from a short CLAIM. "Total revenue = P × Q"
// is six words and is still the answer. Measured over the 373 published labels this
// leaves a handful; the complete fix is a Decomposer `name` field (a prompt edit, so
// it follows the four-step process). Do not read this as closing the leak — see the
// honest-floor section of notes/specs/probe_session_redesign_spec.md.
const NAME_MAX_WORDS = 6;

// Separators the Decomposer actually uses to hang an explanation off a name. The
// hyphen is matched ONLY when spaced — "Half-and-half" and "Top-down" are names,
// " - Qd minus Qs" is an explanation. The comma is in: it fronts a gloss far more
// often than it appears inside a real name, and cutting early only ever SHORTENS.
const NAME_SEPARATORS = /\s+[-—–]\s+|[:;,]/;

// Notation is a claim in six words or fewer. "Total revenue = P × Q" and
// "Cost = O(n log n)" pass a word count and ARE the answer, so a head carrying a
// relational operator is suppressed rather than shown.
const CLAIM_NOTATION = /[=<>≤≥≈≠]/;

function conceptName(label) {
  if (typeof label !== 'string') return '';
  // Everything after the first separator is the explanation. Cut it.
  let head = label.split(NAME_SEPARATORS)[0];
  // Parenthetical glosses, ALL of them, innermost-out. Anchoring to the end (the
  // first version of this) missed "Runtime (O(n))" entirely — the outer group
  // cannot match because [^)] stops at the inner ")" — and shipped the gloss.
  let prev;
  do { prev = head; head = head.replace(/\s*\([^()]*\)\s*/g, ' '); } while (head !== prev);
  head = head.replace(/[\s.,]+$/, '').trim();
  if (!head) return '';
  // A paren still standing means the strip could not balance it — an unmatched
  // fragment like "Recursion tree (n calls". Fail to no-name, never to a fragment.
  if (/[()]/.test(head)) return '';
  if (CLAIM_NOTATION.test(head)) return '';
  // Still a sentence? Then there is no name in here. '' means the caller shows a
  // positional "Area N" and draws no heading — never a truncated half-answer, which
  // would be worse than saying nothing.
  if (head.split(/\s+/).length > NAME_MAX_WORDS) return '';
  return head;
}

// pickConcept — THE ALLOWLIST. Two fields, named explicitly. Returns null for
// anything that isn't a usable concept, so a half-formed hierarchy row is dropped
// rather than rendered as a blank step in the rail.
//
// `label` on the way OUT is the derived short name, never the raw assertion — see
// conceptName above. A raw label is still REQUIRED on the way in: a hierarchy row
// with no label is malformed and gets dropped, exactly as before.
function pickConcept(p) {
  if (!p || typeof p !== 'object') return null;
  if (typeof p.id !== 'string' || !p.id.trim()) return null;
  if (typeof p.label !== 'string' || !p.label.trim()) return null;
  return { id: p.id, label: conceptName(p.label) };
}

// hierarchyRows — the payload's concept rows in the legacy {id, label, depends_on}
// shape, whichever carve shape the material was built with.
//
// WHY (todo #366, 2026-09-30): probe carves now store `decomposition[]` keyed by
// `unit_id`, with no `principle_hierarchy` at all. The rail read only the old field,
// so on every new-shape material it listed zero concepts and the header fell back to
// the house "Most probes cover 7–10" line — on a six-concept probe. The Prober
// declares `unit_id`s in probe_state, so mapping unit_id -> id lines the two up.
// AUDIT: a third payload shape would silently empty the rail again — the verify test
// concept-count-note.test.js pins both shapes this reads today.
function hierarchyRows(payload) {
  if (payload && Array.isArray(payload.principle_hierarchy)) return payload.principle_hierarchy;
  if (payload && Array.isArray(payload.decomposition)) {
    return payload.decomposition.map((u) => (u && typeof u === 'object')
      ? { id: u.unit_id, label: u.label, depends_on: u.depends_on }
      : null);
  }
  return [];
}

function conceptsFrom(payload) {
  return hierarchyRows(payload).map(pickConcept).filter(Boolean);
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
// ACCUMULATES ACROSS REVISITS. It used to keep only the first count, on the theory
// that a revisit should not erase "you closed this in one". The first live walk
// (probe-v2-4322be6e, 2026-08-20) killed that: the Prober returns to concepts, and a
// concept being re-probed still read "Closed in 1", which is a claim the learner can
// see is false. The honest number is the total the concept has cost so far.
function mergeClosedIn(prevState, declaredId) {
  const prior = (prevState && prevState.closedIn && typeof prevState.closedIn === 'object')
    ? { ...prevState.closedIn }
    : {};
  if (!prevState || typeof prevState.principle_id !== 'string') return prior;
  if (typeof declaredId !== 'string' || !declaredId) return prior;   // same concept
  if (declaredId === prevState.principle_id) return prior;           // same concept
  const spent = Number(prevState.probes);
  if (!Number.isFinite(spent) || spent < 1) return prior;
  const already = Number(prior[prevState.principle_id]);
  const base = Number.isFinite(already) && already > 0 ? already : 0;
  // NOT clamped to CAP. The cap is stated in the Prober's prompt, not enforced in
  // code, and the live walk showed 3 probes on a concept whose cap is 2. Clamping
  // would hide that from the learner AND from anyone reading the row later.
  prior[prevState.principle_id] = base + Math.floor(spent);
  return prior;
}

// buildMap — the reached territory, plus ONE ring of what it borders.
//
// WHY A MAP AND NOT A LIST (2026-08-20, after the first live walk). The rail assumed
// a fixed-length linear pass. Session probe-v2-4322be6e actually walked
// P5,P6,P7,P4,P1,P3,P8,P10,P11 — nine concepts against a derived target of five, out
// of hierarchy order, jumping backwards. A stepper renders that as a bug; a map
// renders it as what it is.
//
// THE DISCLOSURE RULE — the reason this shapes the payload rather than the CSS.
// A reached concept ships its label. A FRONTIER concept ships its id and its edges
// and NOTHING ELSE. Handing over the whole graph would let a learner read every
// concept coming and prepare against it, and Summit's pitch rests on not being
// gameable. Taylor ruled 2026-08-20: reached, plus one ring, unlabeled.
//
// `depends_on` itself is NOT secret — it is edges between concepts, and the labels
// already shipped are far more revealing than the arrows. It was excluded from the
// original allowlist only because the stepper did not need it. bridge_value stays
// out on its own merits: it is the hand-over premise, sealed even from some of the
// Prober's own modes.
function buildMap(payload, seenIds, currentId) {
  const all = conceptsFrom(payload);
  if (all.length === 0) return { nodes: [], edges: [] };

  const raw = hierarchyRows(payload);
  const known = new Set(all.map((c) => c.id));
  const labelOf = new Map(all.map((c) => [c.id, c.label]));

  // Undirected adjacency: a frontier is one ring in EITHER direction. A concept the
  // learner has reached borders both what it was built on and what builds on it, and
  // hiding the latter would make the map look like a dead end every time.
  const adj = new Map(all.map((c) => [c.id, new Set()]));
  for (const n of raw) {
    if (!n || !known.has(n.id)) continue;
    for (const dep of (Array.isArray(n.depends_on) ? n.depends_on : [])) {
      if (!known.has(dep)) continue;              // dangling LLM reference
      adj.get(n.id).add(dep);
      adj.get(dep).add(n.id);
    }
  }

  const reached = [];
  for (const id of (Array.isArray(seenIds) ? seenIds : [])) {
    if (known.has(id) && !reached.includes(id)) reached.push(id);
  }
  if (currentId && known.has(currentId) && !reached.includes(currentId)) reached.push(currentId);

  const reachedSet = new Set(reached);
  const frontier = new Set();
  if (reached.length === 0) {
    // Session open: nothing reached yet. The rail used to hide entirely here, which
    // is why it only appeared after the first answer. Show the ROOTS — concepts with
    // no prerequisites — as the opening frontier, so the map exists from turn one.
    for (const n of raw) {
      if (!n || !known.has(n.id)) continue;
      const deps = (Array.isArray(n.depends_on) ? n.depends_on : []).filter((d) => known.has(d));
      if (deps.length === 0) frontier.add(n.id);
    }
  } else {
    for (const id of reached) {
      for (const nb of (adj.get(id) || [])) if (!reachedSet.has(nb)) frontier.add(nb);
    }
  }

  const nodes = [];
  for (const id of reached) {
    nodes.push({
      id,
      label: labelOf.get(id),
      state: id === currentId ? 'current' : 'closed',
    });
  }
  // Frontier nodes carry NO label. Deliberately omitted rather than nulled: a null
  // still announces that a name exists and is being withheld.
  for (const id of frontier) nodes.push({ id, state: 'frontier' });

  const included = new Set(nodes.map((n) => n.id));
  const edges = [];
  const drawn = new Set();
  for (const n of raw) {
    if (!n || !included.has(n.id)) continue;
    for (const dep of (Array.isArray(n.depends_on) ? n.depends_on : [])) {
      if (!included.has(dep)) continue;
      const key = dep + '' + n.id;
      if (drawn.has(key)) continue;
      drawn.add(key);
      edges.push([dep, n.id]);            // prerequisite -> dependent
    }
  }

  return { nodes, edges };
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
function shapeSessionSpine({ payload, probeState, onTransfer: onTransferIn = false, scanTarget = null } = {}) {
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

  // Has the closing problem actually been reached? The caller works this out from
  // the transfer row; this function only reports it. It was a parameter that got
  // DISCARDED until 2026-09-19 — accepted, never returned — so the rail had nothing
  // to gate on and named the last step from turn one. Normalized to a real boolean
  // because it is a render gate: `undefined` and `false` must not read differently.
  const onTransfer = Boolean(onTransferIn);

  if (all.length === 0) {
    return {
      concepts: [], currentId: null, closedIds: [], closedCount: 0, closedIn: {},
      probes: 0, cap: CAP, scanTarget: target, remaining: 0, covered: 0, total: 0, typical: TYPICAL_SCAN,
      map: { nodes: [], edges: [] }, progress: null, onTransfer,
    };
  }

  // NO DENOMINATOR. The walk's length is not knowable: the live session visited 9
  // concepts against a derived target of 5, because gapfinder_target_areas and the
  // Prober's actual concept SELECTION are uncoupled — the number comes from the
  // dependency graph and the model does not honour it. Any fraction built on it is a
  // claim the learner watches go wrong. So the rail reports what has been COVERED and
  // the bar is gone. Restore a fraction only when something actually bounds the walk.
  const covered = new Set(seen);
  if (currentId) covered.add(currentId);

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
    covered: covered.size,
    // How many concepts THIS probe has — an upper bound on the walk, so the header
    // never quotes the house 7–10 range on a six-concept probe (todo #366).
    total: all.length,
    typical: TYPICAL_SCAN,
    map: buildMap(payload, seen, currentId),
    progress: null,   // see NO DENOMINATOR above
    // THE RAIL'S GATE for the closing-problem row. The client must not decide this
    // for itself: probe.html's local `transferPending` is only ever set when the
    // problem streams in during THAT page load, so a resumed session would show the
    // row in the wrong state with no way to know it.
    onTransfer,
  };
}

module.exports = { shapeSessionSpine, mergeSeen, mergeClosedIn, buildMap, pickConcept, conceptName, CAP, TRANSFER_SLOTS, TYPICAL_SCAN };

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

  // AUDIT: hand-built twin of shapeSessionSpine's empty return. A field added there
  // and forgotten here reaches the browser as `undefined` on exactly the sessions
  // nobody tests — which is how `onTransfer` needs to be present on BOTH.
  const EMPTY = { concepts: [], currentId: null, closedIds: [], closedCount: 0, closedIn: {},
    probes: 0, cap: CAP, scanTarget: null, remaining: 0, covered: 0, total: 0, typical: TYPICAL_SCAN,
    map: { nodes: [], edges: [] }, progress: null, onTransfer: false };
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
