// ==== Project coach, WATCH ONLY — the I/O shell around lib/coach/project-coach.js (#397) ====
// IN ONE LINE: after a project tutor turn has ALREADY been sent, read the learner's reply
// with Jev, record what the coach would have done, and check the reply that was sent.
//
// WHAT THE STUDENT SEES: nothing different. This runs after res.end(), behind
// PROJECT_COACH_WATCH=1 (off by default), and every failure is caught and logged. The
// live tutor keeps steering; this only writes one row per turn to project_coach_turns.
//
// WHY A SHELL: the rules are pure and unit-tested in project-coach.js. This file only
// fetches state, calls Jev, and writes the row. deps are injected so tests run with a fake.
//
// WHICH PRINCIPLE: the live tutor marks every turn ⟦n/N⟧ (n = 1-based principle in this
// session's curriculum order). The learner's reply belongs to the principle of the tutor
// turn it answers. [ASSUMED] n indexes curriculum_this_session.units, the same list the
// tutor's context is built from (lib/project-session-context.js).
//
// THE THREE BORDER QUESTIONS:
// 1. Jev's answer format changes → lib/jev.js checkAnswers throws; we log the error row.
// 2. Runs twice on one turn → two rows for the same turn_no; the next turn reads the
//    newest, so the count is unchanged (a produced link never un-produces).
// 3. Tests use a fake jevAsk. The real one can be slow (5 s timeout per call) — harmless
//    here because the student already has the reply — or refuse our `problem` binding.
'use strict';

const coach = require('./project-coach.js');
const { buildProjectSessionContext } = require('../project-session-context.js');

const MARKER_RE = /⟦\s*(\d+)\s*\/\s*(\d+)\s*⟧/;

function text(m) { return m && typeof m.content === 'string' ? m.content : ''; }

// Each learner turn tagged with the principle index of the tutor turn before it.
function sliceByPrinciple(messages) {
  let idx = 1;
  const out = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m) continue;
    if (m.role === 'assistant') {
      const hit = MARKER_RE.exec(text(m).slice(0, 200));
      if (hit) idx = Number(hit[1]);
    } else if (m.role === 'user' && text(m).trim()) {
      out.push({ idx, content: text(m) });
    }
  }
  return out;
}

async function askAll(requests, jevAsk, rules, calls) {
  const answers = {};
  await Promise.all(requests.map(async (r) => {
    answers[r.name] = await jevAsk(r.questions, { stage: 'project_coach', history: [], problem: r.problem }, {
      model: rules.jev_model,
      record: (x) => calls.push({ request: r.name, model: x.model, model_reported: x.modelReported, request_id: x.requestId, latency_ms: x.latencyMs, questions: Object.keys(r.questions).length }),
    });
  }));
  return answers;
}

// observeTurn — one learner reply + the tutor reply that was sent for it.
//   input: { sessionId, messages (ending with the learner's reply), reply, master, sessionIndex, pace }
//   deps:  { jevAsk, db: { getLatestProjectCoachTurn, insertProjectCoachTurn }, bank?, rules? }
// Returns the row it wrote (or would have written), never throws.
async function observeTurn(input, deps) {
  const startedAt = Date.now();
  const bank = deps.bank || coach.loadBank();
  const rules = deps.rules || coach.loadRules();
  const pace = coach.paceRules(rules, input.pace);
  const calls = [];
  const row = { session_id: input.sessionId, turn_no: null, unit_id: null, pace: pace.level, jev_model: rules.jev_model };
  try {
    const learnerTurns = sliceByPrinciple(input.messages);
    const last = learnerTurns[learnerTurns.length - 1];
    row.turn_no = learnerTurns.length;
    if (!last) return finish(row, { skipped: 'no_learner_reply' });

    const { context } = buildProjectSessionContext({ master: input.master, sessionIndex: input.sessionIndex });
    const units = (context && context.curriculum_this_session && context.curriculum_this_session.units) || [];
    const unitId = units[last.idx - 1];
    const node = (context && context.decomposition || []).find((u) => u && u.unit_id === unitId);
    row.unit_id = unitId || null;
    if (!node || !coach.derivableSteps(node).length) return finish(row, { skipped: 'no_scoring_path' });

    const prev = await deps.db.getLatestProjectCoachTurn(input.sessionId);
    const state = (prev && prev.state && prev.state.principles) ? prev.state : { principles: {} };
    let pstate = state.principles[unitId] || coach.initPrincipleState(node, pace);
    const learnerSaid = learnerTurns.filter((t) => t.idx === last.idx).map((t) => t.content);

    // 1. Reader (and the close request once every link is produced), in parallel.
    const reqs = coach.readerRequests({ node, pstate, rules, bank, learnerReply: last.content, learnerSaid });
    const a = await askAll(reqs, deps.jevAsk, rules, calls);
    const applied = coach.applyReader({ node, pstate, rules, answers: a.reader, turn: row.turn_no, learnerReply: last.content });
    pstate = applied.pstate;

    // 2. T1 on links this reply newly produced.
    const tr = coach.tiedRequest({ node, newlyLinked: applied.newlyLinked, bank, learnerReply: last.content });
    if (tr) pstate = coach.applyTied({ pstate, answers: (await askAll([tr], deps.jevAsk, rules, calls)).tied });

    // 3. Code picks the move.
    const decided = coach.decide({ node, pstate, reads: applied.reads, rules, pace, closeAnswers: a.close });
    pstate = decided.pstate;

    // 4. Gate on the reply that was actually sent (watch mode cannot regenerate it).
    const gr = coach.gateRequest({ bank, rules, node, pstate, draft: input.reply });
    const gateAnswers = gr ? (await askAll([gr], deps.jevAsk, rules, calls)).gate : null;
    const failures = gateAnswers ? coach.gateFailures({ rules, answers: gateAnswers }) : [];
    const readBack = coach.readBackCheck(input.reply, learnerTurns.map((t) => t.content));
    if (!readBack.ok) failures.push('read_back');

    state.principles[unitId] = pstate;
    return finish(row, {
      state,
      reads: { reader: applied.reads, newly_linked: applied.newlyLinked, tied: pstate.tied, close: a.close || null },
      move: decided.move,
      gate: {
        answers: gateAnswers,
        failures,
        read_back: readBack,
        // What code would have sent after max_regen failed drafts (Scott's fallback B).
        fallback: failures.length ? coach.fallbackTurn({ bank, pstate, element: decided.move.element }) : null,
      },
    });
  } catch (err) {
    return finish(row, { error: (err && (err.reason || err.message)) || 'unknown' });
  }

  async function finish(base, extra) {
    const out = { ...base, ...extra, jev_calls: calls, latency_ms: Date.now() - startedAt };
    try { await deps.db.insertProjectCoachTurn(out); } catch (e) { console.error(`[project-coach] write failed session=${input.sessionId}:`, e && e.message); }
    return out;
  }
}

module.exports = { observeTurn, sliceByPrinciple };
