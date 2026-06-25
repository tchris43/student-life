// Pure classifier for which probe-on-project behavior a project gets
// (plan notes/plans/probe_on_project_plan.md §0 D2, migration 040). Keyed on
// existing columns — no new flag. The three kinds map to distinct probe handling:
//
//   'learner'            course_id null               → decompose own material,
//                                                        AUTO-PUBLISH, no review
//                                                        (no professor audience)
//   'professor_template' course_id set + is_template  → decompose own material,
//                                                        REVIEW + publish (the prof
//                                                        owns the authoritative probe)
//   'student_copy'       course_id set + !is_template → INHERIT the template's
//                                                        published probe; never
//                                                        self-decompose (else anti-
//                                                        gaming breaks)
//
// `course_id` is the professor-vs-learner line (Taylor 2026-06-25): a course-linked
// project is professor-controlled; a personal project is the learner's own. Within
// a course, `is_template` separates the prof's template from a student's copy.
function classifyProjectProbe({ courseId, isTemplate }) {
  if (!courseId) return 'learner';
  if (isTemplate) return 'professor_template';
  return 'student_copy';
}

// Whole-project gate (plan §2.4, migration 040). A project that opted into a probe
// is NOT usable until the probe is published — block session start while it is
// still being prepared. 'decomposing' (being built) and 'ready' (awaiting prof
// publish) gate; 'published' clears the gate; 'failed' does NOT gate (Taylor
// 2026-06-25 — the creator can still use the project / retry via the spec-8 UI).
function isProbeStatusGating(status) {
  return status === 'decomposing' || status === 'ready';
}

module.exports = { classifyProjectProbe, isProbeStatusGating };
