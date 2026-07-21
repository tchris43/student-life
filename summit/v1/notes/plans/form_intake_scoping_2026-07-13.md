# Form-vs-Conversation Intake — Scoping Memo (pre-spec)

**Date:** 2026-07-13 · **Status:** feasibility + options only — NOT a locked plan.
**Scope:** Add a second intake MODE (a fill-it-all-up-front FORM) as an alternative to
the conversational intake, for TWO surfaces: (1) project **design sessions**, (2) **probes**.
Both modes must feed the SAME downstream stage the conversation feeds today.

> This is a scoping memo, not a spec or a plan. The real SPEC (Taylor-authored) and
> PLAN (Claude-drafted from the locked spec) still go through the propose-first review
> gate. Nothing here is a design decision — it's the option surface for Taylor to rule on.

---

## 0. The one fact that shapes everything: how each downstream stage receives its input

The whole feature reduces to: *can a form synthesize the exact artifact the next stage
already consumes, so the next stage runs unchanged?* The two surfaces answer this very
differently.

- **Design:** the Master-Architect's PRIMARY input is a **six-field structured summary**
  that rides as the Master-Intake's **final assistant TEXT** in the shared transcript
  (`curriculum-designer.js:52`, `:223-228`; `agent_master_intake.md:109-140`). The
  handoff is signalled by the bare `intake_complete` tool → server flips phase
  `design` → `design_architect` (`curriculum-designer.js:386-396`). **A form can
  reproduce that artifact** (it's just text in a known shape) → the Architect runs
  unchanged. This is a true *alternative input to the same instrument*.

- **Probe:** the learner-facing stage is the **Prober** — an *adaptive diagnostic*
  (`agent_prober.md`, run via `handleProbeV2Chat`, `probe-v2.js:474`). It poses
  seed problems, pressure-tests, evolves them through extensions, and finds the
  learner's ceiling. **There is NO learner elicitation stage in a probe.** The old A1
  `probe_intake` phase was *removed* 2026-06-09 (`probe-chat.js:394-406`); the probe now
  opens straight into the diagnostic with a hidden `'Begin.'` (`probe.html:593`). The
  only form-shaped input a probe has is the **prof's** material upload at
  `/api/probe/v2/configure` (`server.js:6090`), which is already a form and is not
  learner-facing. **So a "form probe" is not an alternative input to the same instrument
  — it is a NEW instrument** (a static written exam) that happens to reuse the Scorer.
  See §4.

---

## 1. Where the two-option chooser attaches

### 1a. Design (project create)
- **Chooser lives in the new-project modal**, `dashboard.html:420-452` (the
  `#new-project-form`). The natural spot is a mode toggle beside the existing
  probe-opt-in checkbox (`dashboard.html:436-443`).
- **Today's flow:** form submit (`dashboard.html:825-896`) → `POST /api/projects`
  → upload source → optional probe → `window.location.href = '/?projectId=…&new=1'`
  (`dashboard.html:888`). Landing on `/` fires the first `/api/chat` turn, which — with
  `CURRICULUM_DESIGNER_ENABLED` on + null master — routes to `handleDesignChat`
  (`server.js:1665-1669`) and mints the `design` row (`curriculum-designer.js:267-285`).
- **So the chooser gates what happens after redirect:** "conversation" → today's path
  unchanged; "form" → render the design-intake form (either in-modal, or on a dedicated
  screen the redirect targets) and submit to a new synth endpoint (§2).

### 1b. Probe
- Two distinct create paths, neither of which is a learner *elicitation*:
  - **Prof/author configure:** `POST /api/probe/v2/configure` (`server.js:6090`) —
    already a material-upload form; produces the decomposition payload.
  - **Learner start:** `probe.html` `begin()` (`probe.html:576-599`) →
    `POST /api/probe/v2/start` (`server.js:5869`) mints `probe_v2_active` → hidden
    `'Begin.'` kicks off the Prober. Entry from the dashboard is "Join a probe" via an
    instructor link (`dashboard.html:495-508, 985-998`).
- **A learner-facing chooser would attach on `probe.html`'s start screen** (before
  `begin()`), offering "adaptive diagnostic" vs "answer the questions as a form." But per
  §0 this is a *new instrument*, so the chooser is really "pick which diagnostic format,"
  not "pick how to enter the same one." That framing is Scott's call (§3).

---

## 2. Design form → structured summary → Architect (2–3 engineering options)

All options share the goal: mint a `design`→`design_architect` session whose transcript
ends in a six-field summary, then let the **existing** Architect stage run. What differs
is *how the summary text is produced* and *how much of the chat path is reused*.

**Reused by all three:** the entire Architect stage (`handleDesignChat` architect branch,
`curriculum-designer.js:362-383`), the phase-flip machinery
(`db.updateSessionPhase`, `:390`), the first-turn session mint
(`insertSessionStub` + phase, `:272-284`), and the synthetic-user primer that kicks the
Architect's opening turn at the handoff boundary (`:342-351`).

- **Option A — deterministic template synth + new endpoint (RECOMMENDED).**
  New `POST /api/projects/:id/design/form-intake` (behind `requireProjectOwnership`, like
  the curriculum endpoints at `server.js:4834/4875`). It: (1) mints the design session in
  `design` (mirror `:272-284`); (2) assembles the six-field summary **deterministically**
  from form fields a–f via a small server-side template; (3) writes it as the intake's
  final **assistant** transcript row (`db.recordChatExchange`, as `persistDesignExchange`
  does, `curriculum-designer.js:122-141`); (4) flips phase to `design_architect`; (5)
  returns `{ sessionId }`. Client then fires the Architect opener through `/api/chat`
  exactly like the conversational handoff. **Pros:** no model call (free, instant,
  deterministic); Architect stage 100% unchanged. **Con:** the template's shape must match
  what the Architect was tuned to read — if Scott retunes the intake summary wording, the
  template can drift (mitigate: keep the template minimal + the six labels verbatim from
  `agent_master_intake.md:111-121`).

- **Option B — model-synthesized summary (one Master-Intake shot).** Hand the six form
  fields to the Master-Intake model in a single forced turn ("here are the fields, emit the
  six-field summary and call `intake_complete`"), reusing `handleDesignChat`'s intake
  branch wholesale (`:384-396`) — the model produces the assistant summary + fires the
  tool + the existing flip runs. **Pros:** maximal format parity (the Architect reads the
  intake model's *own* canonical output); auto-tracks any prompt retune. **Cons:** a paid
  model call that can reshape/hallucinate the summary; slower; needs a "fields → summary"
  mode in the intake prompt (Scott).

- **Option C — synthetic user turn through the existing chat path (no new endpoint).**
  Client concatenates the form answers into one synthetic *user* message and posts it to
  `/api/chat`; the Master-Intake model reads it and (usually) produces the summary + fires
  `intake_complete` in one turn. **Pros:** zero new server code. **Cons:** least reliable —
  the model may ask a follow-up instead of closing (it's tuned to be an "engaged listener,"
  `agent_master_intake.md:30`), so the form's "one and done" contract isn't guaranteed;
  worst format/latency control.

**Recommendation:** Option A. It's additive, mirrors existing patterns (endpoint shape,
mint, persist, flip all have tested analogues), and makes the form a true deterministic
alternative. Flag the template-drift coupling to Scott so the summary shape is co-owned.

---

## 3. Scott-gated (pedagogy) vs engineering

- **Scott (pedagogy):**
  - The **question set + wording** for each form (design: the six fields; probe: whatever a
    form-probe would ask). Design's fields are fixed by `agent_master_intake.md:109-121`,
    but their *form-phrasing* (a form can't "listen for" design-weight the way the
    conversation does, `:119`) is a pedagogy call.
  - **Mode pedagogy:** is a form intake acceptable at all, given the intake prompt's whole
    stance is *engaged listening* (`agent_master_intake.md:24,30`)? A form deletes the
    follow-ups (e.g. the concrete-test probe on standard-of-mastery, `:115`). Scott rules
    on whether the form's flatter signal is good enough, or needs compensating structure.
  - **Thin-input handling:** what the form does with blank/"didn't surface" fields
    (field f exists precisely for this, `:121`) — accept, or block submit.
  - **Probe:** whether a static seed-answer form is a *valid diagnostic instrument* at all
    (it loses adaptivity + extension evolution), and if so its rubric implications.

- **Engineering (Claude/Taylor):** the form UI, the synth endpoint(s), the transcript
  write + phase flip, wiring the chooser, mobile QA. All of §2 and §4's mechanism options.

**Note:** the probe intake's questions are NOT the design intake's. Design elicits the
learner's *goals*; a probe form would present the prof's *seed problems* for the learner to
answer. Different authors, different content, different purpose.

---

## 4. Probe form → next stage (options), and why it's a different animal

A "form probe" cannot be an alternative *input* to the Prober — the Prober IS the
diagnostic. It can only be a **new static-exam instrument** that reuses the scoring tail.

**Reusable as-is:** the decomposition payload + `sealProberPayload` (to present seeds
without leaking answers, `probe-v2.js:432-448`), `runScorer` (grades a transcript against
the full payload, `:156-182`), `runScoringTrigger` + the report firewall
(`:34-101, :86-91`), and `probe.html`'s result/scoring screens (`probe.html:560-573`).

- **Option P1 — synthetic transcript → existing scorer (RECOMMENDED if built).**
  Render the sealed seeds as a static question list; collect written answers; a new submit
  endpoint formats the Q/A pairs into a synthetic user/assistant transcript, persists it,
  and calls `runScoringTrigger` (`probe-v2.js:34`). The Scorer path runs unchanged.
  **Watch-out:** `MIN_EXCHANGES_TO_SCORE = 5` (`probe-v2.js:15,41`) — a form with ≤5 seeds
  is marked *incomplete* and never scored. Either enforce ≥6 items or adjust the gate
  (a real decision, not a tweak).
- **Option P2 — direct-score, no transcript.** New endpoint feeds Q/A pairs straight to
  `runScorer` and persists reports, skipping the transcript/`runScoringTrigger` layer.
  Simpler data flow but diverges from the existing path (loses resume, the idempotent claim,
  the exchange-count gate). Not recommended — reimplements what P1 reuses.

Either way the *pedagogical* validity (§3) is the blocker, not the wiring.

---

## 5. Commonality vs divergence — can one mechanism serve both?

**Shared PATTERN, not a shared component.** Both surfaces use the same *idea*: "collect
form input → synthesize the transcript artifact the next stage already consumes → reuse the
next stage unchanged." That pattern (synthetic-transcript injection) is worth naming and
applying twice.

But everything concrete diverges:
- **Payload:** six-field design summary (free text) vs seed-answer Q/A pairs (structured).
- **Next stage:** Architect model call (`propose_curriculum`) vs Scorer model call
  (`emit_reports`).
- **Pedagogical status:** design form = *same instrument, new input surface*; probe form =
  *new instrument entirely*. This is the load-bearing difference.
- **Session lifecycle:** design mints `design`→`design_architect`; probe mints
  `probe_v2_active` and has a `MIN_EXCHANGES` scoring gate.

**Verdict:** a single reusable form *component* is unlikely to pay off — the field sets,
validation, and downstream contracts share almost nothing. Build two thin forms + two synth
endpoints that follow one shared pattern. Do NOT over-abstract a "universal intake form."

---

## 6. Open decisions for Taylor (spec-authoring)

1. **Scope this sprint:** ship the **design** form only, or both? (Recommend design-only
   first — the probe form is a new pedagogical instrument Scott must bless; design is a
   clean alternative-input.) → **design-first**
2. **Design summary synthesis:** deterministic template (Opt A) vs model shot (Opt B) vs
   synthetic user turn (Opt C)? → **A**, pending the template-drift concern below.
3. **Template-drift coupling:** if Opt A, who owns keeping the form's summary shape in sync
   with `agent_master_intake.md`'s six-field format when Scott retunes it? (Co-own? A test
   that pins the shape?)
4. **Form fidelity vs the "engaged listener" intake:** is a flat form acceptable given the
   intake's follow-ups (concrete-test probe, design-weight listening) that a form drops?
   This is the intent-vs-design question only Taylor/Scott can settle.
5. **Dark-feature dependency:** the design intake ships behind `CURRICULUM_DESIGNER_ENABLED`
   (still DARK, flip-todo #92). Does the form get built now behind the same flag, or wait
   for the flip?
6. **Probe form (if in scope):** does a static seed-answer exam count as a valid probe, and
   what happens to the `MIN_EXCHANGES_TO_SCORE=5` gate for short forms? (Scott + Taylor.)
7. **Chooser placement:** design chooser in the create modal (pre-redirect) vs on a
   dedicated post-redirect screen? Probe chooser on `probe.html` start (if in scope)?
