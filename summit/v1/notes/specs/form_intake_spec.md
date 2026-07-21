# Form-Based Design Intake — SPEC

**Todo:** #162 (Scott #129 sign-off, 2026-07-21) · **Status:** v1, try-and-review
**Scope:** project **design sessions** only (the probe form is a separate new instrument — deferred).
**Ships into:** the live `CURRICULUM_DESIGNER_ENABLED` path.

> A second intake MODE. The learner chooses, on the pre-design splash, between
> designing conversationally with Summit (the Master-Intake, recommended) or
> filling out a form. When the form is chosen it **completely replaces** the
> conversational intake: the form's answers synthesize the identical six-field
> summary, which hands to the Master-Architect exactly as the conversation does.
> The Architect stage runs **unchanged**.

---

## WHY

- Some learners — especially returning/experienced ones — already know what they
  want and find a 5–8 turn conversational intake slow. A form lets them provide
  every input at once.
- Scott's steer (#129): ship a simple version, try it, review before investing
  further. This is a deliberate minimal-first v1.
- **Stakes:** the intake feeds the Architect's grain inference. A form gives a
  flatter signal than the conversation (no adaptive concrete-test follow-up on a
  thin mastery answer). We accept that for v1 and (a) tell the learner up front
  that *their gameplan is only as detailed as their answers*, and (b) tell the
  Architect the summary came from a form with no follow-up, so it flags thin
  inputs in its proposal rather than assuming they were pressure-tested.

## WHAT

**The chooser.** On the existing pre-design splash ("You're about to begin the
design session"), the single Continue becomes **two buttons**:
- **"Design with Summit" (recommended)** → today's conversational Master-Intake, unchanged.
- **"Fill out a form"** → the design form (below).

No gating — both options are offered to every learner (Taylor, 2026-07-21).

**The form** collects, in one screen, ALL of the intake's elicited inputs
(Taylor, 2026-07-21 — mastery included, not held back to a conversation):
- **Goal** (required).
- **Standard of mastery** — what "done" looks like.
- **Source edges** — anything aimed at that lives outside the material already
  uploaded at project creation (source itself is NOT re-uploaded here).
- **Timeline / cadence** — rhythm + anything driving the calendar.
- **Design-weight** — how hands-on they want to be in shaping the plan (optional).

The form carries a visible note: **"Your gameplan will only be as detailed as
your answers."**

**Effects.** On submit, the system deterministically assembles the six-field
structured summary (labels a–f, verbatim from `agent_master_intake.md` §Handoff),
mints a design session already at the Architect phase with that summary as the
intake's final turn, and hands to the Master-Architect — which proposes the
curriculum exactly as it does after a conversational intake. **No model call is
made to synthesize the summary** (deterministic template).

## Acceptance criteria

- **AC1 — chooser present, no gating.** *Given* a learner starting a new project
  design, *When* the pre-design splash appears, *Then* they see two buttons —
  "Design with Summit (recommended)" and "Fill out a form" — regardless of
  experience/returning status.
- **AC2 — conversational path unchanged.** *Given* the learner picks "Design with
  Summit", *When* the design session runs, *Then* the conversational Master-Intake
  behaves exactly as today (zero regression).
- **AC3 — form replaces intake.** *Given* the learner picks "Fill out a form" and
  submits a valid form (Goal present), *When* submission succeeds, *Then* NO
  conversational Master-Intake turn runs — the six-field summary is assembled from
  the form answers and the learner lands directly in the Architect proposing the arc.
- **AC4 — same handoff / Architect unchanged.** *Given* a submitted form, *When*
  the summary is assembled, *Then* it is delivered to the Master-Architect as the
  intake's final assistant turn (same transport as `intake_complete`), and the
  Architect stage code path is identical to the conversational one.
- **AC5 — detail note shown.** *Given* the form is displayed, *Then* it shows the
  note that the gameplan's quality tracks the detail of the answers.
- **AC6 — design-weight default.** *Given* the learner leaves design-weight blank,
  *Then* the summary records "default — light (propose-and-confirm)".

## Failure cases

- **F1 — blank Goal.** *Given* the learner submits with Goal empty, *When* they
  submit, *Then* submission is blocked with an inline prompt (Goal is the one
  required field). Other fields blank → ride forward as "didn't surface" / their
  documented default. *(Policy: Goal required; all others optional — confirm with Scott.)*
- **F2 — thin mastery answer.** *Given* a shallow mastery answer, *When* the form
  is submitted, *Then* it rides forward as given AND the summary header tells the
  Architect no follow-up ran, so the Architect flags the thin input in its proposal
  (v1 substitute for the conversation's concrete-test follow-up).
- **F3 — abandoned before Architect.** *Given* the form was submitted (session
  minted at the Architect phase) but the learner leaves before the arc is proposed,
  *When* they return to the project, *Then* the design session resumes at the
  Architect phase — no lost answers, no second design session created underneath.
- **F4 — synth / mint / handoff failure.** *Given* the server fails to mint the
  session or flip the phase, *When* it errors, *Then* the learner is told and can
  retry — never stranded on a dead screen.
- **F5 — double submit.** *Given* the submit button is double-clicked, *Then* the
  UI disables it on first submit so the common case creates exactly one design
  session. *(Server is not idempotent across distinct requests — same property as
  the conversational path, which mints a fresh session per kickoff.)*

## Engineering shape (for the PLAN — not behavior)

- **Option A (deterministic template), no model call.** New
  `POST /api/projects/:id/design/form-intake` (behind `requireProjectOwnership`):
  mint the design session (mirror `handleDesignChat` first-turn mint) → persist
  the form answers + synthesized summary as one `master_intake` transcript turn →
  flip phase to `design_architect` → return `{ sessionId, summary }`. Client seeds
  the summary bubble and fires the existing `[begin design]` Architect opener.
- **Pure summary builder** `buildFormIntakeSummary(fields)` lives in
  `lib/curriculum-designer.js`, unit-tested (labels + defaults + gaps).

## Scott review items (sent with this spec)
1. **Which fields on the form + wording** — Taylor's call: ALL of them, including
   mastery. Confirm the field set and the exact question phrasing (esp. the mastery
   prompt, which loses the conversational concrete-test follow-up).
2. **Thin-input handling (Q2)** — v1 approach = accept + tell the Architect no
   follow-up ran (F2), plus the learner-facing "as detailed as your answers" note.
   Is that acceptable, or does mastery need a required-richness gate?
3. **F1 blank-field policy** — Goal required, rest optional. Confirm.
4. **Template-drift coupling** — the a–f labels in `buildFormIntakeSummary` are
   copied from `agent_master_intake.md`. If you retune the intake's summary shape,
   the template must move with it (pinned by a unit test). Co-own this.
5. **Gating (Q4) — RESOLVED (Taylor):** no gating, form for everyone.
