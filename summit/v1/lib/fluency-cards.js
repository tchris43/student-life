// =====================================================================
// Fluency Mode — Card Mode runtime (queue-driven flashcards).
// Plan: notes/plans/fluency_card_mode_plan.md (Taylor's rulings 2026-07-29).
// =====================================================================
// The flashcard alternative to the conversational drill (lib/fluency-drill.js,
// which is PRESERVED as its own mode — nothing here touches it). Architecture B:
// the SERVER picks the cards from the existing fluency queue; one card = one
// node = one short judge call. No free-running agent → exact counters, exact
// requeue, no over-drilling.
//
// Two plain-JSON handlers (mirrors fluency-speed-runtime.js — not SSE):
//   1. DECK   — build the due-card list for a scope. Anti-cheat: the canonical
//               text (the answer) never leaves the server.
//   2. SUBMIT — judge one typed answer with a one-shot forced-tool call
//               (cheap/fast model), log the rep through the existing strength
//               pipeline, return ✓ / ✗(+real answer) / one-time pushback.
//
// Pushback contract (Taylor's ruling #5): at most ONE pushback per card, only
// when a single targeted follow-up would genuinely surface understanding —
// never for simple recall. The SECOND submit must resolve: a judge that asks
// for pushback again is coerced to fail (with the real answer shown).
// Pass-after-pushback = Scott's "conceptual nudge = weak pass"
// (outcome=pass, assistance_level=conceptual).
// =====================================================================
'use strict';

const { isFlagOn } = require('./feature-flags.js');  // one flag reader: 1/true/yes/on all mean on

const { buildQueue, BUCKET } = require('./fluency-queue.js');
// scope must be exactly one of projectId / sessionId / uploadId — the single
// definition lives in fluency-scope.js so all three modes agree (2026-08-19).
const { ownsScope, validScope, scopeIdOf } = require('./fluency-scope.js');

// v1 entitlement gate — mirrors the drill's stub (Spec D replaces it).
function entitled() {
  return isFlagOn('FLUENCY_ENCODING_ENABLED');
}

function groupByNodeId(rows) {
  const out = {};
  for (const r of rows || []) {
    (out[r.node_id] = out[r.node_id] || []).push(r);
  }
  return out;
}

// -----------------------------------------------------------------------------
// Drillable gate — same rule as the drill (fluency-drill.js buildDrillContext):
// a node is drillable only if the learner BUILT it (≥1 encoding trace), or it's
// a trunk unlocked by a built leaf (E2). Cards must never cold-quiz a canonical
// node the learner has not met — that's the #124 generation→exposure inversion.
// -----------------------------------------------------------------------------
function drillableNodes(nodes, tracesByNodeId) {
  const builtTrunkKeys = new Set();
  for (const n of nodes) {
    if (tracesByNodeId[n.id] && n.parentNodeKey) builtTrunkKeys.add(n.parentNodeKey);
  }
  const isTrunk = (n) => !n.parentNodeKey;
  // UPLOADED FLASHCARD DECK (#261, 2026-08-19) — the same exemption the drill
  // makes, for the same reason: the learner AUTHORED these cards, so "have they
  // built it?" has no meaning here and the gate would empty the deck entirely.
  // Card Mode is the most natural home for an uploaded deck, so leaving it gated
  // would have shipped a deck the learner can see on the picker and never open.
  //
  // Read off the node's OWN cardScope, not a handler-level flag: the GO path
  // mixes scopes into one global deck, so the exemption has to be per-node or it
  // would leak to the project nodes sitting beside them in the same array.
  // The deck TRUNK (the container node carrying the deck's title) has no
  // canonical, and Card Mode has no canonical gate of its own — without this
  // clause the learner's first card would be "produce: Bio 101".
  const isUploadNode = (n) => !!(n.cardScope && n.cardScope.uploadId)
    && typeof n.canonicalText === 'string' && n.canonicalText.trim().length > 0;
  // AUDIT: a card with no canonical_text still passes here, unlike the drill's
  // #267 gate. That is pre-existing Card Mode behavior (handleCardSubmit falls
  // back to the encoding trace as ground truth), and an uploaded card always has
  // a back — the parser refuses a card without one.
  return nodes.filter((n) => isUploadNode(n)
    || !!tracesByNodeId[n.id]
    || (isTrunk(n) && builtTrunkKeys.has(n.nodeKey)));
}

// -----------------------------------------------------------------------------
// Deck build (pure): due cards = drillable nodes NOT in the Done bucket, in
// queue priority order. Card front = the node's label as a produce-it prompt
// (plan: stated assumption — cheapest v1 front). The canonical text (answer)
// is NOT included — anti-cheat, same posture as the speed round.
// -----------------------------------------------------------------------------
function buildCardDeck(nodes, tracesByNodeId, repsByNodeId, speedByNodeId, now) {
  const drillable = drillableNodes(nodes, tracesByNodeId);
  if (!drillable.length) return [];
  const queue = buildQueue(drillable, repsByNodeId, speedByNodeId, now);
  return queue
    .filter((q) => q.bucket !== BUCKET.DONE)
    .map((q) => ({
      node_key: q.node.nodeKey,
      label: q.node.label || q.node.nodeKey,
      type: q.node.type || 'untyped',
      // #268: the AUTHORED leaf kind reaches the card UI. It used to be dropped here, so
      // the client had no way to render a recall card differently from a conceptual one —
      // and the judge re-inferred it at runtime from the label (#249: decide it once, at
      // decompose time, never re-judge it live). Branches carry no kind and are conceptual
      // by definition; an unmarked leaf takes the same safe default.
      kind: (q.node.parentNodeKey && q.node.kind === 'recall') ? 'recall' : 'conceptual',
      // ALL-mode decks span scopes, so each card carries the scope its node
      // lives in — submit/ignore are per-scope calls. Single-scope decks carry
      // it too (uniform client handling); null only if the caller didn't tag.
      scope: q.node.cardScope || null,
    }));
}

// POST /api/fluency/cards/deck
//   { scope }      → deck for one project/session (ownsScope-gated)
//   { all: true }  → ONE COMBINED deck of everything due across every scope the
//                    user owns (Taylor 2026-07-29: the dashboard button should
//                    just be all scopes, not a scope-by-scope walk). Ownership
//                    boundary = the user_id filter inside listFluencyScopesForUser.
// → { cards: [{node_key,label,type,scope}], total }
async function handleCardDeck(req, res, deps) {
  const { scope, all } = req.body || {};
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  const allMode = all === true;
  if (!allMode && !validScope(scope)) return res.status(400).json({ error: 'invalid_request' });
  if (!entitled()) return res.status(402).json({ error: 'not_entitled' });
  if (!allMode && !(await ownsScope(deps, req.user_id, scope))) return res.status(403).json({ error: 'forbidden' });
  try {
    // Assemble the node set (ignored nodes excluded by the db defaults either way).
    let nodes = [];
    if (allMode) {
      const scopes = (await deps.db.listFluencyScopesForUser(req.user_id)) || [];
      for (const s of scopes) {
        // The scope kind decides which table proves ownership on submit, so an
        // upload MUST NOT be handed over as a sessionId — ownsScope would deny
        // the learner their own deck.
        const cardScope = s.scopeType === 'project' ? { projectId: s.scopeId }
          : s.scopeType === 'upload' ? { uploadId: s.scopeId }
            : { sessionId: s.scopeId };
        for (const n of s.nodes) nodes.push({ ...n, cardScope });
      }
    } else {
      const scopeId = scopeIdOf(scope);
      const raw = (await deps.db.listFluencyNodes({ scopeId })) || [];
      nodes = raw.map((n) => ({ ...n, cardScope: scope }));
    }
    if (!nodes.length) return res.json({ cards: [], total: 0 });
    const nodeIds = nodes.map((n) => n.id);
    const [repsFlat, speedFlat, tracesByNodeId] = await Promise.all([
      deps.db.getFluencyRepsByNodeIds(nodeIds),
      deps.db.getFluencySpeedItemsByNodeIds(nodeIds),
      deps.db.getFluencyTracesByNodeIds(nodeIds),
    ]);
    // ONE global queue across all nodes — bucket/priority math is scope-
    // independent, so the most-due card surfaces first regardless of scope.
    const cards = buildCardDeck(
      nodes, tracesByNodeId, groupByNodeId(repsFlat), groupByNodeId(speedFlat), Date.now(),
    );
    return res.json({ cards, total: cards.length });
  } catch (err) {
    console.error(`[fluency-cards] deck failed: ${err.message}`);
    return res.status(500).json({ error: 'handler_failed' });
  }
}

// -----------------------------------------------------------------------------
// The judge tool. input_schema kept FLAT (no nested objects, no top-level
// allOf — Anthropic rejects that 400; DEBUGGING.md gotcha). Verdict is a
// 3-way enum; pushback_text carried inline.
// -----------------------------------------------------------------------------
const JUDGE_TOOL = {
  name: 'judge_card',
  description: 'Judge one flashcard answer against the canonical ground truth. '
    + 'pass = the answer carries the meaning of the ground truth (wording may differ freely). '
    + 'fail = the answer is missing or wrong on load-bearing content. '
    + 'pushback = ONLY when one targeted follow-up question would genuinely surface real '
    + 'understanding (a conceptual production the learner got almost-right, or a revealing '
    + 'near-miss) — NEVER for simple recall/terminal facts, and NEVER when pushback is not allowed.',
  input_schema: {
    type: 'object',
    properties: {
      verdict: {
        type: 'string',
        enum: ['pass', 'fail', 'pushback'],
        description: 'pass | fail | pushback (pushback only if allowed and genuinely warranted).',
      },
      pushback_text: {
        type: 'string',
        description: 'REQUIRED when verdict=pushback: the single follow-up question, one or two '
          + 'sentences, addressed to the learner. Omit otherwise.',
      },
    },
    required: ['verdict'],
  },
};

const JUDGE_SYSTEM_PROMPT = 'You judge flashcard answers for a learning app. The learner produced '
  + 'an answer from memory; you compare it to the stored ground truth.\n'
  + 'Rules:\n'
  + '- Judge MEANING, not wording. An answer phrased completely differently that carries the '
  + 'load-bearing content is a pass. Do not fail for brevity, informality, or missing nuance '
  + 'that is not load-bearing.\n'
  + '- Never walk back a correct answer. If it is right, it is a pass — full stop.\n'
  + '- fail when load-bearing content is wrong or missing. The app shows the real answer on a '
  + 'fail; you do not need to explain.\n'
  + '- Your default verdicts are pass or fail. pushback is RARE — reach for it only when the '
  + 'answer is PARTIALLY right in a way one targeted question would disambiguate (a conceptual '
  + 'near-miss), AND the input says pushback is allowed.\n'
  + '- A CORRECT answer never gets pushback. pushback is not a request for more detail, rigor, '
  + 'or completeness — if the load-bearing content is there, pass.\n'
  + '- A plainly WRONG or empty answer never gets pushback — fail it; the app shows the real '
  + 'answer, which teaches faster than a question.\n'
  + '- CARD KIND is authored upstream and handed to you — do not re-derive it from the '
  + 'card. kind=recall is a bare fact with nothing to reason to: pass or fail only, NEVER '
  + 'pushback. kind=conceptual is a meaning the learner built: pushback is available there, '
  + 'still rarely.\n'
  + '- You must call the judge_card tool. No prose.';

function buildJudgeMessages({
  label, groundTruth, learnerTrace, answer, firstAnswer, pushbackText, pushbackAllowed,
  kind,
}) {
  const round2 = !!(firstAnswer != null && pushbackText != null);
  // #268: the AUTHORED kind, handed to the judge as fact. It used to infer
  // recall-vs-conceptual from the label and the ground truth on every card, while the
  // Decomposer's authored mark sat unused two tables away — the exact re-judge-at-runtime
  // that #249 exists to stop. Absent/unmarked → 'conceptual', the drill renderer's default.
  const cardKind = kind === 'recall' ? 'recall' : 'conceptual';
  let text = `CARD: ${label}
CARD KIND (authored, do NOT second-guess): ${cardKind}\n\nGROUND TRUTH (never reveal verbatim):\n${groundTruth}\n`;
  if (learnerTrace) {
    text += `\nLEARNER'S OWN ENCODING (their words when they built this — context only):\n${learnerTrace}\n`;
  }
  if (round2) {
    text += `\nROUND 2 — the learner already answered once and you asked a follow-up.\n`
      + `First answer: ${firstAnswer}\nYour follow-up: ${pushbackText}\n`
      + `Their new answer: ${answer}\n\nPushback allowed: NO — you MUST resolve pass or fail now.`;
  } else {
    text += `\nLEARNER'S ANSWER:\n${answer}\n\nPushback allowed: ${pushbackAllowed ? 'yes (use sparingly)' : 'NO'}.`;
  }
  return [{ role: 'user', content: text }];
}

// Extract the judge_card tool_use input from a (non-streamed) Anthropic response.
function parseJudgeResponse(response) {
  const block = (response && response.content || []).find(
    (b) => b.type === 'tool_use' && b.name === JUDGE_TOOL.name,
  );
  if (!block || !block.input || typeof block.input.verdict !== 'string') return null;
  return block.input;
}

// POST /api/fluency/cards/submit
// { scope, node_key, answer, first_answer?, pushback_text? }
//   → { verdict:'pass' } | { verdict:'fail', real_answer } | { verdict:'pushback', pushback_text }
async function handleCardSubmit(req, res, deps) {
  const {
    scope, node_key: nodeKey, answer, first_answer: firstAnswer, pushback_text: priorPushback,
  } = req.body || {};
  if (!req.user_id) return res.status(401).json({ error: 'sign_in_required' });
  if (!validScope(scope) || typeof nodeKey !== 'string' || !nodeKey.trim()
      || typeof answer !== 'string' || !answer.trim()) {
    return res.status(400).json({ error: 'invalid_request' });
  }
  if (!entitled()) return res.status(402).json({ error: 'not_entitled' });
  if (!(await ownsScope(deps, req.user_id, scope))) return res.status(403).json({ error: 'forbidden' });

  try {
    const scopeId = scopeIdOf(scope);
    // Default read excludes ignored → an ignored node resolves to unknown_node.
    const nodes = (await deps.db.listFluencyNodes({ scopeId })) || [];
    const node = nodes.find((n) => n.nodeKey === nodeKey.trim());
    if (!node) return res.status(400).json({ error: 'unknown_node' });

    // Ground truth: canonical text first; a non-canonical (learner-originated)
    // node falls back to its encoding trace. Neither → not judgeable (409).
    const traces = await deps.db.getFluencyTracesByNodeIds([node.id]);
    const trace = traces && traces[node.id];
    const traceText = trace
      ? [trace.verbatimSnippet, trace.reasoningTrace].filter(Boolean).join(' — ')
      : '';
    const groundTruth = (node.canonicalText || '').trim() || traceText.trim();
    if (!groundTruth) return res.status(409).json({ error: 'not_judgeable' });

    const round2 = !!(firstAnswer != null && priorPushback != null);
    const messages = buildJudgeMessages({
      label: node.label || node.nodeKey,
      groundTruth,
      learnerTrace: node.canonicalText ? traceText : '', // trace is context only when canonical is the truth
      // #268: leaf-level only — a branch is conceptual by definition.
      kind: (node.parentNodeKey && node.kind === 'recall') ? 'recall' : 'conceptual',
      answer,
      firstAnswer: round2 ? String(firstAnswer) : null,
      pushbackText: round2 ? String(priorPushback) : null,
      pushbackAllowed: !round2,
    });

    // One-shot forced-tool judge. Cheap/fast model (Taylor ruled) — env-overridable.
    // AUDIT: the judge's correctness IS the load-bearing correctness here; unit
    // tests prove wiring only. Ship gate = the fixture eval
    // (tests/eval_fluency_card_judge.js) per CLAUDE.md fix-flow step 7.
    let judged;
    try {
      const response = await deps.callModelWithTool(JUDGE_SYSTEM_PROMPT, messages, JUDGE_TOOL, {
        model: process.env.FLUENCY_JUDGE_MODEL || 'claude-haiku-4-5',
        max_tokens: 500, // verdict + a 1-2 sentence pushback; tiny structured output
        // Cost/latency attribution (migration 066). This call recorded nothing
        // before — one judge call fires per drill rep, so it is high-frequency
        // traffic that was entirely absent from the cost table.
        endpoint: 'fluency-judge',
        // Ruling #122: lets the gateway run this on the learner's school's AI. Routing
        // only — the usage row stays ownerless (as before), off the spend cap.
        userId: req.user_id,
        meterWithoutOwner: true,
      });
      judged = parseJudgeResponse(response);
    } catch (err) {
      console.error(`[fluency-cards] judge call failed node=${nodeKey}: ${err.message}`);
      return res.status(502).json({ error: 'judge_failed' }); // no rep logged — client retries
    }
    if (!judged) {
      console.error(`[fluency-cards] judge returned no usable tool_use node=${nodeKey}`);
      return res.status(502).json({ error: 'judge_failed' });
    }

    // Server-side coercions (never trust the model with the contract):
    //  - round 2 must resolve → a second 'pushback' becomes fail;
    //  - 'pushback' with no question text is unusable → fail (real answer shown).
    let verdict = judged.verdict;
    if (verdict === 'pushback' && (round2 || !judged.pushback_text || !String(judged.pushback_text).trim())) {
      verdict = 'fail';
    }
    if (!['pass', 'fail', 'pushback'].includes(verdict)) verdict = 'fail';

    // Rep logging through the EXISTING strength pipeline (fluency_reps →
    // retention/automaticity). Pushback logs nothing yet — the rep lands on the
    // resolving round. Pass-after-pushback = weak pass (conceptual assist).
    if (verdict === 'pass' || verdict === 'fail') {
      try {
        await deps.db.appendFluencyRep({
          nodeId: node.id,
          assistanceLevel: (verdict === 'pass' && round2) ? 'conceptual' : 'none',
          outcome: verdict,
        });
      } catch (err) {
        // Fail-soft: a rep-write hiccup must not brick the card session; the
        // verdict still renders. (Strength math just misses one rep.)
        console.error(`[fluency-cards] rep log failed node=${nodeKey}: ${err.message}`);
      }
    }

    if (verdict === 'pass') return res.json({ verdict: 'pass' });
    if (verdict === 'pushback') {
      return res.json({ verdict: 'pushback', pushback_text: String(judged.pushback_text).trim() });
    }
    // fail → show the real answer (server-held ground truth, deterministic —
    // no LLM involved in what gets displayed).
    return res.json({ verdict: 'fail', real_answer: groundTruth });
  } catch (err) {
    console.error(`[fluency-cards] submit failed node=${nodeKey}: ${err.message}`);
    return res.status(500).json({ error: 'handler_failed' });
  }
}

module.exports = {
  handleCardDeck,
  handleCardSubmit,
  buildCardDeck,
  buildJudgeMessages,
  parseJudgeResponse,
  JUDGE_TOOL,
  JUDGE_SYSTEM_PROMPT, // exported for the eval harness (tests/eval_fluency_card_judge.js)
};
