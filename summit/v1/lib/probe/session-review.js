// ==== Session Review — Scott's move-by-move review for probe and project sessions (item 7) ====
// PUBLIC API
//   reviewSession(input, deps?) -> review          (deps exist ONLY so tests can inject fakes)
//     input: { mode: 'probe'|'project', sessionId, transcript,
//              reference,   // the caller's reference sheet (string). Grader-only; never in student-facing output.
//              scoring,     // { instructions: string, roles: { asker, learner } }
//              principles } // [{ id, label }] — the carve's units (probe) / the plan's units (project)
//     -> { mode, visible, moves: [{ ...move, principleId }], keyMoments: [moveId ≤3], unscored: [{ id, said }],
//          forecast: { score, keptFrom90: [{ principleId, p, moveId }] } | null, evidence }
// HIDES: Scott's move rules (move-review.js), the review prompt + tool schema, the model call, the Jev forecast,
//   and the SESSION_REVIEW setting (off | dark | visible; unset or anything else = OFF — Taylor 2026-11-13 14:07).
//   Off → returns null with no model or Jev call. Callers store every review and render it only when review.visible.
// THROWS when the model returns no review (the caller's background job catches it; it never fails a session).
// USED BY: nothing yet (S4 wires the probe path dark, S8 the project path). Interface: docs/handoff/status.md,
//   "PROPOSED S2 INTERFACE" (2026-11-13 20:40), PASSED by Claude 20:53 with changes (a)-(c).
// TO CHANGE: REVIEW_RULES + jevQuestion are PROMPT CONTENT — Taylor approves the exact wording (prompt-edit rule).
//   Move kinds/weights are Scott's (move-review.js).
// ====
'use strict';

const { MOVE_KINDS, KIND_NAMES, candidateMoves, shapeMoves, evidenceFrom } = require('./move-review.js');

const str = { type: 'string' };
const EMIT_SESSION_REVIEW_TOOL = {
  name: 'emit_session_review',
  description: 'Return the move-by-move review of the session.',
  input_schema: {
    type: 'object',
    required: ['moves'],
    properties: {
      moves: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'kind'],
          properties: {
            id: str, principle_id: str, stage: str, kind: str, verdict: str, correction_title: str, true: str,
            matters: { type: 'boolean' }, self_corrected: { type: 'boolean' },
            spans: { type: 'array', items: { type: 'object', properties: { text: str, tag: str } } },
            heard: { type: 'array', items: { type: 'object', properties: { quote: str, note: str, good: { type: 'boolean' } } } },
          },
        },
      },
    },
  },
};

// PROMPT CONTENT — approved by Taylor 2026-11-13 (Scott still to see it). Adapted from the challenge grader's rules
// (Scott's prototype, ruling #164) with the interview words replaced by the caller's role words. Not live:
// nothing calls reviewSession until S4.
function reviewPrompt({ reference, scoring, principles }, base) {
  const { asker, learner } = scoring.roles;
  const numbered = base.map((m) => `${asker}: ${m.asked}\n[${m.id}] ${learner}: ${m.said}`).join('\n\n');
  return [
    `${scoring.instructions} Grade against the REFERENCE, not your priors.`,
    'REFERENCE (for your judgement only — never quote it to the learner):\n' + reference,
    'PRINCIPLES:\n' + principles.map((p) => `- ${p.id}: ${p.label}`).join('\n'),
    `TRANSCRIPT (${learner} turns numbered):\n` + numbered,
    `For each [mN]: "principle_id" = the one principle it is about, or "" if it touches none; "kind" = ${KIND_NAMES.map((k) => '"' + k + '"').join(' | ')}; "spans" = EXACT substrings tagged carried | standing_in | hedge; "verdict" = one plain line; "heard" = [{"quote": EXACT substring, "note", "good"}]; "correction_title" (wrong_turn, unsure: the truth in at most 12 words); "true" = the correct answer with one tiny concrete example (wrong_turn, unsure, slip, label_only, wall), written in your own words, never copied from the reference; "matters"; "self_corrected".`,
    'RULES: A false claim is never carried. A hedged wrong claim is unsure, never wrong_turn. A message only about the flow is process. Quote exactly.',
  ].join('\n\n');
}

// PROMPT CONTENT — approved by Taylor 2026-11-13. One yes/no question per principle (Scott's forecast, prototype
// session-review/template.html:1432-1462), carrying that principle's moves as evidence so the forecast
// cannot score a principle without seeing what the learner said about it (Claude's test 10).
function jevQuestion(principle, moves) {
  const evidence = moves.map((m) => `[${m.id}] ${MOVE_KINDS[m.kind].label}${m.self_corrected ? ' (self-corrected)' : ''}: "${m.said}"`).join('\n');
  return {
    type: 'noul',
    instructions: `Will this learner apply "${principle.label}" correctly on a new problem?\nWhat they said about it:\n${evidence || '(nothing)'}`,
  };
}

// Drop any student-facing text that carries a line of the reference the learner never saw.
// AUDIT: line-level, and only lines of 20+ chars — a short or paraphrased leak gets through. The prompt
// tells the model not to copy; this is the backstop for a verbatim copy.
function scrubReference(moves, reference, transcriptText) {
  // Each line, and each line's value after a "Label: " prefix (a sheet line reads "Seed answer: <answer>", and a
  // copied correction carries only the answer — found by the probe adapter's test, 2026-11-13).
  const lines = String(reference || '').split(/\n+/).map((l) => l.trim())
    .flatMap((l) => { const v = l.replace(/^[^:]{1,40}:\s+/, ''); return v !== l ? [l, v] : [l]; })
    .filter((l) => l.length >= 20 && !transcriptText.includes(l));
  const leaks = (s) => typeof s === 'string' && lines.some((l) => s.includes(l));
  for (const m of moves) for (const f of ['verdict', 'true', 'correction_title']) if (leaks(m[f])) m[f] = '';
  return moves;
}

// off | dark | visible. UNSET or anything else = OFF (Taylor 2026-11-13 14:07, replacing 'default dark').
const reviewSetting = () => (['dark', 'visible'].includes(process.env.SESSION_REVIEW) ? process.env.SESSION_REVIEW : 'off');

async function reviewSession(input, deps = {}) {
  const { mode, sessionId, transcript, reference, scoring, principles } = input;
  // Off → nothing runs and nothing is paid. deps.onDemand = an operator's one-session run (tools/review-session.js),
  // which runs while the setting is off and is always stored dark.
  const setting = reviewSetting();
  if (setting === 'off' && !deps.onDemand) return null;
  const callModelWithTool = deps.callModelWithTool || require('../ai-gateway.js').callModelWithTool;
  const jevAsk = deps.jevAsk || require('../ai-gateway.js').jevAsk;
  const known = new Map((principles || []).map((p) => [p.id, p]));
  const base = candidateMoves(transcript);

  const resp = await callModelWithTool(
    'You review a learning session move by move.',
    [{ role: 'user', content: reviewPrompt({ reference, scoring, principles: principles || [] }, base) }],
    EMIT_SESSION_REVIEW_TOOL,
    { model: process.env.SCORER_MODEL || 'claude-sonnet-4-6', max_tokens: 8000, endpoint: `session-review-${mode}`, sessionId },
  );
  const block = resp && Array.isArray(resp.content) && resp.content.find((b) => b && b.type === 'tool_use');
  if (!block || !block.input || !Array.isArray(block.input.moves)) throw new Error('session review: no review in the model response');
  const modelMoves = block.input.moves;

  // A move counts only when it is about a known principle (Taylor Q3b [ASSUMED-pending-Scott]); the rest is logged.
  const principleOf = new Map(modelMoves.filter((m) => m && known.has(m.principle_id)).map((m) => [m.id, m.principle_id]));
  const scoredBase = base.filter((b) => principleOf.has(b.id));
  const unscored = base.filter((b) => !principleOf.has(b.id)).map((b) => ({ id: b.id, said: b.said }));
  const transcriptText = (transcript || []).map((t) => String(t.content || '')).join('\n');
  const moves = scrubReference(shapeMoves(scoredBase, modelMoves), reference, transcriptText)
    .map((m) => ({ ...m, principleId: principleOf.get(m.id) }));
  const keyMoments = moves.filter((m) => m.key).map((m) => m.id);

  // Forecast (Q4: Jev down → no forecast; the review still stands).
  // A principle with no move is left out entirely: no question, not in the mean, no keptFrom90 line
  // (Taylor 2026-11-13 14:05 — the learner was never asked, so there is nothing to forecast from).
  let forecast = null;
  const asked = [...known.values()].filter((p) => moves.some((m) => m.principleId === p.id));
  if (asked.length) try {
    const qs = Object.fromEntries(asked.map((p) => [p.id, jevQuestion(p, moves.filter((m) => m.principleId === p.id))]));
    const answers = await jevAsk(qs, {
      stage: { id: 'review', label: 'Review', goal: 'Forecast each principle from the session.' },
      history: base.map((m) => ({ role: 'asker_then_learner', content: `${scoring.roles.asker}: ${m.asked}\n${scoring.roles.learner}: ${m.said}` })),
    });
    const ps = asked.map((x) => x.id).map((id) => ({ id, p: answers && answers[id] && typeof answers[id].noul === 'number' ? answers[id].noul : null })).filter((x) => x.p != null);
    if (ps.length) {
      const score = Math.round(100 * ps.reduce((s, x) => s + x.p, 0) / ps.length);
      const keptFrom90 = ps.filter((x) => x.p < 0.8).map((x) => {
        const on = moves.filter((m) => m.principleId === x.id);
        const move = on.find((m) => m.key) || on.find((m) => !MOVE_KINDS[m.kind].held) || null;
        return { principleId: x.id, p: x.p, moveId: move ? move.id : null };
      });
      forecast = { score, keptFrom90 };
    }
  } catch (err) {
    console.error(`[session-review] forecast unavailable session=${sessionId}:`, err && err.message);
    forecast = null;
  }

  return { mode, visible: setting === 'visible', moves, keyMoments, unscored, forecast, evidence: evidenceFrom(moves, mode) };
}

module.exports = { reviewSession, reviewSetting, EMIT_SESSION_REVIEW_TOOL };
