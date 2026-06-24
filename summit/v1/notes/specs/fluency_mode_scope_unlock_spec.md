# Fluency Mode — Spec B: Scope & Unlock Model

*Spec layer (WHAT/WHY + acceptance/failure) · v0.1 · 2026-06-24. Author: Taylor (decisions) · transcribed by Claude. Spec B of the Fluency Mode series; covers engineering responsibilities **T3–T5** (`fluency_mode_taylor.md`). Builds on Spec A (the encoding record). Companions: `fluency_mode_index.md`, `fluency_mode_encoding_record_spec.md` (Spec A).*

**Plan (the HOW):** [`../plans/fluency_mode_scope_unlock_plan.md`](../plans/fluency_mode_scope_unlock_plan.md)

---

## Scope boundary

**This spec covers (T3–T5):** which built nodes Fluency may drill (unlock), how the drillable surface grows across a project's sessions, the partial/upgrade state, and the per-node state model.

**Out of scope (downstream):** the queue / recommended task / rep history / strength / decay (Spec C — T7–T10); the drill behavior + leaf origination (Spec C — T6/T13–T14); the *"Fluency task"* definition + the per-session vs per-project task surfaces (Spec C); billing (Spec D). **Spec B only defines which nodes are drillable and in what state.**

---

## WHY (the value / the stakes)

- Fluency may only drill what the learner **actually built** — it "physically cannot wander into un-built structure." The unlock model is the data guarantee behind that boundary.
- The surface **builds up over time**: each session adds its territory to the project's drillable set — the concrete mechanism behind "Fluency grows across the project."
- A leaf can be **honestly partial** (the structure beneath it wasn't built). Naming that state — instead of faking competence or ejecting the learner — is what lets Fluency "do its job as far as it honestly goes" (P12/P13) and upgrade later when the structure exists.
- **The stakes (Taylor):** *If we let the learner try to build on something they haven't covered yet, it defeats the whole purpose of Fluency — consolidation only works on schema the learner has genuinely built.*

---

## WHAT (the behavior contract)

- **Unlock by existence — there is no locked state.** Every node the learner engaged in a session that reached a **clean close** is **unlocked** for Fluency. A node only enters the record when it was built at a clean close (Spec A), so *a recorded node is, by definition, drillable.* The "can't wander into un-built structure" boundary is enforced by **which nodes exist in the record**, not by a lock flag. **[Scott — note this framing: no lock concept; existence = unlocked.]**
- **Thin nodes are unlocked + flagged.** A node engaged but with no clear learner phrasing is drillable and carries the `thin` flag.
- **Project surface = the cross-session union.** The nodes Fluency may drill for a project = the **union of all unlocked nodes across the project's sessions** (the project scope). For a standalone session, the surface = that session's nodes (the session scope).
- **Growth direction — never re-locks.** Later sessions **add** to and **upgrade** the surface; a node is never revoked from it. Scope is updated, never taken away.
- **Partial state.** A node may be flagged **partial** when Fluency could only take it so far because the structure beneath it wasn't built. A partial node is **still drillable** (as far as it honestly goes). A later session that builds the missing structure **upgrades** it (clears partial) at that session's close.
- **Node state model — two independent flags.** A node carries **thin** (capture-quality: no clear phrasing) and **partial** (structural-completeness: needs unbuilt structure). They are orthogonal — either, both, or neither. The node's **consolidation level / strength / decay is DERIVED from rep history (Spec C), never stored** — there is no stored "level."

---

## Acceptance criteria

1. **Given** a node the learner engaged in a session that reached a clean close, **When** the record is written, **Then** the node is in that scope's Fluency surface (drillable).
2. **Given** an engaged node with no clear learner phrasing, **When** written, **Then** it is in the surface **and** flagged `thin`.
3. **Given** two sessions in the same project that each engaged node X, **When** both close, **Then** the project surface contains **one** node X (deduped), reflecting both sessions' contributions.
4. **Given** a project, **When** Fluency reads its surface, **Then** it returns the **union of unlocked nodes across all the project's sessions**; for a standalone session, only that session's nodes.
5. **Given** an unlocked node, **When** any later session closes, **Then** the node remains in the surface — **it never re-locks.**
6. **Given** a leaf Fluency could only take so far (structure beneath unbuilt), **When** flagged, **Then** the node is `partial` and **still drillable**.
7. **Given** a partial node, **When** a later session builds the missing structure and closes, **Then** the node is **upgraded** (`partial` cleared), and prior history is retained — no re-lock, no reset.
8. **Given** any node, **When** its consolidation level / strength is needed, **Then** it is **derived from rep history**, not read from a stored field.

## Failure / edge cases

9. **Given** a node flagged both `thin` and `partial`, **When** written, **Then** both flags hold independently (no conflict — they describe different things).
10. **Given** a partial node whose missing structure is **never** built, **When** time passes, **Then** it stays `partial` + drillable indefinitely (no auto-expiry, no eject).
11. **Given** clearing `partial` depends on detecting the missing structure was built, **When** that detection isn't yet available (A2 structure not emitted — the deferred dependency), **Then** the node **stays `partial` silently** — no error, no eject; the learner keeps drilling it as far as it honestly goes, and the upgrade simply fires later once detection exists.

**Inherited from Spec A (not re-tested here):** an abandoned session — one that never reaches a clean close — writes **no record** (Spec A AC13), so none of its nodes ever enter the surface.

---

## Open items → Scott

- **Who SETS `partial`:** A5 at close, or the Fluency runtime agent at drill-time? **P12 frames partial as a drill-time discovery** (Fluency tries to consolidate a leaf and *finds* the missing structure), which points at the Fluency agent (Spec C), not A5. Taylor's lean is A5-managed. Reconcile. Either way it **depends on A2 emitting structure** (the deferred dependency from Spec A's decision B).
- **Who CLEARS `partial` (upgrade):** a later close, once the missing structure exists — A5's lane, gated on A2's structure detection.
- **No lock state:** confirm Scott is comfortable that the un-built-structure boundary is enforced by *what's in the record*, not a lock flag.
- **Upgrade-only / no re-lock** as a pedagogy stance — confirm.

## Schema delta (for the plan)

`fluency_nodes`: **drop** `is_unlocked` (always true — a node exists ⟺ it's unlocked) and `consolidation_state` (the consolidation *level* is derived per T8, so a stored field misleads); **add** `is_partial` (boolean, default false). Clean — the table is empty (feature flag off, no data).
