// curriculum-errors.js — turn master-gameplan validator errors into learner-readable
// sentences. Pure function, no DOM, no fetch — testable in Node.
//
// Loaded via <script src="/curriculum-errors.js"> in index.html (global), and via
// require() in node:test. Dual-export pattern at the bottom handles both.
//
// WHY THIS EXISTS (2026-08-03). The server sends real validator errors alongside the
// `proposal_invalid` SSE event, but the page used to discard them and print one fixed
// sentence — "a topic was left out or sequenced out of order" — for EVERY failure mode.
// That sentence does not describe the most common real failure, which is a plan that
// teaches a topic the source never contained (`curriculum_unit_not_in_decomposition`,
// hit live on the Interview Prep project: 17 units decomposed, 18 sessions proposed).
// The learner could not tell what to change, and the Architect was never told at all,
// so it re-proposed the same rejected plan indefinitely.
//
// Codes come from checkDependencyCompleteness (lib/master-gameplan-schema.js). Ajv
// shape errors arrive in a DIFFERENT shape — {instancePath, message}, no `code` — so
// the message fallback below is load-bearing, not defensive padding.
//
// AUDIT: every interpolated value here is MODEL-AUTHORED (unit ids, Ajv messages).
// Callers MUST render these with textContent, never innerHTML.
function describeCurriculumErrors(errors) {
  const list = Array.isArray(errors) ? errors : [];
  const lines = [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const unit = e.unit_id || e.leaf_key || 'a topic';
    // session_index is 1-based, so a falsy check is safe (there is no session 0).
    const at = e.session_index ? 'Session ' + e.session_index : 'A session';
    if (e.code === 'curriculum_unit_not_in_decomposition') {
      lines.push(at + ' teaches “' + unit + '”, which isn’t one of the topics found in your source.');
    } else if (e.code === 'orphan_unit') {
      lines.push('“' + unit + '” is in your source but no session teaches it.');
    } else if (e.code === 'dependency_sequenced_after') {
      lines.push(at + ' teaches “' + unit + '” before “' + e.missing_dependency + '”, which it builds on.');
    } else if (e.code === 'unknown_dependency') {
      lines.push('“' + unit + '” builds on “' + e.missing + '”, which isn’t in your source.');
    } else if (e.code === 'duplicate_unit_id') {
      lines.push('“' + unit + '” appears twice in the topic list.');
    } else if (e.code === 'duplicate_leaf_key' || e.code === 'leaf_key_collides_with_unit') {
      lines.push('The name “' + unit + '” is used twice in the plan.');
    } else if (e.code === 'missing_decomposed_source') {
      // Promotion-stage only (validateMasterForPromotion). Reachable from the
      // Approve button, not from propose — the teaching text was never stored, so
      // there is nothing for A3 to teach from. Not something the learner can fix by
      // editing the plan, so the line must NOT say "adjust the plan".
      lines.push('Your source material didn’t finish processing, so there’s nothing to teach from yet — re-upload it or start the design again.');
    } else if (e.message) {
      lines.push('The plan’s structure was invalid: ' + e.message
        + (e.instancePath ? ' (at ' + e.instancePath + ')' : ''));
    } else if (e.code) {
      // Unknown code — still say SOMETHING specific rather than silently dropping
      // it. A dropped error would take the caller back to the generic fallback,
      // which is the failure this whole module exists to remove.
      lines.push('Validator error: ' + e.code + '.');
    }
  }
  return lines;
}

// -----------------------------------------------------------------------------
// buildCurriculumRepairMessage — the synthetic turn handed BACK to the Architect
// when its proposal was rejected ("Ask me to fix it").
//
// WHY THIS EXISTS (2026-08-05). The repair message used to name only what was
// WRONG — "Session 18 teaches 'triage_drill', which isn't one of the topics found
// in your source" — and never what the legal options ARE. Repair therefore meant
// recalling all 17 unit_ids from far back in a long context and re-emitting the
// whole curriculum from memory, which the model usually could not do. Observed
// twice, both unrecoverable without manual intervention: project d18c272c
// (sessions ee6134f8 / 8d7bb467, invented an 18th unit) and session dc64b0c7
// (self-diagnosed its own dependency violation and still only half-fixed it).
//
// The fix is to make repair SELECTION FROM A CLOSED SET rather than recall: the
// server now ships the decomposition's legal units alongside the errors, and this
// spells them out. Extracted here (rather than inline in index.html) so the
// closed-set guarantee is unit-testable — see tests/unit/curriculum-errors.test.js.
//
// AUDIT: `units` is MODEL-AUTHORED (the Decomposer wrote these ids/labels). This
// builds a string for the MODEL, never for innerHTML — the learner-facing note is
// still describeCurriculumErrors + textContent.
//
// AUDIT: degrades rather than throws when `units` is missing or empty — an older
// server (or a decomposition read that failed) sends no units, and the message
// must still carry the errors. That is the pre-fix behavior, not a regression.
function buildCurriculumRepairMessage(errors, units) {
  const lines = describeCurriculumErrors(errors);
  const legal = Array.isArray(units)
    ? units.filter((u) => u && typeof u.unit_id === 'string' && u.unit_id)
    : [];

  let msg = '[design validator] Your proposed curriculum was REJECTED and was NOT saved. '
    + 'Fix exactly these problems, then re-emit propose_curriculum:\n'
    + lines.map((l) => '- ' + l).join('\n');

  if (legal.length) {
    // ELECTED SKIP (Taylor ruled 2026-08-05). A unit the diagnostic proved the learner
    // already owns is orphan-exempt in checkDependencyCompleteness — it may be taught in
    // no session. Listing it under "cover all of these" would order the Architect to
    // re-teach material a ruling exists specifically to skip, so the must-cover set and
    // the legal set are DIFFERENT sets and are printed separately.
    // AUDIT: an already-owned unit stays a LEGAL unit_id — it is exempt from coverage,
    // not banned from the plan. The copy says "don't need to", never "must not".
    const toCover = legal.filter((u) => !u.already_owned);
    const owned = legal.filter((u) => u.already_owned);

    const describe = (u) => {
      let line = '- ' + u.unit_id;
      if (u.label) line += ' — ' + u.label;
      const deps = Array.isArray(u.depends_on)
        ? u.depends_on.filter((d) => typeof d === 'string' && d)
        : [];
      if (deps.length) line += ' (builds on: ' + deps.join(', ') + ')';
      return line;
    };

    // Stated as a CLOSED SET and placed BEFORE the raw errors, so the constraint
    // is adjacent to the problems it constrains rather than buried under JSON.
    msg += '\n\nThese are the ONLY valid unit_ids — the ' + legal.length
      + ' units in this project\'s decomposition. Every unit_id in your curriculum must be '
      + 'one of these, spelled exactly as written here. Do not invent, rename, merge, '
      + 'or split units.';

    if (toCover.length) {
      msg += '\n\nSessions must cover these ' + toCover.length + ' units — do not drop any:\n'
        + toCover.map(describe).join('\n');
    }
    if (owned.length) {
      msg += '\n\nThese ' + owned.length + ' units are already mastered — the learner tested '
        + 'out of them. They do not need a session, and leaving them unscheduled is NOT an '
        + 'error. They still satisfy any dependency that builds on them:\n'
        + owned.map(describe).join('\n');
    }
    if (toCover.length) {
      msg += '\n\nRe-emit the COMPLETE curriculum covering all ' + toCover.length
        + ' units above, in dependency order.';
    }
  }

  msg += '\n\nRaw validator errors: ' + JSON.stringify(Array.isArray(errors) ? errors : []);
  return msg;
}

// Dual-export — browser gets the global, Node gets module.exports.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { describeCurriculumErrors, buildCurriculumRepairMessage };
}
