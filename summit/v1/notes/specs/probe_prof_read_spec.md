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

**A11 — The professor's own session is not a student. (ADDED 2026-08-26)**
Given the owner opens their own material as a learner — which is what "preview as
a student" does — When they later view any number or list **in the professor-facing
UI** for that material, Then their own session appears in none of it: not the
completion counts, not the roster, not the class gap map's denominator.

**SCOPED to the professor-facing UI, deliberately.** Internal cost/usage reporting
is NOT covered and structurally cannot be: `token_usage` carries no user id, so
"one professor running six sessions reads as six" there whatever this criterion
says (`server.js`, admin token-usage AUDIT). Any pilot figure quoted out loud off
that endpoint still carries the professor's own previews.

*Why this was a SPEC GAP, not just a bug.* The spec said "how their students did"
and never said who counts as a student, so the obvious implementation — every
session on the material — was faithful to the spec and still wrong. Taylor found it
by walking the pilot on 2026-08-26: *"I see one started, but that was me. That
shouldn't count."* This criterion is the divergence-from-obvious written down so it
is catchable next time. A professor taking a DIFFERENT professor's probe is a real
student there and still counts.

**A12 — The class's misconceptions, not just its scores. (ADDED 2026-08-26)**
Given report level is completion+anonymous-gaps or above, When students have opted
in at that level and completed, Then the owner sees, for each concept, the specific
wrong beliefs the class actually held — stated in short, and with no student
attached to any of them.

*Why this was a SPEC GAP.* A8 says a scored probe produces exactly two things: a
per-concept score and a per-student written summary. Misconception cards shipped
2026-08-17, months after this spec locked, and the professor-visibility ladder was
never re-asked about them — so the useful half of what Summit learns about a class
had no rung and reached nobody. Taylor, walking the pilot 2026-08-26: *"It is cool
to see these principles, but it would also be helpful to actually see the specific
misconceptions that the class has if they opt in to share."*

**A12a — Only the short restatement crosses.** Given a wrong belief was recorded,
When it is shown at the anonymous rung, Then the owner sees only the brief headline
restatement of the belief — never the learner's own words, never the full
correction written to them, never a pointer into their transcript. *Ruled
2026-08-26.* Verbatim writing identifies a person in a small class in a way a
number does not; 24 of the 25 recorded beliefs in production carry the learner's
exact words alongside them.

*Two honest limits on A12a, found by the intent-check 2026-08-26 and NOT yet
closed:*
- **The headline is sometimes second-person.** It is written to be a phrase the
  LEARNER recognises as their own thinking, so it can read *"You count base cases
  one size at a time"* — addressed to a "you" who is not the professor reading it.
  A wording problem, not a leak, but the earlier draft of this criterion claimed no
  second-person text crosses and that was wrong.
- **The firewall is field selection, not content inspection.** Nothing checks the
  headline against the learner's actual words. It is prompted to paraphrase in
  plain language and does; it is not prevented from echoing a distinctive phrase.

**A12d — A class too small to hide in is told nothing. (RULED 2026-08-26)**
Given fewer than five students have opted in and completed on a material, When the
owner views the map, Then no beliefs are shown for any concept, and the owner is
told that this is because the class is small — not left with an empty section.

*Why A12b alone was not enough.* Two students out of a cohort of two is not
anonymous: the roster ships on the same page, by name, so "2 students missed this
concept" beside a two-person roster attributes those beliefs to both with
certainty. A12b protects a class of thirty and does nothing for a class of three;
the material Taylor walked has exactly 2 sharing completers. **The two gates answer
different questions** — A12b asks "is this belief pooled?", A12d asks "is the pool
big enough to hide in?" — and neither implies the other.

*The pool is the students who OPTED IN,* not everyone who completed. A student who
declined cannot be used to prop a small class over the line.

*Five is a judgement, not a derivation:* the smallest cohort where a two-student
block leaves real ambiguity. Raising it is always safe. **Lowering it is a consent
change and must be ruled, not tuned.**

*This does NOT extend to scores.* F8 (no small-class suppression) still governs the
mean-score map and the roster; only beliefs are withheld.

**⚠ KNOWN LIMITATION — "the class" means the MATERIAL, not a section (2026-08-26).**
Nothing binds a probe session to a class or a section; a material's cohort is
everyone who has ever taken it, across every group and every term. Taylor raised
this the day A12d shipped, about a material whose 9 completers are not one class.

Two different consequences, and they point opposite ways:
- **For privacy this is SAFER, not riskier.** A larger, mixed pool is easier to hide
  in, so A12d's gate is if anything conservative when the pool spans groups.
- **For MEANING it is a real limit.** "3 students missed this" pooled across three
  different groups is not a fact about the professor's Thursday class, which is the
  question the block exists to answer.

The fix is the enrollment roster this spec already notes does not exist (see Notes
below). Until it does, the block answers "who has taken this material" and not "how
is my section doing", and any wording shown to a professor should not imply
otherwise.

**A12b — A concept is reported only once more than one student missed it.**
Given fewer than two students held a wrong belief about a concept, When the owner
views the anonymous map, Then that concept's beliefs are not shown at all. *Ruled
2026-08-26.* Pooling at least two students' beliefs under one concept is what makes
any single belief unattributable. **This is a deliberate exception to F8** — F8's
no-suppression rule was ruled about SCORES, and "one student believes X" in a class
of four is very nearly a name. Widening F8 to cover beliefs would be a consent
decision, not a consistency cleanup.

**A12c — The concept is the unit, not the belief.** Given two students hold the
same wrong belief phrased differently, When the map is built, Then they count as
two students who missed that CONCEPT, and both phrasings are listed under it.
*Ruled 2026-08-26.* Matching belief strings would essentially never cluster — the
restatements are free prose — so a per-belief threshold would suppress everything
and the feature would read as broken.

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
> **Superseded for the class chart by ruling #81 (Taylor, 2026-10-05: "both should
> wait for 5").** The class concept chart now waits for 5 completers, like the
> misconceptions list. The roster and each named student's own scores are still
> shown in a small class.

**F9 — Gap data referencing an unknown concept is ignored.**
Given a scored gap result references a concept not in the material's decomposition,
When the class gap map is built, Then that stray result is ignored (and logged), never
shown as a phantom concept.

---

**F10 — An unattributed session still counts. (ADDED 2026-08-26)**
Given a probe session that is not attributed to any account, When the owner views
their numbers, Then it is still counted as a student — the owner-exclusion in A11
removes only sessions positively known to belong to the owner, never sessions of
unknown ownership. Under-reporting a real class is the worse of the two errors.

*Currently UNREACHABLE, kept on purpose.* Every path that mints a probe session
hard-requires a signed-in user, and prod holds 0 such rows (checked 2026-08-26).
This is forward-looking armor for a future anonymous/guest probe, and it is the
stated reason the implementation is a JS filter rather than a PostgREST `.neq()`.

*What F10 does NOT cover:* a session of **misattributed** — not absent — ownership.
A shared lab or department login makes a real student's row indistinguishable from
the owner's preview, and A11 would drop them. Judged not real for the pilot;
recorded as an assumption in `db.js:isNotOwnersOwnSession` rather than defended.

**F11 — Beliefs are shown in an order that cannot be walked back to students.**
Given the owner views a concept's beliefs, When more than one is listed, Then their
order carries no information about which student produced which. The natural order
— the order the students appear in — is also the roster order, so it is a
re-identification channel and must not be used.

**F12 — A concept nobody misconceived shows nothing, not an empty heading.**
Given a concept the class held, When the owner views the map, Then it carries no
beliefs section at all — an empty "what students got wrong here" under a concept
they got right is a false claim about the class.

**F13 — A belief about a concept not in the material is ignored.**
Given a recorded belief references a concept absent from the decomposition, When the
class map is built, Then it is dropped, exactly as F9 drops a stray score.

## Notes carried to the plan (not behavior — flagged so they aren't lost)

- **Not-yet-started** requires an enrollment roster, which does not exist yet
  (coming soon). Until then the completion report shows completed + incomplete only;
  not-yet-started is a designed-in category that stays empty.
- The learner notice copy (per level) is **Taylor's to write** — it's the student-trust
  surface. The plan leaves it as a slot.
