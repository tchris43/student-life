# SPEC — Project-mode A1/A2 cut

**Source:** shared_todos #305 (Scott, via Claude, 2026-08-20) + `shared_files`
`summit/v1/prompts/2026-08-19/_TAYLOR_ProjectMode_A1A2_Cut_Backend.md`.
**Drafted by Claude** under CLAUDE.md § "Scott-originated todos — draft the spec, tag every
gap". Scott is the intent author; Taylor rules the tags. Open questions to Scott: #308.

Tags: `[SCOTT]` pedagogy fork, only he can answer · `[TAYLOR]` technical fork (all five
ruled 2026-08-20, recorded in the PLAN) · `[ASSUMED]` filled because only one reading
survives Scott's words — left visible so it stays catchable.

---

## WHY

A project already runs a design-time chain once (Decomposer → Master-Intake →
Master-Architect) that commits the world, the arc, the archetype, and the sizing. Running
a per-session intake (Agent 1) and brief author (Agent 2) on top of that re-derives what
the gameplan already knows, through a lossy handoff. Scott's words: *"the per-session
intake + brief were friction and a lossy handoff."*

Cutting them means the session opens straight into the authored world, and the
episode-authoring that Agent 2 was doing per-session moves to where the world actually
lives — the Architect, running after the session against the world's real end state.

---

## WHAT — the two tracks

A session is a **project session** if its project has a committed master gameplan;
otherwise it is a **standalone session**. This is the same test the backend already uses
to choose `agent1` vs `agent1_returning` (`server.js:1795`) — verifiable fact, not an
assumption.

### Standalone track — UNCHANGED

Agent 1 → Agent 2 → Agent 3; A4 writes memory; A5 is the plain encoder. The only change
is that Agent 3's phase vocabulary gains **Coherence**.

### Project track — new

1. **No Agent 1, no Agent 2, no `end_intake`.** The session starts at Agent 3.
2. **Agent 3 runs solo**, reading the master gameplan directly: committed spine,
   `curriculum[session_index]`, `mastery_archetype`, the referenced decomposition, this
   session's `episode`, and the cross-session record (owned principles, learner style,
   prior-session summaries). It opens the session itself — memory callback, into today's
   episode, collects the learner's committed guess as a prediction into un-built ground —
   runs the loop, settles the bet, seals with `end_loop`. Its "author nothing" firewall is
   unchanged.
   `[TAYLOR — ruled]` The gameplan is delivered as **system context**, not as a synthetic
   first user message. A synthetic learner turn would land in the stored transcript, which
   also feeds A4's scoring and Scott's research views.
3. **After `end_loop`, a four-step chain runs:** A4 (score) → A5 (write) → Architect
   Mode 2 (author next session's episode).

### What each agent emits in project mode

- **A4 — judge only.** `score`, starting point, `reasoning`, `gaps`. It no longer emits
  `memory_summary`, `learner_style_ops`, or `fluency_gaps`. Standalone A4 is unchanged.
  (Today A4 owns all three — `server.js:5383-5412`, fired from the `end_loop` path and the
  `awaiting_close` path.)
- **A5 — sole outbound writer.** The encoding record (as today) plus `memory_summary`,
  `learner_style_ops`, `fluency_gaps`, and the new `world_state`. Shapes and consumers of
  the three relocated fields are unchanged — continuity memory reaches next session's
  Agent 3 via the cross-session record, `fluency_gaps` raises node due-ness,
  `learner_style_ops` writes `learner_style_nodes`. **A5 transcribes A4's judgment; it does
  not re-judge.** Its no-mint-of-nodes rule is unchanged.
- **Architect — gains Mode 2.** Mode 1 is the existing design-time compiler (CURATOR),
  unchanged, and now also authors session 1's episode. Mode 2 is new: a post-session,
  server-side pass that authors the next session's episode against the world's real end
  state. **No learner display in Mode 2.** Mode 2 may silently re-carve the arc for carried
  needs, and flags the Decomposer for genuinely-new material through the existing re-carve
  channel, applied next session with no live re-display.

---

## The two new contracts

### `episode` — written by the Architect, read by project Agent 3

World SCRIPT only. Positioning, calibration, and the opening are **absent** — Agent 3 does
those live.

```
{ session_index,
  world_episode,
  authored_contents { archetype, and by archetype:
      pinned_path                              (master)
      backbone                                 (produce, apply-realistic)
      question_sequence + elicitation_targets  (apply-live)
      case_walk + reveal_gates                 (case)
      lens_spec                                (analogy) },
  bet_settling_beat,        // a LOCATION, not a specific guess
  close_spec { form, scope, rubric[] },
  analogical_map [ { unit_id, rating, bridge } ],
  moves [ { unit_id, move } ] }
```

Invariants: every fact reconciles against `world_state`; every `unit_id` is a kept node in
that session's curriculum set; the rubric rests only on generated ground.

### `world_state` — written by A5, read by Architect Mode 2

The world's actual end state, by archetype: artifact stretch (master) / accreted books +
task state (produce) / situation record + what's live (apply) / case-walk position (case) /
lens correspondence map (analogy). **Persists per project and deepens across sessions.**
Replaces Agent 2's forecasted persisted world state.

`[TAYLOR — ruled]` Both live in **new columns on `projects`**, not inside the
`master_gameplan` JSON. The JSON blob would accept them without a migration
(`schemas/master_gameplan.json` is `additionalProperties: true` at both levels), but A5 and
the Architect write seconds apart in the same chain, and read-modify-write on one shared
column is a silent data-loss shape.

---

## Acceptance criteria

**AC1 — routing.** Given a project with a committed master gameplan, when a session starts,
then Agent 3 produces the first visible turn and neither Agent 1 nor Agent 2 is called and
no `end_intake` fires.

**AC2 — standalone untouched.** Given a session with no master gameplan, when it starts,
then Agent 1 → Agent 2 → Agent 3 runs exactly as today.

**AC3 — phase enum.** Given either Agent 3 variant emits a phase of Open / Develop /
Coherence / Bridge Forward / Close, when the turn is processed, then nothing rejects or
mis-handles it. *(Verifiable fact: no backend code branches on phase values at all — #242's
closing finding, re-verified in `tests/unit/posture-slot-kn.test.js:6-11`. This AC is a
regression guard, not a build.)*

**AC4 — A3 input.** Given a project session opens, when Agent 3 is called, then its system
context carries spine, `curriculum[session_index]`, `mastery_archetype`, decomposition,
`episode`, and the cross-session record — and the transcript's first row is Agent 3's
opening, not a synthetic user message.

**AC5 — A4 branch.** Given a project session closes, when A4 runs, then its emitted object
carries score / starting point / reasoning / gaps and none of `memory_summary`,
`learner_style_ops`, `fluency_gaps`.

**AC6 — A5 branch.** Given the same close, when A5 runs, then it writes the encoding record
plus `memory_summary`, `learner_style_ops`, `fluency_gaps`, and `world_state` — and the
three relocated fields land in the same tables with the same shapes they had when A4 wrote
them.

**AC7 — Mode 2.** Given A5 has written `world_state`, when Mode 2 runs, then an `episode`
for `session_index + 1` is persisted, no learner-visible output is produced, and every
`unit_id` in it is a kept node in that session's curriculum set.

**AC8 — Mode 1 unchanged.** Given a design-time Architect run, when it completes, then the
confirm-display behaves exactly as today, and it additionally authors session 1's episode.

---

## Failure cases

**F1 — next episode missing at session N+1 open.** `[SCOTT — #308 q1]` Mode 2 failed or has
not finished when the learner returns. **Recommended: block the session and retry the
authoring.** Agent 3 would technically run episode-less (it does positioning and opening
live), but it would run without the authored world — which is the thing the A1/A2 cut
trades the brief for. **Waits on Scott** — session state, silent-expensive slice.

**F2 — abandoned project session.** `[SCOTT — #308 q2]` The learner never reaches Close, so
no `end_loop`, so no A4 → A5 → Mode 2 and no next episode. **Recommended: the arc stalls**
until that session is closed. **Waits on Scott.**

**F3 — degraded A4 score.** `[SCOTT — #308 q3]` Summit's scorer degrades rather than
failing. **Recommended: Mode 2 proceeds on a degraded score with the degradation flagged on
the episode.** Building against this.

**F4 — silent re-carve visibility.** `[SCOTT — #308 q4]` `[ASSUMED]` The learner is never
told the arc was adjusted, at any point. Follows from Scott's *"may re-carve the arc
silently for carried needs"* + *"no live re-display."* Only one reading survives, but it is
tagged because "silently forever" versus "acknowledged at next open" is a pedagogy call.

**F5 — Mode 2 crashes.** Fire-and-forget, so the learner's close is unaffected. The retry
fires when the learner next visits (see PLAN, decision 2). Whichever way Scott rules F1, the
retry lives at that seam.

**F6 — A5 fails after A4 succeeded.** The learner keeps their score; continuity memory,
fluency routing, and `world_state` are all missing for that session. Because A5 now owns
all four writes in project mode, an A5 failure loses strictly more than it used to.
`[TAYLOR]` **Noted, not ruled** — A5 already has a retry-on-next-visit path
(`lib/encoding-record.js`); confirm it covers the three relocated fields and not just the
encoding record. This is the one place the A4→A5 relocation makes a failure *worse*.

**F7 — prompts not yet published.** `[TAYLOR — ruled]` The backend ships unflagged. Until
Scott publishes his five 2026-08-19 prompts, project sessions are broken — Agent 3 would run
with the current prompt, which expects an Agent-2 brief. Accepted deliberately: Summit has
no users, and standalone sessions are unaffected, so the blast radius is Scott's own
testing. **Publishing the prompts is now a prerequisite, not a follow-up.**

---

## Sourcing trail

- **Scott's exact words** — the two tracks, both contracts, all agent responsibilities, the
  deploy posture. From #305 and the `shared_files` spec.
- **Repo / verifiable fact** — no phase parser exists (`tests/unit/posture-slot-kn.test.js:6-11`);
  discriminator already present (`server.js:1795`); A4 currently owns the three memory
  fields (`server.js:5383-5412`); A5 fire-and-forget + retry pattern
  (`lib/encoding-record.js:5-16`); gameplan schema accepts additional properties
  (`schemas/master_gameplan.json`); the Architect has no post-session trigger today
  (`lib/curriculum-designer.js`).
- **`[ASSUMED]`** — F4 only.
- **Asked, not filled** — F1, F2, F3, F4 → #308.

## The honest floor

This catches decisions with a visible fork. It does NOT catch the one where the obvious
default is wrong *only* because of Scott's pedagogy — the same correlated residue the rest
of the protocol cannot reach. Taylor's own read of Scott's intent stays the floor.
