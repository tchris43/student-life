// =====================================================================
// Fluency Mode — the DETERMINISTIC drill runtime (shared-todo #283).
// =====================================================================
// IN ONE LINE: the thin I/O shell around lib/fluency-drill-machine.js — load the
// state, run ONE pure step, write the reps, stream the emissions, save the state.
//
// WHAT THIS FILE IS NOT: it makes NO model call. That is the entire point of #283.
// The only intelligence in a live drill turn is the state machine and the grader,
// both pure and both unit-tested. AI's role moved offline, to authoring the answer
// key (A0/A5). If you find yourself adding a callModel here, the rebuild has been
// undone — the LLM in the live loop is what produced V-010 through V-016.
//
// THE SSE CONTRACT, deliberately unchanged except for ONE addition:
//   token   — prose, exactly as the streamed drill emitted it (client appends)
//   reveal  — NEW. The banked answer as its own EPHEMERAL message (ruling 4).
//             It is a separate event, not prose, so the client can CLEAR it
//             before the next ask lands. A client that does not know the event
//             yet simply ignores it — and then the reveal is silent, which is why
//             public/fluency/drill.html is updated in the same change.
//   done / error — unchanged.
//
// There is no 'tool' event on this path: there are no tools.
// =====================================================================
'use strict';

const { step, hydrate } = require('./fluency-drill-machine.js');
// #324 — the rung ladder. OPTIONAL: absent `escalation` means this file behaves
// exactly as it did before the ladder existed, which is the state every caller
// is in until FLUENCY_ESCALATION_ENABLED is flipped.
const { runEscalatedTurn } = require('./fluency-escalation.js');

function writeSse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

// NOTE — there is deliberately NO queue-building here. The drillable filter and
// the strength ordering live in buildDrillContext (lib/fluency-drill.js) and are
// PASSED IN. A second copy of those gates in this file is exactly how the two
// drill paths would start disagreeing about who is due next, and about whether a
// node with no canonical is drillable at all (#267).

// -----------------------------------------------------------------------------
// runDeterministicDrill — ONE learner turn, end to end.
//
// ORDER MATTERS and is deliberate:
//   1. read state          (a failed read degrades to a fresh session, never a 500)
//   2. run the pure step   (no I/O inside; same input always yields the same move)
//   3. WRITE THE REPS      before the state save
//   4. save the state
//   5. stream the emissions
//
// Reps are written BEFORE the state save because a rep is the durable record of
// something the learner actually did, and the state is only a bookmark. If the
// process dies between 3 and 4 the learner re-answers one node — annoying. If the
// order were flipped and it died between them, the drill would advance past work
// it never banked — a silent loss from the ledger that drives all future spacing.
// -----------------------------------------------------------------------------
async function runDeterministicDrill(deps, res, {
  sessionId, learnerText, queue, escalation = null,
}) {
  const { db } = deps;

  let prior = null;
  try {
    prior = await db.getFluencyDrillState(sessionId);
  } catch (err) {
    console.error(`[fluency-drill-det] state read failed session=${sessionId}: ${err.message}`);
  }

  // ONE pure step either way. With the ladder on, the wrapper handles the chunk
  // rungs itself and delegates the leaf rung straight back to step() — so the
  // leaf path is byte-for-byte what it was (Taylor ruled option B, 2026-09-01).
  const result = escalation
    ? runEscalatedTurn(prior, learnerText, { ...escalation, queue })
    : step(hydrate(prior), learnerText, queue);

  // --- 3. reps. Fault-isolated per rep: a failed ledger write must not cost the
  // learner the turn, and must not silently look like a pass either — it logs.
  for (const effect of result.effects) {
    if (effect.type !== 'rep') continue;
    try {
      // eslint-disable-next-line no-await-in-loop
      await db.appendFluencyRep({
        nodeId: effect.nodeId,
        drillSessionId: sessionId,
        assistanceLevel: effect.assistanceLevel,
        latencyMs: null,   // the deterministic path does not time reps; the SPEED
                           // ROUND is where latency is measured (fluency_speed_items).
        outcome: effect.outcome,
        // #271 — the idempotency key. The write order below (reps BEFORE the state
        // save) means a stream that dies between them leaves the bookmark
        // un-advanced, so the learner's resend replays this exact turn and produces
        // this exact rep again. Passing the turn makes that second write collapse
        // onto the first instead of banking the production twice and overstating
        // retention for the node. Only this path passes it; the other callers of
        // appendFluencyRep have no turn and are deliberately left un-deduped.
        turnIndex: effect.turn,
        // #324 grain. A leaf effect carries none of these and lands exactly as
        // before; a chunk effect carries the level, and a SESSION effect is
        // node-less and identified by scope instead (migration 094).
        level: effect.level || null,
        scopeId: effect.scopeId || null,
        spanEnd: effect.spanEnd || null,
      });
    } catch (err) {
      console.error(
        `[FLUENCY-REP-FAIL] session=${sessionId} node=${effect.nodeId} `
        + `outcome=${effect.outcome}: ${err.message}`,
      );
    }
  }

  // --- 4. bookmark. Fail-soft by contract (see db.setFluencyDrillState).
  try {
    await db.setFluencyDrillState(sessionId, result.state);
  } catch (err) {
    console.error(`[fluency-drill-det] state save failed session=${sessionId}: ${err.message}`);
  }

  // --- 5. emissions, in machine order. A 'reveal' goes out as its OWN event so
  // the client can show it as an ephemeral panel and clear it before the next ask
  // (ruling 4). Emitting it as prose would put the answer permanently on screen,
  // which is the condition ruling 4 says must soften the following ask.
  const transcript = [];
  for (const e of result.emissions) {
    if (e.kind === 'reveal') {
      writeSse(res, {
        type: 'reveal', text: e.text, label: e.label, nodeKey: e.nodeKey,
      });
      // NOT appended to `transcript`: the reveal is ephemeral by ruling. Persisting
      // it into the saved exchange would leave the answer sitting in the scrollback
      // the learner re-reads, which is the same failure as never clearing it.
    } else {
      writeSse(res, { type: 'token', content: `${e.text}\n` });
      transcript.push(e.text);
    }
  }

  writeSse(res, { type: 'done' });
  return transcript.join('\n');
}

module.exports = { runDeterministicDrill };
