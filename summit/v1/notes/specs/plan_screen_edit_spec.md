# Plan-approval screen — group by movement, make it editable

**Origin:** Scott, shared-todo #315 (2026-08-24). Reply todo asking Scott the two
open pedagogy forks: #316.
**Status:** drafted by Claude per CLAUDE.md § "Scott-originated todos — draft the
spec, tag every gap". Taylor ruled the four technical forks 2026-08-24.

> **Read this first.** Scott is the intent author here. Everything below is either
> his exact words (quoted), a fact read out of the repo (cited `file:line`), or a
> tagged `[ASSUMED]` fill. Anything Claude could not source is a question in #316,
> not confident prose.

---

## WHAT

The screen the learner sees after the Architect compiles a curriculum — currently
rendered from `GET /api/projects/:id/curriculum/plan` into the `proposal_ready`
block of `public/index.html` — is rebuilt to three ends.

**1. Grouped by movement.** Each movement shows its human title (Scott: *"e.g.
'Movement 1 — Yet Now Reversal', NOT the raw unit_id"*) and, under it, its kept
cards as **cue → kernel**.

Reads, all already persisted:

| Thing | Where it lives |
|---|---|
| which movements are in the session | `gameplan.curriculum[].units` |
| movement title | `master_decomposition[].label` |
| card cue | leaf `label` |
| card kernel | leaf `canonical_text` |
| which cards the Architect dropped | `gameplan.dropped_leaf_keys` |
| which movements it dropped | `gameplan.dropped_units` |

Scott: *"The architect does not re-emit any of it (its contract points at unit_ids
only), so this is a pure frontend render off data already persisted."* Confirmed in
the repo — `decomposition` is deleted from the Architect's emittable properties
when decompose-split is on (`lib/master-gameplan-schema.js:60`).

The line being killed is the one Scott called wrong: *"Session 1 — covering
u1_yet_now_spirit_on_seed, u2_first_and_last… and 1 more"*.

**2. No Cards-Skipped section.** Dropped from the learner view. Scott: *"KEEP the
architect emitting them — Scott uses them for QA — just stop rendering them to the
learner."*

**3. Editable.**
- `×` on a **card** — removes it from the drilled set. Scott: *"Safe (leaves have
  no cross-dependencies); treat as a user-side triage override."*
- `×` on a **movement** — Scott: *"MUST be dependency-guarded. […] Do NOT ship a
  naive movement-delete."*
- a **chat box** to find and restore an existing card, kept or previously-dropped.
  Scott: *"search + un-drop, no generation."*
- Generating a brand-new card is **tabled**. Scott: *"v1 is restore-only."*

**Persistence.** Scott: *"all edits are PER-SESSION OVERRIDES. Do NOT write back
into `projects.master_decomposition` […] one learner's cut must not change the plan
for everyone."*

---

## WHY

Scott's stakes, in his words: the current screen *"leaks internal unit_ids to the
learner and hides the actual content."* A learner cannot correct a plan they cannot
read, so the approve button is a rubber stamp rather than a decision — which
defeats the confirm-or-correct loop the plan endpoint was built for
(`lib/gameplan-display.js:8-12`).

Scott explicitly disclaimed a pedagogy constraint on the mechanics: *"No pedagogy
landmine on this one — it is a display + edit UX change, build it the sensible way.
The only hard constraints are engineering-correctness […]: movement-delete must
respect the `depends_on` graph, and edits must be per-session overrides."*

---

## Acceptance criteria

1. **Given** a compiled draft gameplan, **when** the plan screen loads, **then**
   every movement is shown under its `label` and no raw `unit_id` appears anywhere
   in the rendered text.
2. **Given** a movement with kept leaves, **when** it renders, **then** each kept
   leaf appears as its `label` → its `canonical_text`.
3. **Given** `gameplan.dropped_leaf_keys` is non-empty, **when** the screen renders,
   **then** no skipped-cards list is shown — **and** the stored gameplan still
   carries `dropped_leaf_keys` unchanged (Scott's QA read is untouched).
4. **Given** a rendered plan, **when** the learner clicks `×` on a card, **then**
   that card disappears from the plan and does not appear in the session's drilled
   set after approve.
5. **Given** a movement no other movement depends on, **when** the learner cuts it,
   **then** it and its cards leave the plan.
6. **Given** a movement that others depend on (`depends_on`), **when** the learner
   cuts it, **then** the dependent movements are **named on screen** and nothing is
   applied until the learner confirms cutting them too.
7. **Given** a card the Architect dropped, **when** the learner searches for text in
   its cue or kernel and restores it, **then** it appears under its movement and is
   in the drilled set after approve.
8. **Given** any sequence of edits, **when** approve runs, **then**
   `projects.master_decomposition` is unchanged.

---

## Failure cases

- **No stored decomposition for the project.** Today this is the *live bug*, not a
  hypothetical (see PLAN 1). Render must fail soft — the learner keeps the session
  arc and the approve control, exactly as the current fetch failure does
  (`public/index.html:2296`).
- **Learner cuts every movement.** Approve must be blocked and the screen must say
  so. `buildHeadline` already has the everything-curated-away branch
  (`lib/gameplan-display.js:161`) — reuse its posture rather than inventing a
  second empty state.
- **Restore of a card whose movement was cut.** `[ASSUMED]` restoring the card
  un-cuts its movement — the alternative is a card that renders under nothing.
  Follows from Scott's grouping requirement: every card is displayed under a
  movement, so a card with no live movement has no place on the screen.
- **Edits made, then the learner keeps chatting and the Architect re-proposes.**
  `[ASSUMED]` overrides survive the re-propose and are re-applied to the new draft
  by `leaf_key` / `unit_id`; keys that no longer exist are silently discarded.
  Follows from "per-session overrides" — an override that a re-propose erases is a
  per-turn override, not a per-session one.
- **Two tabs on the same design session.** Last write wins. `[ASSUMED]` — not a new
  exposure; the draft gameplan already has this shape.

---

## PLAN — decisions

### 1. The unit_id leak is a data bug, not a render bug — no fork

`renderPlan` labels units out of `gameplan.decomposition`
(`lib/gameplan-display.js:82`), but with decompose-split on the Architect is
*forbidden* to emit `decomposition` (`lib/master-gameplan-schema.js:60`), so
`unitLabel` falls through to the raw `unit_id` every single time
(`lib/gameplan-display.js:44`). That is precisely the screen Scott photographed.

**Fix:** the plan handler (`server.js:7419`) merges the stored decomposition from
`db.getMasterDecomposition` (`db.js:2176`) into the draft before rendering. Same
read `approve` already does at `server.js:7517`.

### 2. Movement-cut: the mechanism exists, and its guard is the trap — Taylor ruled

Marking a decomposition unit `status:'skipped'` makes it **orphan-exempt and
dependency-satisfying** (`lib/master-gameplan-schema.js:118-131`, `:347`; schema
enum `verified|skipped`). So a plan whose u4 depends on a cut u3 **passes
validation silently**. Scott's "must be dependency-guarded" therefore cannot be
delegated to the validator — it is a product-level check written for this screen.

**Ruled (Taylor, 2026-08-24):** offer the cascade. Cutting a movement names its
dependents on screen (*"cutting Movement 3 also cuts 4 and 5"*) and applies nothing
until the learner confirms. Never block, never silently orphan.

### 3. Where overrides live — Taylor ruled

**Ruled:** write them into the draft's own `dropped_leaf_keys` and unit `status`,
each learner-authored entry carrying `source:'learner'`.

Why this and not a separate overrides blob: every downstream consumer already reads
these two fields — the fluency word bank takes `dropped_leaf_keys` straight through
at approve (`server.js:7576` → `db.js:3253`), and dependency validation already
honours `status` — so a separate blob would mean teaching a second consumer set the
same thing. The `source` marker is what preserves Scott's QA distinction between
*the Architect dropped this* and *the learner dropped this*.

### 4. Restore search — Taylor ruled

**Ruled:** deterministic substring match over cue + kernel, no model call. Scott
scoped it as *"search + un-drop, no generation"*, and the whole candidate set is
already on the client.

### 5. Cutting and session size — Taylor ruled

**Ruled:** a cut just shrinks the session. No re-invocation of the Architect, no
re-planning of `session_length_target_minutes`.

### 6. Scott's constraint is satisfied by where the screen sits — no fork

The screen is **pre-approve**. `sessions.gameplan` is per-session by construction,
and approve writes `projects.master_gameplan`, never `master_decomposition`
(`server.js:7555`). Applying overrides to the draft satisfies Scott's rule with no
new storage.

---

## Open — asked of Scott in #316

- **`[SCOTT]` Kernels on a pre-build screen.** Scott's example shows the answer
  (*"Meaning of Jesurun → the upright one"*). The plan endpoint's stated contract
  says the opposite — *"keeps teaching_text and canonical answers off a screen the
  learner reads before they have built anything"* (`server.js:7406`). **Flagged, not
  resolved.** Building against Scott's example (full cue → kernel) meanwhile.
- **`[SCOTT]` Weight of a restored card.** The Architect dropped it because the
  diagnostic showed the learner owns it. Building against full drill weight
  meanwhile.

Neither is in the silent-expensive slice and both are one-line reversals, so
neither blocks the build.

---

## The honest floor

Every decision above with a visible fork is either sourced or tagged. What this
does **not** catch is the decision whose obvious default is wrong *only* because of
Scott's pedagogy — the correlated residue. And per CLAUDE.md § "Layout claims need
a browser": none of the rendering claims here count as met until a real browser has
been driven at a short viewport.

---

## What the intent-check pass changed (2026-08-24)

Four contradictions with the spec above, all silent, all found by the agent pass on the
finished diff and fixed before commit. Recorded here because each one is a divergence the
next reader would otherwise re-introduce.

1. **A re-propose erased the learner's edits.** `curriculum-designer.js:1707` replaces
   `sessions.gameplan` wholesale, so the failure case "overrides survive the re-propose"
   was false: a learner who cut three cards and kept chatting watched the Architect put
   them all back, and approve promoted the un-edited plan. The persist now carries
   `learner_plan_overrides` forward.
2. **A cut movement's cards still reached the fluency deck.**
   `db.writeCanonicalFluencyNodes` walks every unit in the decomposition and filters only
   on `dropped_leaf_keys` — it never reads `status`. So cut CARDS were honoured and cut
   MOVEMENTS were not. `applyOverrides` now drops a cut movement's leaves too.
3. **The confirm dialog under-reported the cascade.** `movements[].dependents` was
   direct-only while the server cascades transitively, so on Scott's own u3→u4→u5 chain
   the learner agreed to lose one movement and lost two. `dependents` is now transitive
   and carries labels, which also stops a not-in-this-session dependent being announced
   to the learner as a raw `unit_id`.
4. **Restoring a card into a cut movement put it nowhere.** The card left
   `dropped_leaf_keys` but its movement was still unscheduled, so it was neither dropped
   nor taught. Restoring now un-cuts the owning movement (the `[ASSUMED]` above), while
   leaving the rest of the cascade cut.

**Resolved 2026-08-24 (Taylor):** a cut movement is marked **`not_covered`**, a third
status value added for this. The point is the one Taylor made in plain words — a learner
cutting a movement is *"the principle saying not to worry about material"*, an instruction
not to teach it, and nothing at all about what they know. `skipped`/`verified` assert the
opposite (the diagnostic *proved* they own it), so reusing that mark would let any later
consumer read a preference as an assessment and skip teaching something never learned.

All three marks behave identically to `checkDependencyCompleteness` — orphan-exempt and
dependency-satisfying — so nothing about validation changed. They differ only in meaning,
which is the entire reason for the split. Two sets now carry that distinction and are
exported from `master-gameplan-schema.js` so no consumer keeps a private copy:

- `UNTAUGHT_MARKS` = {verified, skipped, not_covered} — answers *"must this be taught?"*
- `MASTERY_MARKS` = {verified, skipped} — answers *"does the learner own this?"*

`legalUnitsForRepair` (`curriculum-designer.js`) now reads `UNTAUGHT_MARKS` instead of its
own duplicate of the list. Its own AUDIT comment had predicted this exact drift: *"if that
exemption ever widens, this must move with it."* Without the change, a re-propose after a
learner cut a movement would have told the Architect to go cover it again.

One thing the new test caught that review had not: a learner cutting a unit the diagnostic
had already marked `verified` was **overwriting** that mark. The verification is real
evidence about the learner; a cut is not a reason to destroy it. `applyOverrides` now only
writes `not_covered` onto a unit carrying no mastery mark, and the cut lands either way
because both marks exempt it from coverage.

## Verification actually run

- Unit: 30 tests across `plan-overrides.test.js` + `gameplan-display.test.js`.
  Counter-example proven by re-injecting the missing `status:'skipped'` mark — 2 red,
  restored — green.
- Browser (`tests/browser/plan-curation.spec.js`, chromium): 11 tests, at `SHORT`
  1280x480 and `PHONE` 390x620, wheel-driven via `expectBottomReachable`.
  Counter-example proven by removing `min-width:0` from the card's text span: the page
  scrolled sideways to 651px at a 390px viewport. Note the first attempt at that
  counter-example did NOT fail — ordinary prose wraps at spaces and hyphens, so the
  fixture needed a genuinely unbreakable token before the test pinned anything.
- Deploy gate: 2066 tests, green.
- **NOT run:** a real design session end-to-end. Every check above used a fixture plan.
  Nobody has watched a learner cut a movement on live data.
