// =====================================================================
// element-substrate-brief.js — carry the master's element sets into the brief
// =====================================================================
// IN ONE LINE: after Agent 2 writes the session brief, copy each principle's
// authored element list down from the master decomposition, so Agent 3 has an
// answer key to descend against and Agent 4 has a denominator to score k/n.
//
// CONTEXT (shared-todo #276 item 3, Scott 2026-08-14). Scoring is moving from a
// holistic read of a principle to an element engine: every principle carries an
// authored `scoring_path` (ordered steps) with `scoring_n` = the count of
// DERIVABLE ones, and the loop runs on k/n — k of the n elements produced
// unaided. The Decomposer mints the substrate at design time (item 1, landed
// 2026-08-17 in 11f816d). Agent 3 descends against it and Agent 4 grades over
// it (both prompts written, held on Scott's desktop). This module is the wire
// between them: the last backend gate on the held A4 element scorer (#290).
//
// THE JOIN, AND WHY IT NEEDED A PROMPT CHANGE
//   Scott's spec says to forward the substrate "keyed unit_id". That key did not
//   exist. The master decomposition is keyed `unit_id`; the session brief is
//   keyed by Agent 2's own per-session `id`, and agent2.md L270 states outright
//   that they are different namespaces on purpose. Nothing recorded which master
//   unit a session principle came from.
//
//   Measured on live data 2026-08-20 before building this: 475 principles across
//   77 project sessions, ZERO carrying a unit_id. Two fallbacks were considered
//   and rejected:
//     - match on the id string: resolves 117/475 (25%), and the 25% is the
//       dangerous part — a coincidental match binds the WRONG element set and
//       hands Agent 4 a wrong denominator with no symptom at all. k/n is simply
//       wrong for that principle, forever, and nothing surfaces it.
//     - match on label/canonical_text: the approach Taylor took in July for the
//       A5 encoding record (encoding-record.js:143, "option A"). It is right
//       THERE because A5 attaches productions as traces and a near-miss is
//       recoverable. It is wrong HERE because the denominator IS the score.
//   So the key is being added at the source instead: Agent 2 emits `unit_id` per
//   principle (shared-todo #297). This module reads that key and nothing else.
//
// INERT UNTIL SCOTT'S LINE LANDS. Every gameplan in production today omits
// unit_id, so today this function is a no-op on every one of them. That is the
// designed state — it deploys ahead of the prompt, exactly like the rest of the
// cutover, and starts working the moment the field appears.
//
// FORWARD-COPY, NEVER RE-DERIVE (Scott's word, and load-bearing). The steps are
// copied verbatim off the master node and `scoring_n` is copied too — NOT
// recounted here. The master's own validator already checks the count
// (scoring_n_mismatch in lib/master-gameplan-schema.js); a second derivation in
// a second place could only ever disagree with the first, and then the brief and
// the master would each claim a different n for the same principle.
//
// AUDIT: this runs on the session gameplan BEFORE it is persisted, so the
// substrate is stored on `sessions.gameplan` and is visible to anything reading
// it later — A3's brief, A4's scoring context, and a human debugging a score.
// It is deliberately not computed at prompt-build time: a value recomputed per
// read can drift from the one that was scored against.

// Deep-copies the master's step list. A shared reference would let a later
// mutation of the session brief reach back into the project's master gameplan,
// which is the Architect's artifact and not this path's to touch.
function copySteps(steps) {
  return steps.map((step) => JSON.parse(JSON.stringify(step)));
}

// Index the master decomposition by unit_id. Returns a Map; a malformed or
// missing decomposition yields an empty one, which makes every lookup miss and
// the whole pass a no-op — the correct failure, since the alternative is
// guessing at a substrate.
function indexDecomposition(masterGameplan) {
  const nodes = masterGameplan && Array.isArray(masterGameplan.decomposition)
    ? masterGameplan.decomposition
    : [];
  const byUnitId = new Map();
  for (const node of nodes) {
    if (!node || typeof node.unit_id !== 'string' || node.unit_id === '') continue;
    // First write wins. unit_id uniqueness is the master's invariant, not this
    // module's to enforce — but if a duplicate ever slips through, binding to a
    // stable one beats letting the last node in array order silently win.
    if (!byUnitId.has(node.unit_id)) byUnitId.set(node.unit_id, node);
  }
  return byUnitId;
}

// =====================================================================
// attachElementSubstrate(gameplan, masterGameplan) → { gameplan, stats }
// =====================================================================
// Returns the SAME gameplan object with scoring_path/scoring_n attached to every
// principle whose unit_id names a master node that carries a substrate.
// Mutates in place by design: the caller persists this exact object, and
// returning a copy would invite persisting the wrong one of the two.
//
// `stats` is for the log line, never for control flow:
//   { principles, withUnitId, attached, unresolved }
//   unresolved = has a unit_id that matched no master node. That is the one
//   count worth reading in a log — it means Agent 2 named a unit the master
//   does not have, which is a real drift signal rather than a quiet absence.
//
// Never throws on shape. A synthesis that succeeded must not be lost to a defect
// in an additive enrichment pass; the caller wraps this too.
function attachElementSubstrate(gameplan, masterGameplan) {
  const stats = { principles: 0, withUnitId: 0, attached: 0, unresolved: 0, openQuestions: 0 };
  if (!gameplan || !Array.isArray(gameplan.principle_hierarchy)) return { gameplan, stats };

  const byUnitId = indexDecomposition(masterGameplan);

  for (const principle of gameplan.principle_hierarchy) {
    if (!principle || typeof principle !== 'object') continue;
    stats.principles += 1;

    // No pointer, no substrate. This is every standalone session and every
    // gameplan written before #297 lands — silence, not a warning.
    if (typeof principle.unit_id !== 'string' || principle.unit_id === '') continue;
    stats.withUnitId += 1;

    const node = byUnitId.get(principle.unit_id);
    if (!node) { stats.unresolved += 1; continue; }

    // #320 — the minted open question, forward-copied on the SAME join as the
    // substrate but on PURPOSE not behind the same guard. It is attached here,
    // ABOVE the scoring_path check below, because the two fields are independent:
    // a node can carry a minted question and no element set (every carve the
    // currently-published Decomposer produces), and folding this into the guard
    // would silently strip the question from exactly those nodes — the ones Agent
    // 3 is most likely to improvise on, which is the whole failure #320 exists to
    // close. Forward-copy, never re-derive: same rule as scoring_path.
    if (typeof node.open_question === 'string' && node.open_question.trim() !== '') {
      principle.open_question = node.open_question;
      stats.openQuestions += 1;
    }

    // A master node with no scoring_path is a legal carve — it is every carve
    // the currently-published Decomposer produces (item 1's additive rule). It
    // contributes nothing here rather than contributing an empty element set,
    // because an empty scoring_path with a scoring_n would give Agent 4 a
    // denominator over nothing: k/n = 0/n for every learner, forever. That is
    // the exact mirror gap intent-check caught on item 1.
    if (!Array.isArray(node.scoring_path) || node.scoring_path.length === 0) continue;

    principle.scoring_path = copySteps(node.scoring_path);
    // Copied, not recounted — see the header. When the master omits scoring_n
    // (its schema allows it; the mismatch validator is what polices it there),
    // derive it here rather than attach a path with no denominator, since a path
    // without an n is unusable to the scorer either way.
    principle.scoring_n = typeof node.scoring_n === 'number'
      ? node.scoring_n
      : node.scoring_path.filter((s) => s && s.kind === 'derivable').length;
    stats.attached += 1;
  }

  return { gameplan, stats };
}

module.exports = { attachElementSubstrate };
