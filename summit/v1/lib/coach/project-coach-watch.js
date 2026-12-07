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
async function observeTurn(input, deps, opts = {}) {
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

    state.principles[unitId] = pstate;
    if (opts.skipGate) {
      // DRIVE mode, before the tutor writes: no reply exists yet, so no gate. gateSentReply runs it later.
      const out = await finish(row, {
        state,
        reads: { reader: applied.reads, newly_linked: applied.newlyLinked, tied: pstate.tied, close: a.close || null },
        move: decided.move,
      });
      Object.defineProperty(out, '_ctx', { value: { bank, rules, node, pstate, learnerTurns }, enumerable: false });
      return out;
    }
    // 4. Gate on the reply that was actually sent (watch mode cannot regenerate it).
    const gr = coach.gateRequest({ bank, rules, node, pstate, draft: input.reply });
    const gateAnswers = gr ? (await askAll([gr], deps.jevAsk, rules, calls)).gate : null;
    const failures = gateAnswers ? coach.gateFailures({ rules, answers: gateAnswers }) : [];
    const readBack = coach.readBackCheck(input.reply, learnerTurns.map((t) => t.content));
    if (!readBack.ok) failures.push('read_back');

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

// checkDraft — DRIVE mode: judge one draft of the tutor's turn against the bank's gate (Jev, G2/B1)
// and the read-back rule (code). Returns { failures, gate }. Never throws: a Jev failure is a PASS
// with the error recorded, because a Jev outage must not stall or rewrite a student's turn.
async function checkDraft({ plan, reply }, deps) {
  const calls = [];
  try {
    const { bank, rules, node, pstate, learnerTurns } = plan._ctx;
    const gr = coach.gateRequest({ bank, rules, node, pstate, draft: reply });
    const gateAnswers = gr ? (await askAll([gr], deps.jevAsk, rules, calls)).gate : null;
    const failures = gateAnswers ? coach.gateFailures({ rules, answers: gateAnswers }) : [];
    const readBack = coach.readBackCheck(reply, learnerTurns.map((t) => t.content));
    if (!readBack.ok) failures.push('read_back');
    return { failures, gate: { answers: gateAnswers, failures, read_back: readBack }, calls };
  } catch (err) {
    return { failures: [], gate: { error: (err && (err.reason || err.message)) || 'unknown' }, calls };
  }
}

// settleReply — DRIVE mode, the reply is HELD (nothing streamed yet). Check the draft; on a
// failure ask `regenerate(failures)` for another, up to rules.max_regen times; if every draft
// fails, code writes the turn from the bank's fallback template (Scott's fallback B). Logs one
// row (state null) with every attempt. Returns { text, outcome }. Never throws; on any
// surprise returns the original draft.
async function settleReply({ plan, draft, regenerate, timing }, deps) {
  const settleStart = Date.now();
  const attempts = [];
  let text = draft;
  try {
    if (!plan || !plan._ctx || !plan.move) return { text: draft, outcome: 'no_plan' };
    const { bank, rules, pstate } = plan._ctx;
    const maxRegen = Number.isFinite(rules.max_regen) ? rules.max_regen : 2;
    let outcome = 'passed';
    let cur = draft;
    for (let n = 0; ; n += 1) {
      const checkStart = Date.now();
      const r = await checkDraft({ plan, reply: cur }, deps);
      attempts.push({ attempt: n, failures: r.failures, gate: r.gate, calls: r.calls, check_ms: Date.now() - checkStart });
      if (!r.failures.length) { text = cur; outcome = n === 0 ? 'passed' : 'passed_after_regen'; break; }
      if (n >= maxRegen) {
        // Keep the model's own step marker so the progress bar still moves.
        const marker = (/⟦\s*\d+\s*\/\s*\d+\s*⟧/.exec(draft) || [''])[0];
        text = `${marker ? `${marker} ` : ''}${coach.fallbackTurn({ bank, pstate, element: plan.move.element })}`;
        outcome = 'fallback_template';
        break;
      }
      let next = null;
      const regenStart = Date.now();
      try { next = await regenerate(r.failures); } catch (e) { console.error('[project-coach] regenerate failed:', e && e.message); }
      attempts[attempts.length - 1].regen_ms = Date.now() - regenStart;
      if (!next || !next.trim()) { text = draft; outcome = 'regen_unavailable'; break; }
      cur = next;
    }
    await deps.db.insertProjectCoachTurn({
      session_id: plan.session_id, turn_no: plan.turn_no, unit_id: plan.unit_id, pace: plan.pace,
      jev_model: plan.jev_model, state: null, move: plan.move,
      gate: { outcome, attempts: attempts.map((a) => ({ attempt: a.attempt, failures: a.failures, check_ms: a.check_ms, regen_ms: a.regen_ms ?? null, ...a.gate })), sent: true,
        // Where the wait went (ms): plan_ms = coach read before the tutor wrote; draft_ms = the tutor's first draft;
        // settle_ms = all checks + rewrites after it. thinking_chars / output_tokens show how much was hidden thinking.
        timing: { ...(timing || {}), settle_ms: Date.now() - settleStart } },
      jev_calls: attempts.flatMap((a) => a.calls),
    });
    return { text, outcome };
  } catch (err) {
    console.error(`[project-coach] settle failed session=${plan && plan.session_id}:`, err && err.message);
    return { text: draft, outcome: 'error' };
  }
}

module.exports = { observeTurn, checkDraft, settleReply, sliceByPrinciple };
