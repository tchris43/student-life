// =====================================================================
// probe-design-plan.js — who gets the design session, and what a confirmed
// plan turns into (#344 items 6 + 7, and the routing Scott left to Taylor).
// =====================================================================
// IN ONE LINE: professors design their probe; learners keep the instant one; and a
// confirmed plan has to keep the legacy keys populated or every existing reader
// silently sees a probe with no mode.
//
// ==== WHO GETS IT (Taylor ruled 2026-09-01, Scott's assumption A-11) ====
// Scott explicitly deferred this: "your call whether [solo/non-course probes] run
// the design session or keep today's computed defaults."
//
// PROFESSORS ONLY. Two reasons, and the second is the one that decided it:
//   1. The three prompts are written professor-facing throughout, and the pilot runs
//      on professors.
//   2. A LEARNER can opt their own project into a probe (POST /api/projects/:id/probe).
//      It auto-publishes — there is no professor to review it — runs as session 1,
//      and its findings feed `learner_diagnostic` into the Architect so the
//      curriculum is designed around what the learner actually does not know. That
//      is the probe-first design from 2026-07-21. Putting a four-to-six turn design
//      conversation in front of it would either break that flow or add four turns to
//      the free funnel, and nobody has measured what that costs conversion.
//
// So the gate keys on autoPublish — the flag that already means "there is no
// professor here" — rather than on a new notion of professorhood that would drift
// against it.
//
// ==== THE LEGACY KEYS ARE NOT OPTIONAL (item 6) ====
// On confirm, the plan is written to probe_config AND its legacy projections are
// written beside it: `mode` from probe_mode, `gapfinder_target_areas` from
// budget.principles_in_scan. Every reader that exists today goes through those two
// keys. Writing only the new object publishes a probe that reads as mode-less, which
// is not an error anywhere — it is a probe that behaves like a different product.
'use strict';

// shouldRunDesignSession — PURE. The one place this decision lives.
//
//   autoPublish  — true for a learner's own project probe (server.js sets it from
//                  classifyProjectProbe). True ⇒ no professor ⇒ no design session.
//   hasSource    — a design session needs a carve to design against, and a re-carve
//                  needs the source. No source, no session.
//   carveIsNew   — the design session reads nodes/leaves/scoring_path. A legacy flat
//                  carve (or a fallback to the old Decomposer) cannot feed it, and
//                  the professor gets today's publish button instead.
function shouldRunDesignSession({ autoPublish, hasSource, carveIsNew } = {}) {
  if (autoPublish) return false;
  if (!hasSource) return false;
  if (!carveIsNew) return false;
  return true;
}

// buildProbeConfigFromPlan — the confirmed propose_scan → what gets stored. PURE.
// Spreads over the EXISTING config so `assessment_format`, `class_framing` and
// anything else a professor set at create time survives; clobbering it is how a
// material silently downgrades to a mode-less carve.
function buildProbeConfigFromPlan(existingConfig, plan) {
  const base = existingConfig && typeof existingConfig === 'object' ? { ...existingConfig } : {};
  if (!plan || typeof plan !== 'object') return base;
  const scanLength = Array.isArray(plan.scan) ? plan.scan.length : 0;
  return {
    ...base,
    // The whole confirmed plan, kept verbatim: it is what the professor agreed to,
    // what the display re-renders, and what <scan_order> reads.
    scan_plan: plan,
    // ---- the legacy projections. NOT optional. ----
    // Every reader that exists today goes through these two keys, and a probe with
    // no `mode` does not error anywhere — it behaves like a different product.
    mode: plan.probe_mode || base.mode || null,
    gapfinder_target_areas: (plan.budget && Number.isInteger(plan.budget.principles_in_scan))
      ? plan.budget.principles_in_scan
      : (scanLength || base.gapfinder_target_areas || null),
  };
}

// confirmedScanOf — the scan a published material actually runs, or null. PURE.
// null is the signal to fall back to the COMPUTED longest-chain ranking, which is
// what every pre-#344 material has and must keep having.
function confirmedScanOf(probeConfig) {
  const plan = probeConfig && probeConfig.scan_plan;
  if (!plan || !Array.isArray(plan.scan) || plan.scan.length === 0) return null;
  return plan.scan;
}

// buildScanOrderBlock — item 7. The <scan_order> text handed to the Gap-Finder,
// built from the professor's CONFIRMED plan instead of the computed ranking. PURE;
// returns null when there is no confirmed plan, so the caller keeps today's path.
//
// The Gap-Finder's existing prompt already lets it depart from the list when the
// learner's answers warrant, so nothing here has to say so — and saying it again
// would be prose against a rule the prompt already carries.
function buildScanOrderBlock(probeConfig, labelByUnitId = {}) {
  const scan = confirmedScanOf(probeConfig);
  if (!scan) return null;
  const lines = scan
    .slice()
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((e, i) => {
      const label = labelByUnitId[e.unit_id];
      // The LABEL is what the model can act on — it never sees the id→label map —
      // and the id rides in brackets for traceability, the same convention the
      // probe's fluency-gap line already uses.
      return `${i + 1}. ${label || e.unit_id}${label ? ` [${e.unit_id}]` : ''}`;
    });
  return [
    '<scan_order>',
    "The professor confirmed this order for his class, most load-bearing first:",
    ...lines,
    '</scan_order>',
  ].join('\n');
}

module.exports = {
  shouldRunDesignSession,
  buildProbeConfigFromPlan,
  confirmedScanOf,
  buildScanOrderBlock,
};
