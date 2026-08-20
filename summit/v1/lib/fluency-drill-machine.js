// =====================================================================
// Fluency Mode — the DETERMINISTIC drill state machine (shared-todo #283).
// PURE — no DB, no I/O, no model call. State in, state + emissions out.
// =====================================================================
// IN ONE LINE: exactly one legal move per turn, over a node PINNED by id, so the
// drill can no longer wander, double a phase, reveal and cue in the same breath,
// or grade one node's answer against another node's canonical.
//
// THE REFRAME (Scott, 2026-08-18): the intelligence moves OUT of the live drill
// and UP to mint time. AI authors the answer key offline (A0/A5); the live loop
// is this file plus lib/fluency-grader.js. Every drill-side violation logged
// 2026-08-18 was an artifact of letting the model run the loop:
//   V-010 node cross-wire ......... impossible: `pinned` is a node id, and the
//                                   reveal/grade both read THAT node's canonical.
//   V-011 phase doubling .......... impossible: one move per turn, by construction.
//   V-012 reveal + cue in one turn  impossible: REVEALED is its own state, and the
//                                   next ask cannot be the revealed node.
//   V-013 over-crediting echoes ... impossible: grading is exact-match, and the
//                                   post-reveal turn is NOT SCORED at all.
//   V-014 confused-drop ........... impossible: a miss re-queues; nothing is dropped.
//   V-015 Show->Pull decoupled .... impossible: the reveal WRITES the pull that owes it.
//   V-016 self-answering cue ...... impossible: the cue is the authored `label`,
//                                   rendered by a template that never sees the answer.
//
// THE SEVEN RULINGS -> WHERE THEY LIVE
//   1 verbatim scope .......... fluency-grader.gradeAnswer
//   2 match tolerance ......... fluency-grader.normalize / wordMatches
//   3 cues authored at A0 ..... renderCue: returns node.label VERBATIM — never
//                               writes a cue, and never restyles one either
//   4 reveal flow ............. REVEALED state + a SEPARATE ephemeral emission
//   5 delayed + interleaved ... requeueAt = turn + REQUEUE_GAP, and pickNext skips
//                               anything not yet due
//   6 first try banks now ..... gradePass on a FIRST attempt -> bank immediately
//   7 assistance discounting .. a recovered miss banks assistance='operational',
//                               which fluency-strength already multiplies lower
//                               than 'none' -> a shorter spaced return, for free
//   + no penalty .............. a non-attempt logs NO rep at all
// =====================================================================
'use strict';

const { gradeAnswer, isNonAttempt } = require('./fluency-grader.js');

// [SCOTT-tunable — he left "how many turns 'a couple' is" to Taylor's default.]
// The near-term horizon: a missed node comes back for its scoring pull only after
// this many OTHER turns have gone by. 2 is the smallest number that is genuinely
// "delayed + interleaved" — one other node stands between the reveal and the pull,
// so the pull can never be an immediate read-back (ruling 5).
const REQUEUE_GAP = 2;

// Ruling 4's softening branch. If the banked answer is still on screen when the
// ask lands, the ask is not a real retrieval, so it degrades to a comprehension
// check and is NOT scored. In a chat transcript "still on screen" is not knowable
// from the server, so we approximate it structurally: the turn IMMEDIATELY after
// a reveal is always the comprehension check, never a scored ask.
const STATE = {
  IDLE: 'idle',           // nothing pinned — next move is an ask
  ASKED: 'asked',         // a cue is out; the next learner turn is graded
  REVEALED: 'revealed',   // the answer was just shown; the next learner turn is NOT scored
  DONE: 'done',           // nothing left due this session
};

// THE CUE IS THE AUTHORED LABEL, VERBATIM. No rotation, no reframing.
//
// This REVERSED a first implementation that rotated four wrappers around the cue
// ("X", "X - what is it?", "Give me: X", "X?"), written from ruling 3's "may store
// a few variants per node so it isn't identical wording each rep."
//
// Scott's pedagogy page (wiki: deterministic-drill-pedagogy, 2026-08-19) settles it
// the other way, with the reason: "cue wording stays FIXED (automaticity wants a
// consistent cue) rather than varied for encoding-flexibility — flexibility is the
// session's job, not the drill's." Fluency is the recall/automaticity lane. A chunk
// fires at near-zero cost only against a STABLE cue; varying the wording each rep
// is encoding-flexibility work, which the Summit session does upstream against the
// material. Varying it here quietly makes the drill worse at its one job while
// looking like a nicety.
//
// So: whatever the Decomposer authored in `label` is what the learner sees, every
// rep, unchanged. The drill still never WRITES a cue (ruling 3's actual load-bearing
// half) — and now it does not restyle one either.
function renderCue(node) {
  return (node.label || node.nodeKey || '').trim();
}

// -----------------------------------------------------------------------------
// The session state, persisted between turns as one JSON blob.
//
//   turn      : monotonic learner-turn counter. Drives requeue due-ness. (It also
//               drove cue rotation until that was reversed — see renderCue.)
//   state     : one of STATE.
//   pinned    : the node id the current ask belongs to. THE binding that kills V-010.
//   pending   : { [nodeId]: { requeueAt, missCount } } — the near-term horizon.
//   banked    : node ids that reached a clean unaided pull this session.
//   served    : node ids already asked at least once this session (so the first
//               pass over the queue doesn't repeat before it has covered everything).
// -----------------------------------------------------------------------------
function initialState() {
  return { turn: 0, state: STATE.IDLE, pinned: null, pending: {}, banked: [], served: [] };
}

// Normalizes a state read back from the DB. A row written by an older build (or
// a NULL column on first turn) must not crash the machine — it starts fresh.
// AUDIT: a corrupted blob silently restarts the session rather than erroring. That
// is the right trade for a drill (the learner keeps drilling; at worst one node is
// re-asked), and it is wrong for anything that spends money — do not copy it there.
function hydrate(raw) {
  const base = initialState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    turn: Number.isInteger(raw.turn) ? raw.turn : 0,
    state: Object.values(STATE).includes(raw.state) ? raw.state : STATE.IDLE,
    pinned: typeof raw.pinned === 'string' ? raw.pinned : null,
    pending: (raw.pending && typeof raw.pending === 'object') ? raw.pending : {},
    banked: Array.isArray(raw.banked) ? raw.banked.filter((x) => typeof x === 'string') : [],
    served: Array.isArray(raw.served) ? raw.served.filter((x) => typeof x === 'string') : [],
  };
}

// -----------------------------------------------------------------------------
// pickNext — the ONLY place a node is chosen. Priority:
//   1. a pending (missed) node whose delay has elapsed  -> the scoring pull, ruling 5
//   2. a queue node never served this session           -> new ground
//   3. nothing                                          -> DONE
//
// `excludeId` is the node just revealed: ruling 4 forbids the reveal and the next
// ask being the same node in the same breath, and this is where that is enforced.
// A pending node that is due but excluded simply waits one more turn.
// -----------------------------------------------------------------------------
function pickNext(state, queue, excludeId = null) {
  const byId = new Map(queue.map((n) => [n.id, n]));

  const duePending = Object.keys(state.pending)
    .filter((id) => id !== excludeId)
    .filter((id) => byId.has(id))
    .filter((id) => state.turn >= state.pending[id].requeueAt)
    .sort((a, b) => state.pending[a].requeueAt - state.pending[b].requeueAt);
  if (duePending.length) return byId.get(duePending[0]);

  const servedSet = new Set(state.served);
  const fresh = queue.find((n) => !servedSet.has(n.id) && n.id !== excludeId);
  if (fresh) return fresh;

  // Everything has been served and nothing is due yet. If misses are still
  // outstanding, hold the session open on the soonest one even though its delay
  // has not fully elapsed — better a slightly-early pull than ending the session
  // with a node the learner missed and never re-attempted (V-014's shape).
  const anyPending = Object.keys(state.pending)
    .filter((id) => id !== excludeId && byId.has(id))
    .sort((a, b) => state.pending[a].requeueAt - state.pending[b].requeueAt);
  if (anyPending.length) return byId.get(anyPending[0]);

  return null;
}

// -----------------------------------------------------------------------------
// step — ONE learner turn in, ONE next state + the emissions out.
//
//   state       : hydrated prior state (or initialState() on the first turn)
//   learnerText : what they typed this turn ('' on the opening turn)
//   queue       : [{ id, nodeKey, label, canonicalText, kind, isInput }] in
//                 priority order, ALREADY filtered to drillable nodes.
//
// Returns { state, emissions, effects }.
//   emissions : ordered [{ kind:'reveal'|'say', text }]. A 'reveal' is the
//               SEPARATE ephemeral message ruling 4 requires — the caller sends it
//               as its own SSE event so the client can clear it before the ask.
//   effects   : [{ type:'rep', nodeId, outcome, assistanceLevel, turn }] — the
//               ledger writes. The machine never touches the DB; the caller
//               performs these.
//
//               `turn` (#271) is the ENTRY turn — the counter as it stood when this
//               step began, NOT the advanced one saved in the returned state. That
//               is the whole point: `step` is pure, so a replay of the same prior
//               state reproduces the same number, which is what lets the caller
//               collapse a resent turn onto the row it already wrote. Every rep is
//               pushed before state.turn is incremented (openAsk / doReveal do it
//               last), so reading state.turn at push time IS the entry turn.
//
//               This is a real key only because at most ONE rep per node per turn
//               can exist — the branches below are mutually exclusive and each ends
//               the turn. If that ever stops being true, the unique index in
//               migration 084 starts rejecting legitimate reps.
//
// EXACTLY ONE MOVE. Every branch below ends with either an ask, a reveal, or a
// close — never two. That is ruling-level, not stylistic: it is what V-011 and
// V-012 were.
// -----------------------------------------------------------------------------
function step(prior, learnerText, queue) {
  const state = { ...hydrate(prior) };
  state.pending = { ...state.pending };
  state.banked = state.banked.slice();
  state.served = state.served.slice();

  const emissions = [];
  const effects = [];
  const byId = new Map(queue.map((n) => [n.id, n]));

  // --- OPENING TURN / nothing pinned: ask. -----------------------------------
  if (state.state === STATE.IDLE || state.state === STATE.DONE) {
    return openAsk(state, queue, emissions, effects, null);
  }

  // --- POST-REVEAL turn: the comprehension check. NOT SCORED (ruling 4). ------
  // The learner has just compared their answer to the banked one. Whatever they
  // say here earns no rep in either direction — the scoring pull for this node is
  // the DELAYED one already booked in state.pending.
  if (state.state === STATE.REVEALED) {
    const justRevealed = state.pinned;
    emissions.push({ kind: 'say', text: 'Good — that one comes back in a moment. Next:' });
    return openAsk(state, queue, emissions, effects, justRevealed);
  }

  // --- ASKED: grade it. ------------------------------------------------------
  const node = byId.get(state.pinned);
  if (!node) {
    // The pinned node vanished from the queue between turns (scope change, node
    // ignored mid-session). Do not grade against a stale canonical — re-ask.
    return openAsk(state, queue, emissions, effects, null);
  }

  const isRetry = !!state.pending[node.id];

  // NO PENALTY for a not-yet (Scott's explicit rider). A shrug books the reveal
  // and the delayed pull like any miss, but writes NO rep — the ledger stays clean.
  if (isNonAttempt(learnerText)) {
    return doReveal(state, node, emissions, effects, { logRep: false, missing: null });
  }

  const verdict = gradeAnswer(learnerText, node.canonicalText);

  if (verdict.pass) {
    // Ruling 6 — a cold FIRST-TRY clean answer banks immediately, no delayed pull.
    // Ruling 7 — a RECOVERED miss banks weaker: assistance 'operational' instead of
    // 'none'. fluency-strength already multiplies operational (1.6) below none (2.5),
    // so "shorter spaced-return interval" falls out of the existing math with no
    // new scheduler. Nothing here needed changing in fluency-strength.js.
    effects.push({
      type: 'rep',
      nodeId: node.id,
      outcome: 'pass',
      assistanceLevel: isRetry ? 'operational' : 'none',
      // #271 — the turn this production happened on. See the `turn` note on the
      // rep effect contract above; this is the half of the idempotency key the
      // machine owns.
      turn: state.turn,
    });
    delete state.pending[node.id];
    if (!state.banked.includes(node.id)) state.banked.push(node.id);
    emissions.push({ kind: 'say', text: isRetry ? 'That is it — banked.' : 'Clean. Banked.' });
    return openAsk(state, queue, emissions, effects, null);
  }

  // A genuine wrong attempt. Log the miss, then reveal.
  return doReveal(state, node, emissions, effects, { logRep: true, missing: verdict.missing });
}

// The reveal move (ruling 4). Emits the banked answer as its OWN ephemeral
// message, asks the learner to compare theirs against it, and BOOKS the delayed
// scoring pull in the same operation — so a reveal can never be decoupled from
// the pull that owes it (V-015). Ends the turn: no ask rides along (V-012).
function doReveal(state, node, emissions, effects, { logRep, missing }) {
  if (logRep) {
    effects.push({
      type: 'rep', nodeId: node.id, outcome: 'fail', assistanceLevel: 'conceptual',
      turn: state.turn,   // #271 — see the pass branch.
    });
  }

  emissions.push({
    kind: 'reveal',
    text: node.canonicalText,
    label: node.label || node.nodeKey,
    nodeKey: node.nodeKey,
  });
  const hint = (missing && missing.length)
    ? ' Look at what yours was missing.'
    : '';
  emissions.push({
    kind: 'say',
    text: `Compare yours against that — where do they come apart?${hint}`,
  });

  const prev = state.pending[node.id];
  state.pending[node.id] = {
    requeueAt: state.turn + 1 + REQUEUE_GAP,   // +1: the compare turn burns one
    missCount: (prev ? prev.missCount : 0) + 1,
  };
  if (!state.served.includes(node.id)) state.served.push(node.id);

  state.turn += 1;
  state.state = STATE.REVEALED;
  state.pinned = node.id;
  return { state, emissions, effects };
}

// The ask move. Pins the chosen node BY ID and renders its authored cue.
function openAsk(state, queue, emissions, effects, excludeId) {
  state.turn += 1;
  const next = pickNext(state, queue, excludeId);

  if (!next) {
    state.state = STATE.DONE;
    state.pinned = null;
    emissions.push({
      kind: 'say',
      text: 'That is everything due right now. Say "go" whenever you want another pass.',
    });
    return { state, emissions, effects };
  }

  if (!state.served.includes(next.id)) state.served.push(next.id);
  state.pinned = next.id;
  state.state = STATE.ASKED;

  // #266: a non-derivable GIVEN is handed over, never mined. It still occupies a
  // turn (retention), but the learner is told it rather than asked for it — so the
  // move stays ASKED (they echo it back) without pretending it was derivable.
  if (next.isInput === true) {
    emissions.push({ kind: 'say', text: `${next.label || next.nodeKey}: ${next.canonicalText}` });
    emissions.push({ kind: 'say', text: 'Say it back in your own words to lock it in.' });
    return { state, emissions, effects };
  }

  emissions.push({ kind: 'say', text: renderCue(next) });
  return { state, emissions, effects };
}

module.exports = {
  step,
  hydrate,
  initialState,
  pickNext,
  renderCue,
  STATE,
  REQUEUE_GAP,
};
