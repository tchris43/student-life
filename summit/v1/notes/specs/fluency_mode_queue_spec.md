# Fluency Mode — Spec C, Slice 2: The Queue & Selection

*Spec layer (WHAT/WHY + acceptance/failure) · v0.1 · 2026-06-25. Author: Taylor (decisions) · transcribed by Claude. Second slice of **Spec C** (the consolidation runtime); covers **T10** (the prioritized queue). Builds on slice 1 (the scores) + Spec B (the surface). Companions: `fluency_mode_index.md`, `fluency_mode_strength_decay_spec.md` (slice 1), `fluency_mode_scope_unlock_spec.md` (Spec B), `fluency_mode_taylor.md` (T10).*

---

## Scope boundary

**This slice covers (T10):** turning the per-node scores into a **prioritized "what's due" list** over the drillable surface, the **per-project and per-session** views, and **learner free-selection** of any node or group to review.

**Out of scope:** the drill **runtime** — how many nodes a session drills, what a "drill task" is, and the scaffolded-generation *mechanics* for originating leaves (P8) — that's a later slice + Scott's Fluency prompt; the scores themselves (slice 1); billing (Spec D).

---

## WHY (the value / the stakes)

- The queue makes the two scores **actionable** — it tells the learner what's worth practicing *now*: first what they're about to forget (retention), then what isn't automatic yet (automaticity).
- But it **never forces.** Fluency is unmetered (T10); the learner stays in control and can review anything they choose.
- **The stakes (Taylor):** *If the recommendation is wrong, we send the learner to spend valuable time in the wrong place. If the learner can't freely choose, we've given them homework — which can block crucial test prep on a specific topic they need.*

---

## WHAT (the behavior contract)

- **The drillable surface** = **built nodes** (the record → *consolidate*: material the learner is familiar with) **+ un-built leaves under built trunks** (from the gameplan → *originate*: material *adjacent* to what they know, reachable by scaffolded generation). *The originate half comes from the gameplan and is **gated on the A2 structure edits** (#41 stable ids, #42 trunk/leaf `type`).*
- **Prioritized order — lean B, in buckets (top = highest priority):**
  1. **Unknown** — never drilled / never speed-tested (incl. un-built leaves) → surface to introduce/measure.
  2. **At-risk** — retention below the floor → ordered by lowest retention. *Don't lose built schema.*
  3. **Not-yet-automatic** — retained but automaticity below target → ordered by lowest automaticity. *The consolidation work.*
  4. **Done** — retained **and** automatic → bottom (low priority), but still selectable.
  The **retention floor** and the **automaticity "good-enough" target** are the bucket thresholds → **[SCOTT].**
- **Two synced scopes:** the queue is available **per-project** (the cross-session union of the project's drillable nodes) **and per-session** (a session's nodes). Both are first-class. They share node state — drilling a node updates its scores once, and **both views reflect it** (a per-session drill affects the per-project queue and vice versa).
- **Free selection — the queue recommends, it does not constrain.** The learner may select **any node or group** from the surface and review exactly that set, **ignoring queue order.** There is no forced sequence, no lockout, no "come back on day 4."
- **Prioritizer, not gatekeeper** (T10): the queue is a recommendation surface; it never bars access to any node.

---

## Acceptance criteria

1. **Given** a project scope, **When** the queue is requested, **Then** it returns the drillable surface ordered by the lean-B buckets (Unknown → At-risk → Not-yet-automatic → Done).
2. **Given** a session scope, **When** the queue is requested, **Then** it returns the same, scoped to that session's nodes.
3. **Given** a node is drilled and its score changes, **When** either the project or the session view is re-read, **Then** both reflect the change (shared node state — synced).
4. **Given** the learner selects an arbitrary node or group from the surface, **When** they choose to review it, **Then** they can drill exactly that set, regardless of queue order.
5. **Given** an un-built leaf (an originate item), **When** the surface is built, **Then** it appears in the queue in the **Unknown** bucket (never drilled → top), to be introduced.
6. **Given** the A2 structure (gameplan trunk/leaf type + stable ids) is **not yet available**, **When** the queue is built, **Then** it **gracefully degrades to built nodes only** — originate items are omitted until A2 lands; the consolidate queue works fully.
7. **Given** a node is "Done" (retained + automatic), **When** the queue is ordered, **Then** it sorts to the bottom **but remains selectable** (the learner can still choose to review it).

## Failure / edge

8. **Given** a learner with no drillable nodes yet (fresh project), **When** the queue is requested, **Then** it returns empty (or only originate items, once A2 is available) — no error.
9. **Given** every score for a node is **Unknown** (never drilled), **When** ordered, **Then** it sits in the top (Unknown) bucket — the queue prioritizes gathering data over leaving it unmeasured.

---

## Open items → Scott

- **The bucket thresholds:** the **retention floor** (below which a node is "at-risk") and the **automaticity target** (above which it's "automatic enough").
- **Scaffolded generation for originate items** (P8) — introducing an un-built leaf via constrained generation. Its mechanics belong to the drill-runtime slice + the Fluency prompt; the queue only *surfaces* the item.

---

## Build notes (for the plan)

- **No new schema.** The queue reads slice-1's logs (for scores) + the surface. Built nodes come from `db.listFluencyNodes` (by `scope_id`); the **per-session** view filters by the session's nodes (via `fluency_node_traces.source_session_id` — a `source_session_id` index, flagged in slice 1, helps here). Originate items come from the **gameplan ⋈ record** join (Spec B, A2-gated).
- **Sequencing:** the **consolidate** queue (built nodes ordered by lean-B) can ship now on slice-1 scores; the **originate** half waits on A2 (#41/#42). Free-selection + the two scopes apply to both.
- **Scores derived on read** (slice 1) — the queue computes retention + automaticity per node at sort time; nothing cached.
