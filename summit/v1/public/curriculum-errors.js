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

// Dual-export — browser gets the global, Node gets module.exports.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { describeCurriculumErrors };
}
