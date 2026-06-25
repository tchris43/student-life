# Spec: Probe on Project Material

- **Status:** drafted 2026-06-25 — awaiting Taylor sign-off
- **Owner:** Taylor (decisions); Claude (transcription + gap-finding)
- **Layer:** SPEC (behavior contract, technology-free). The HOW lives in the companion PLAN.

---

## WHAT

A project can carry its **own** probe, built from the project's **own** material. This replaces the old arrangement where a project's probe could only come from a professor-configured course material linked by course.

Whether a probe is **authoritative (anti-gaming)** or **personal** depends on **who controls the material**, not on where the probe runs:

- **Standalone professor probe** — a professor uploads material; a student reaches it by link. Authoritative / anti-gaming. **Does not run the intake conversation (A1) first** — it goes straight to the probe. Unchanged by this work; listed here for contrast.
- **Professor-created course project** — the probe runs on professor-controlled project material. Authoritative / anti-gaming. The professor **fully reviews** the generated probe before students can take it.
- **Learner-created project** — the probe runs on the learner's own material. Personal; no anti-gaming requirement; **no review** (the creator is also the test-taker, so showing them the questions/answers would spoil the diagnostic).

**Inputs / state the feature reads**

- The project creator's **opt-in choice** at creation (probe available for this project? yes/no).
- The project's **own uploaded material**.
- **Who created the project** (professor vs learner) — selects the authoritative-vs-personal behavior and whether a review step exists.
- The status of the project's probe (none / being prepared / ready / failed).

**Outputs / effects**

- When opted in, the project's material is processed into a probe (its diagnostic question set + answer key) **at creation time**.
- An in-project probe is **presented after the intake conversation (A1)**, not before.
- The probe's answer key is **never** shown on any learner-facing surface; it is used only to run and grade the probe.
- After a student completes an in-project probe, the learner sees a **named-gaps report** (their specific gaps, named). *(report depth — confirm, see Open)*

**Explicitly out of scope / removed**

- The project's probe is no longer sourced from a separately-configured course material linked by course identifier. Projects created **before** this change keep their prior probe-routing behavior and are **not** migrated.

---

## WHY

- **Value:** probing becomes usable for *any* project, instead of requiring a professor to have pre-configured a matching course material first. This was the friction that motivated the redesign.
- **Anti-gaming where it matters:** the guarantee is preserved wherever the material is professor-controlled (standalone probe, professor-created course project) — those are the surfaces demoed as "course config." A learner probing their own study material has no gaming stakes, so it needs no professor authority and no review.
- **No review for learner-created projects:** the creator is the test-taker. Letting them see the questions and answer key before taking the probe would destroy its diagnostic value.

---

## Acceptance Criteria

1. **GIVEN** a learner creating a project, **WHEN** they opt in to a probe, **THEN** the project's material is processed into a probe at creation, the probe is presented to the student after A1, and no review of the probe is shown to the learner.

2. **GIVEN** a learner creating a project, **WHEN** they opt out of a probe, **THEN** no probe is created — but the project's normal gameplan processing still happens, and the project runs the standard A1 → A2 → A3 flow.

3. **GIVEN** a professor creating a course project, **WHEN** they opt in to a probe, **THEN** the project's material is processed into a probe at creation and surfaced to the professor for **full review** (the diagnostic questions, answer key, and grading rubric) before any student can take it.

4. **GIVEN** a professor reviewing the generated probe, **WHEN** they approve it, **THEN** the probe becomes available to that project's students as an authoritative (anti-gaming) diagnostic.

5. **GIVEN** an opted-in project whose probe is ready, **WHEN** a student starts it, **THEN** the intake conversation (A1) runs first, and then the probe runs against the project's own material with the answer key used only behind the scenes — never exposed to the student.

6. **GIVEN** a student completing an in-project probe, **WHEN** grading completes, **THEN** the learner sees their **full, named gaps**.

7. **GIVEN** a standalone professor probe, **WHEN** a student opens its link, **THEN** the probe runs directly (no A1 first), exactly as it does today.

---

## Failure / Edge Cases

8. **GIVEN** a creator opted in, **WHEN** the probe generation fails for a **transient** reason (timeout / temporary error), **THEN** the system retries once automatically; if it still fails, the creator is asked to choose: **try again later** (the project keeps a way to re-trigger generation) **or** finish creating the project **without** a probe. *(A failure caused by unusable material is not a transient failure — it follows case 9, not this retry path.)*

9. **GIVEN** a creator opted in, **WHEN** the project's material is empty or cannot be read, **THEN** (MVP behavior) the project is still created **without** a probe and the creator is told the material could not be used for a probe. *(Post-MVP: Summit generates a probe for them instead — deferred, not built now.)*

10. **GIVEN** a creator opted in, **WHEN** the probe is still being generated, **THEN** the **whole project is gated** (not usable) until the probe is ready (or until generation fails into case 8/9).

11. **GIVEN** a learner-created project, **WHEN** the creator views any surface of the project, **THEN** the probe's questions and answer key are **never** shown anywhere — they exist only server-side to run and grade the probe.

12. **GIVEN** a course project created **before** this change, **WHEN** it is accessed afterward, **THEN** it keeps its prior probe-routing behavior; it is not migrated or backfilled to the new project-owned probe.

13. **GIVEN** a student partway through an in-project probe, **WHEN** the underlying project material is changed, **THEN** the probe continues against the version captured when it was generated — edits to the material do not affect an in-flight probe.

---

## Open / To Confirm

- **(item 6) report depth for learner-created probes** — drafted as a **named-gaps** report (specific gaps, named). Confirm this is the intended depth, or pick another.
- **(item 7 / 11)** confirm the standalone professor-probe link delivery path already exists as assumed.
