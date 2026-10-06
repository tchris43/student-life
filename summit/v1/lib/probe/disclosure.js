// ============================================================
// MODULE: probe disclosure — SECRET: the exact consent sentence a learner sees before
//   a probe, and the report-mode scale that decides whether one is shown at all.
// PUBLIC INTERFACE (what other code may call):
//   DISCLOSURE_NOTICE         — the one learner-facing sentence (pinned character for character)
//   DISCLOSURE_NOTICES        — { reportMode: sentence | null }; 'none' -> null (show nothing)
//   REPORT_MODE_ORDER         — { none:0, completion:1, aggregate_gaps:2, named_gaps:3 }
//   PROF_MATERIAL_REPORT_MODE — the top rung; every professor material is minted at it
// CALLED BY: lib/probe/engine.js (startOrResume, readResult), lib/probe/modes/gapfinder/
//   report.js, server.js via the lib/probe-v2.js re-exports (the project first-session
//   and intake->probe doors, material creation)   ASKS: nothing (leaf)
// RULES IT ENFORCES: auto-report disclosure (Taylor 2026-09-01) — one sentence, shown
//   before Begin at every probe door, says the professor sees name + gaps; locked
//   disclosed_mode on resume (callers look the sentence up by the SESSION's locked
//   mode, never the material's current one); 'none' (a learner's own project probe)
//   discloses nothing. The terms+consent gate (#94, #103–#108) is NOT here — it is
//   engine.missingAgreements.
// TO CHANGE …:
//   reword the notice → edit DISCLOSURE_NOTICE AND public/probe.html's start screen
//     together; tests/unit/probe-disclosure-notice.test.js pins both; re-read the
//     WHAT-WAS-LEFT-OFF block below first (legal docs depend on the wording)
//   add a report mode → add it to REPORT_MODE_ORDER and DISCLOSURE_NOTICES (non-'none'
//     modes must map to the SAME sentence)
// NOT YET: nothing known.
// TESTS THAT PIN IT: tests/unit/probe-disclosure-notice.test.js,
//   tests/contracts/probe-engine-start.test.js, tests/contracts/probe-engine-result.test.js
// ============================================================
// =====================================================================
// lib/probe/disclosure.js — what a probe tells the learner it shares, and the
// material-level "does this share anything at all" scale.
// =====================================================================
//
// IN ONE LINE: the learner-facing disclosure sentence and the report-mode scale
// behind it. Read by the probe engine (the start screen and the result read show
// the sentence for the mode a session was LOCKED to) and by the Gap-Finder mode's
// class-report shaper (a 'none' material shares nothing).
//
// WHY ITS OWN FILE. It is consent copy, not pedagogy and not lifecycle: the engine
// must not depend on a mode to show it, and a second mode must show the same
// sentence. Keeping it a leaf lets both read it without depending on each other.
//
// HISTORY. Moved verbatim out of lib/probe-v2.js on 2026-10-06 (refactor step 2,
// Design B, rulings #111/#115). The comment block below still opens with the
// report-shaping heading it sat under there; shapeProfReport itself now lives in
// lib/probe/modes/gapfinder/report.js. lib/probe-v2.js re-exports every name.
// =====================================================================
'use strict';

// ── Professor-facing report shaping (the load-bearing core) ───────────
// PURE function: the privacy ladder + firewall + aggregate live HERE, not in the
// endpoint, so they're unit-testable with plain data (plan §1).
//
// REPORT_MODE_ORDER survives auto-report, but ONLY as the material-level
// shares-anything-at-all check and as the derivation of the pin below. It is NO
// LONGER a per-student ladder: since 2026-09-01 a completed probe reports the
// learner's name and gaps to the professor automatically, and there is no rung to
// choose, no end-of-probe ask, and no anonymous route.
//
// The two things this ordinal still does:
//   * 'none' vs anything else — a learner's OWN project probe mints at 'none' and
//     has no professor audience at all, which is a real product state, not a rung.
//   * PROF_MATERIAL_REPORT_MODE below derives the top of the scale, so a professor
//     material is minted somewhere the shares-anything check passes.
//
// WHAT IT NO LONGER DOES: cap what a professor sees. `shapeProfReport` has no
// `min`/`max` left — read the block there before reintroducing one.
const REPORT_MODE_ORDER = { none: 0, completion: 1, aggregate_gaps: 2, named_gaps: 3 };

// THE PIN (Taylor ruled 2026-08-27). Every PROFESSOR-created material is minted at
// the top of the ladder so his configured ceiling never binds, and the student's own
// stored level is the only thing that decides what he sees. DERIVED from the order
// above rather than written as a literal, so adding a rung above named_gaps cannot
// leave the pin silently one rung short of the top.
//
// This is the ceiling, NOT what a professor actually receives: shapeProfReport still
// caps every session at Math.min(material, max(completion, the student's choice)).
// Read notes/legal/08_Reynolds_Pilot_Understanding_draft.md §4 before changing it.
const PROF_MATERIAL_REPORT_MODE = Object.keys(REPORT_MODE_ORDER)
  .reduce((a, b) => (REPORT_MODE_ORDER[b] > REPORT_MODE_ORDER[a] ? b : a));

// THE learner DISCLOSURE notice, shown BEFORE the learner clicks Begin.
//
// AUTO-REPORT (Taylor ruled 2026-09-01). A completed probe reports the learner's
// name and gaps to the professor automatically. There is no ladder, no end-of-probe
// ask, and no anonymous route, so there is nothing left for this sentence to
// qualify: it states what happens, once, before the first question.
//
// WHAT IT MUST CARRY, and why each half is here rather than trimmed:
//   * the NAME and the GAPS, named explicitly — that is the whole disclosure, and
//     notes/legal/reviewed/CANONICAL_privacy_policy.md §7.1 promises this screen
//     makes it before the learner commits.
//   * "This is not a grade" — true, ours to say, and the direct answer to BYU CES
//     SOC question 8 (voluntary and ungraded).
//
// IT NAMES NEITHER "START" NOR "FINISH" (Taylor ruled 2026-09-01), and that is a
// correctness fix rather than a style one. An earlier draft said "when you finish
// this probe, your professor sees..." — but an UNFINISHED probe also puts a NAMED
// row on his list (shapeProfReport below; no gap content, by construction). Making
// finishing the stated trigger would have been false for the learner who starts and
// walks away. "Will see" is true on both branches. Do not reintroduce a condition
// here without checking what an abandoned session actually reports.
//
// WHAT WAS DELIBERATELY LEFT OFF (Taylor ruled 2026-09-01, after two pushbacks):
// the §2.3 alternate assignment. It is still the learner's only opt-out and it
// still carries the voluntariness argument — it lives in privacy policy §7.4 and
// pilot understanding §2.3, and NEITHER document claims this screen names it, so
// the docs and this string do not contradict. Do not "restore" it as a fix without
// re-ruling; do not let a future edit imply a retraction exists (§7 is explicit
// that there is none).
//
// PINNED CHARACTER FOR CHARACTER by tests/unit/probe-disclosure-notice.test.js,
// against the copy rendered on public/probe.html's start screen. That pinning is
// what stops the copy and the payload drifting apart — keep it.
const DISCLOSURE_NOTICE =
  "Before you start: your professor will see the name you give below and the gaps this probe finds. This is not a grade.";

// The table is KEPT (rather than replaced by the bare string) so every existing call
// site keeps its shape and its 'none' guard: a material that shares nothing must
// still say nothing. 'none' is NOT dead after auto-report — a learner's own project
// probe still mints there (server.js /api/projects/:id/probe) and has no professor
// audience to disclose to. Every non-'none' mode maps to the SAME string; the test
// asserts that identity so a future edit cannot quietly reintroduce per-mode copy.
const DISCLOSURE_NOTICES = {
  none: null,
  completion: DISCLOSURE_NOTICE,
  aggregate_gaps: DISCLOSURE_NOTICE,
  named_gaps: DISCLOSURE_NOTICE,
};

module.exports = {
  REPORT_MODE_ORDER,
  PROF_MATERIAL_REPORT_MODE,
  DISCLOSURE_NOTICE,
  DISCLOSURE_NOTICES,
};
