# Spec — Probe v2 Professor-Facing Reports

Status: LOCKED (Taylor decisions, gap-found 2026-06-12). Technology-free behavior
contract. The plan (`notes/plans/probe_prof_read_plan.md`) maps each criterion to mechanism.
**Revised 2026-06-30 (master-spec cascade, batch 3):** the anonymous class map is now
**mean score (0–100) per concept across completers**, not "% with a gap" — follows the
numeric-scoring ratification in `probe_master_spec.md` AC7. Threshold/"% below X" view deferred.

---

## WHAT

A professor who owns probe material can see how their students did on it. The
professor chooses, per material, **one of four report levels**:

1. **None** — no report at all.
2. **Completion (by name)** — who completed the probe, by name. No gaps.
3. **Completion + anonymous gaps** — who completed (by name) **plus** an anonymous
   class-level map of the **mean score (0–100) per concept across completers**. No
   per-student gaps.
4. **Completion + named gaps** — the same completion list and the same class gap
   map, **plus** the ability to see an individual student's specific gaps (by
   selecting/searching their name).

Inputs the feature reads: the professor's chosen report level for the material;
each student's probe outcome (completed / incomplete / not-yet-started); each
student's per-concept gap result; the student's name; and, for each probe session,
the report level that was **in effect when that student started** (their disclosure).

Effects it produces: a professor-facing report shaped by the chosen level; and a
learner-facing **notice**, shown when a learner begins a probe, describing what
their instructor will be able to see — worded to inform, not to intimidate.

Before students can probe a material, the professor **reviews** the decomposed
material and **explicitly publishes** it (publishing is no longer automatic).

## WHY

The probe helps a student find their own gaps — but if the professor doesn't also
know where the class's gaps are, they can't spend class time effectively. They
can't tell where each student is, or whether the material landed. This gives the
professor a way to know where to invest class time and, optionally, which students
to offer extra help — while being transparent with students about what is shared.

---

## Acceptance criteria (Given / When / Then)

**A1 — Professor chooses the report level.**
Given a professor owns a material, When they configure it, Then they set its report
level to one of {none, completion, completion+anonymous-gaps, completion+named-gaps}.

**A2 — Disclosure shown and locked at probe start.**
Given a material with report level L, When a learner begins a probe, Then they are
shown a notice describing what the instructor will see *for level L*, and that
session's disclosure level is fixed to L for the rest of its life.

**A3 — Completion-only report.**
Given report level = completion, When the owner views the report, Then they see each
student's name and completion status (completed / incomplete / not-yet-started) and
**no** gap information of any kind.

**A4 — Completion + anonymous gaps.**
Given report level = completion+anonymous-gaps, When the owner views the report, Then
they see the completion list (by name) **and** a class-level map of the **mean score
(0–100) per concept across completers** — with **no** student attached to any score.

**A5 — Completion + named gaps.**
Given report level = completion+named-gaps, When the owner views the report, Then they
see the completion list, the same class gap map, **and** can view an individual
student's specific gaps by selecting/searching their name.

**A6 — The report honors each session's locked disclosure, not the current level.**
Given a student probed under level L1, When the owner has since changed the material
to level L2, Then the owner sees that student's data only at level L1 (what the
student was told), never more.

**A7 — Level changes apply to future probes only.**
Given the owner changes the report level, When new learners begin probing, Then they
see and are locked to the new level; already-probed sessions are unaffected.

**A8 — Gap data has two forms with two uses.**
Given a probe is scored, Then it produces (a) a per-concept gap result used for the
class gap map, and (b) a written per-student gap summary used for the named view.

**A9 — Review then publish.**
Given a material has finished decomposing, When the owner reviews the decomposition
and chooses to publish, Then it becomes available for students to probe; until then
it is not. Publishing is an explicit owner action, never automatic.

**A10 — Owner can run with no reports.**
Given a professor wants a probe "just for fun," When they set level = none, Then
students probe with no instructor-visibility notice, and no report is ever viewable
by the professor.

---

## Failure / edge criteria (Given / When / Then)

**F1 — Non-owner is denied.**
Given a requester does not own the material, When they request its reports, the
decomposed material, or to publish it, Then they are denied with no information leaked
about whether it exists.

**F2 — No completers yet.**
Given a material no student has completed, When the owner views the report, Then they
see an empty report state, not an error.

**F3 — Reports disabled, owner views.**
Given report level = none, When the owner views the report, Then they are told reports
are disabled — the underlying gap data, even if it exists, is never returned.

**F4 — Student still being scored.**
Given a student finished probing but scoring is in flight or delayed, When the owner
views the report, Then that student shows as *pending*, not missing and not an error.

**F5 — Resumed / abandoned session keeps its locked disclosure.**
Given a student abandons and later resumes a probe, When they continue, Then their
disclosure stays at the level fixed when they first started — no re-disclosure at a
new level.

**F6 — Level changed mid-probe.**
Given a student is mid-probe, When the owner changes the report level, Then that
in-flight session is unaffected (it keeps the level it started under).

**F7 — Publishing an unready material is refused.**
Given a material is still decomposing or its decomposition failed, When the owner tries
to publish it, Then publishing is refused.

**F8 — Small classes are shown anyway (no suppression).**
Given very few students have completed, When the owner views anonymous gaps or named
gaps, Then the report is still shown — small-class results are **not** suppressed.

**F9 — Gap data referencing an unknown concept is ignored.**
Given a scored gap result references a concept not in the material's decomposition,
When the class gap map is built, Then that stray result is ignored (and logged), never
shown as a phantom concept.

---

## Notes carried to the plan (not behavior — flagged so they aren't lost)

- **Not-yet-started** requires an enrollment roster, which does not exist yet
  (coming soon). Until then the completion report shows completed + incomplete only;
  not-yet-started is a designed-in category that stays empty.
- The learner notice copy (per level) is **Taylor's to write** — it's the student-trust
  surface. The plan leaves it as a slot.
