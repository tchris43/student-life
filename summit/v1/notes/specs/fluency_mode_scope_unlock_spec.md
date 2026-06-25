# Fluency Mode — Spec B: Scope & Unlock Model

*Spec layer (WHAT/WHY + acceptance/failure) · v0.2 · 2026-06-24, **revised 2026-06-25 per Scott's rulings** (`fluency_scope_unlock_rulings_scott_v1.md`). Author: Taylor (decisions) · transcribed by Claude. Covers engineering responsibilities **T3–T5** (`fluency_mode_taylor.md`). Builds on Spec A (the encoding record). Companions: `fluency_mode_index.md`, `fluency_mode_encoding_record_spec.md` (Spec A).*

**Plan (the HOW):** [`../plans/fluency_mode_scope_unlock_plan.md`](../plans/fluency_mode_scope_unlock_plan.md)

---

## Scope boundary

**This spec covers (T3–T5):** the **drillable surface** (what Fluency may work on), how per-node *treatment* (consolidate / originate / partial) is derived, how the surface grows across a project's sessions, and the per-node state flags.

**Out of scope (downstream):** the queue / recommended task / rep history / strength / decay (Spec C — T7–T10); the drill behavior + the leaf-origination *mechanics* (Spec C — T6/T13–T14); the *"Fluency task"* definition + the per-session vs per-project task surfaces (Spec C); billing (Spec D).

---

## WHY (the value / the stakes)

- Fluency may only work **within structure the learner has the foundation for** — it cannot wander into un-built structure. That boundary is governed by **trunk/leaf type + what's actually built**, not by a lock flag.
- The surface is the project's **gameplan, annotated by what the learner built**: built nodes get **consolidated**; un-built leaves under built trunks can be **originated** (scaffolded generation, P8). It **grows across the project** as more gets built — the mechanism behind "Fluency builds up over time."
- Honest at the edge + **never eject** (P12/P13): when a leaf needs structure that isn't there, Fluency works it best-effort, **flags it**, and **never presents hollow structure as solid** — rather than faking competence or sending the learner back into a paid session.
- **The stakes (Taylor):** *If we let the learner try to build on something they haven't covered yet, it defeats the whole purpose of Fluency — consolidation only works on schema the learner has genuinely built.*

---

## WHAT (the behavior contract)

- **The surface = the master gameplan, annotated by the record** (Scott #1). The drillable surface for a project is the **master gameplan** — every principle, with its **stable id + trunk/leaf `type`** (from the A2 edits) — **annotated by the encoding record** (which principles the learner actually built). It is **not** the record alone; the record stays built-only (Spec A engagement rule unchanged) but is no longer *the surface*.
- **Per-node treatment is derived from built-status + trunk/leaf type** (not a lock flag):
  - **Built node → consolidate.**
  - **Un-built leaf under a built trunk → originate** (scaffolded generation, P8 — pulled from the **gameplan**, since the record has nothing there yet).
  - **Un-built trunk/branch → still surfaces, flagged** (Scott #2). Summit builds every trunk in-session, so this is a **failure fallback, not architecture**: Fluency works it **best-effort in place**, **never ejects**, and **flags it so it can never count as consolidated and hollow is never shown as solid** — a conscious relaxation of P11. *Do not build machinery for this case; prevention lives upstream in Summit.*
- **Thin nodes** (built, but no clear learner phrasing) → drillable + `thin`.
- **Cross-session, never re-locks** (Scott #3). The surface grows as more of the gameplan gets built; scope is only **added to or upgraded, never revoked.** "Never re-locks" is about **drillability** (scope), *not* strength — a node stays drillable forever even as its strength decays (Spec C). **Scope ⟂ strength.**
- **Partial state** (Scott #4):
  - **SET by the Fluency runtime at drill-time** — when drilling a leaf *discovers* it needs structure that isn't built (P12; A5 at close hasn't drilled it, so only drilling reveals a hollow/unsupported leaf).
  - **STORED** (`is_partial` boolean) — a nominally-built-but-hollow leaf isn't graph-computable, so the discovery must be persisted, not re-derived.
  - **CLEARED automatically server-side at a later close** — when the previously-missing structure has entered the record (history retained, no reset, AC7; gated on A2 structure, AC12). The close handles the *clear*, not the set; it's a **server-side check, not an A5 prompt judgment.**
- **No eject — general stance** (Scott #5): Fluency **never** sends the learner back into a paid Summit session; it does its job as far as it honestly goes, in place. (Reinforced by billing — Fluency is free once a paid session unlocks it.)
- **Node state flags:** `thin` + `is_partial`, orthogonal (either, both, neither). Consolidation level / strength / decay are **derived from rep history (Spec C), never stored.**

---

## Acceptance criteria

1. **Given** a built node (present in the record) in the project's gameplan, **When** Fluency reads the surface, **Then** it appears for **consolidation**.
2. **Given** an **un-built leaf** under a **built trunk** in the gameplan, **When** Fluency reads the surface, **Then** it appears for **origination** (drawn from the gameplan, not the record).
3. **Given** a built node with no clear learner phrasing, **When** written, **Then** it is drillable **and** flagged `thin`.
4. **Given** a project, **When** Fluency reads its surface, **Then** it is the **master gameplan annotated by the union of built nodes across all the project's sessions** (standalone → the session's own gameplan + its built nodes).
5. **Given** a built node, **When** any later session closes, **Then** it remains drillable — **never re-locks** (drillability, not strength).
6. **Given** a leaf Fluency drills and discovers it needs un-built structure, **When** that happens, **Then** the **Fluency runtime sets `partial`**; the node stays drillable (best-effort), and the learner is **never ejected**.
7. **Given** a `partial` node, **When** a later session's close finds the missing structure now in the record, **Then** the **server clears `partial`** — history retained, no reset.
8. **Given** an **un-built trunk/branch** (the upstream-failure case), **When** the surface is read, **Then** it **still surfaces, flagged** — worked best-effort, never ejected, and never counted as consolidated or shown as solid.
9. **Given** any node, **When** its consolidation level / strength is needed, **Then** it is **derived from rep history**, not read from a stored field.

## Failure / edge cases

10. **Given** a node flagged both `thin` and `partial`, **When** written, **Then** both flags hold independently (they describe different things).
11. **Given** a `partial` node whose missing structure is **never** built, **When** time passes, **Then** it stays `partial` + drillable indefinitely — no auto-expiry, **no eject**.
12. **Given** clearing `partial` depends on detecting the missing structure was built, **When** that detection isn't yet available (A2 structure not emitted — the deferred dependency), **Then** the node **stays `partial` silently** (no error, no eject; still drillable), and the clear fires later once detection exists.

**Inherited from Spec A:** the record stays **built-only** (only nodes the learner engaged at a clean close are recorded — Spec A AC1/AC13). The surface adds the *gameplan* on top of that, so un-built principles surface for origination/fallback — but the *record* never gains un-built nodes.

---

## Scott's rulings (resolved 2026-06-25)

All four "Open items → Scott" are resolved in `fluency_scope_unlock_rulings_scott_v1.md` and folded above:
- **Surface = gameplan annotated by record** (not existence=unlocked) — built→consolidate, un-built-leaf→originate, un-built-trunk→surface-flagged-fallback. (Scott #1, #2)
- **Upgrade-only, never re-locks** — confirmed; scope ⟂ strength. (Scott #3)
- **`partial`:** Fluency runtime **sets** at drill-time; **stored**; **server clears** at a later close. No structural pre-flag. (Scott #4)
- **No eject, ever.** (Scott #5)

---

## Schema delta (for the plan)

**Stands as built (migration 038 — Scott affirms).** `fluency_nodes`: `is_unlocked` and `consolidation_state` **stay dropped** (treatment is *derived* from record-membership + trunk/leaf type, not stored); `is_partial` **kept** (stored, set by Fluency at drill-time). No new migration for Spec B.

**Dependency:** the gameplan-annotated surface + the trunk/leaf treatment rest on the **A2 structure edits** — stable principle ids + the `type` field — tracked as Taylor todos **#41** (id scheme) and **#42** (`type`). The composition of the surface (gameplan ⋈ record) is a **Spec C** read, gated on A2.
