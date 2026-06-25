# Fluency Mode — Plan B: Scope & Unlock Model (the HOW)

*Plan layer (technical) · v0.2 · 2026-06-24, **revised 2026-06-25 per Scott's rulings** (`fluency_scope_unlock_rulings_scott_v1.md`). Author: Claude, mapped from the locked spec. Reviewed by: Taylor (pending).*

## Related docs
- **Spec:** [`../specs/fluency_mode_scope_unlock_spec.md`](../specs/fluency_mode_scope_unlock_spec.md)
- **Index:** [`../specs/fluency_mode_index.md`](../specs/fluency_mode_index.md)
- **Builds on:** Spec/Plan A (the encoding record), migration 036, `lib/encoding-record.js`, `db.js` fluency helpers.

**Status:** what Spec B **builds** is the *state-model cleanup* (migration 038 — **done + applied**) — drop `is_unlocked`/`consolidation_state`, add `is_partial`, and the `listFluencyNodes` projection. What Spec B **defines but does not build** is the *surface composition* (the master gameplan annotated by the record) and the *partial write-logic* (set/clear) — those are **Spec C + close-path work, gated on the A2 structure edits** (stable ids #41, `type` #42). Per Scott, the **schema delta stands** — no code change from the revision; only this framing updates.

---

## 0. Load-bearing decision (Taylor 2026-06-24, affirmed by Scott 2026-06-25)

Node state = **two orthogonal flags `is_thin` + `is_partial`**; consolidation level/strength/decay are **derived** from rep history (T8), never stored. So: **drop `is_unlocked`** (treatment is derived from record-membership + trunk/leaf type, not a stored lock) and **drop `consolidation_state`** (a stored level misleads vs. T8); **keep `is_partial`** (stored — a hollow leaf is a drill-time discovery, not graph-computable).

---

## 1. Spec ↔ plan trace

| Spec AC | Mechanism | Where |
|---|---|---|
| AC1 built node → consolidate | in the surface = gameplan ⋈ record; the *built* side = `listFluencyNodes` | Spec C composes; A2-gated |
| AC2 un-built leaf under built trunk → originate | the *gameplan* side of the surface (record has nothing there) | Spec C; A2-gated |
| AC3 built node, no phrasing → `thin` | `is_thin`, written by A5 (Spec A) | built |
| AC4 surface = gameplan annotated by union of built nodes | join gameplan principles ⋈ built nodes (`listFluencyNodes` = built side) | Spec C; A2-gated |
| AC5 never re-locks | no code revokes a node — nothing to build | n/a |
| AC6 drill discovers gap → Fluency sets `partial` | the Fluency runtime sets `is_partial` at drill-time | Spec C (deferred) |
| AC7 later close finds structure → server clears `partial` | a **server-side** check in the close path (not A5) | close-path (deferred), A2-gated |
| AC8 un-built trunk → surfaces flagged (fallback) | trunk with no built record → surfaced + flagged; no machinery | Spec C; A2-gated |
| AC9 strength derived, not stored | enforced by *removing* `consolidation_state` | built (038) |
| AC10 `thin` + `partial` independent | two separate boolean columns | built (038) |
| AC11/12 partial-forever / clear-detection unavailable | absence of the upgrade path until A2; node stays partial + drillable | deferred |

**The built footprint of Spec B is small** (the schema + the projection); most of the surface/treatment lands in Spec C and is gated on A2.

---

## 2. Data model — DONE (migration `038_fluency_scope_unlock.sql`, applied)

```sql
ALTER TABLE public.fluency_nodes DROP COLUMN IF EXISTS is_unlocked;
ALTER TABLE public.fluency_nodes DROP COLUMN IF EXISTS consolidation_state;
ALTER TABLE public.fluency_nodes ADD COLUMN IF NOT EXISTS is_partial boolean NOT NULL DEFAULT false;
```
Safe — `fluency_nodes` is empty (flag off). **Scott affirms this delta stands.** No further Spec B migration.

---

## 3. The HOW — read side (DONE)

**`db.js listFluencyNodes({ scopeId })`** returns the scope's **built nodes** (the record) with `is_partial` (not the dropped columns):
```
.select('id, node_key, parent_node_key, type, is_thin, is_partial, created_at, updated_at')
```

**Important correction (Scott #1): this is NOT the whole surface.** `listFluencyNodes` returns only the **built/record** side. The **drillable surface = the master gameplan ⋈ this record** (built → consolidate; un-built leaf under built trunk → originate; un-built trunk → flagged fallback). That **join is a Spec C read**, gated on the A2 structure edits (the gameplan's stable ids + `type`). Spec B's job is just to expose the *built* side correctly — which it does.

**`lib/encoding-record.js`** — unchanged: `upsertFluencyNode` omits the dropped columns and doesn't write `is_partial` (default false); correct, since the write-logic is deferred (§4).

---

## 4. The HOW — partial write-logic (DEFERRED, gated)

- **SET `is_partial=true`** — the **Fluency runtime** sets it at **drill-time** when drilling discovers a leaf needs un-built structure (Scott #4; P12). → **Spec C.** Depends on A2 structure to detect the gap.
- **CLEAR `is_partial=false`** — **server-side in the close path** at a later close, when the previously-missing structure has entered the record (Scott #4 — *not* an A5 prompt judgment; history retained, no reset). → **close-path work**, gated on A2 structure.
- When these land, `upsertFluencyNode` (or a dedicated `setFluencyNodePartial`) gains the ability to write `is_partial`; today it omits the column so re-runs preserve it.

**AC11/12 degradation** = the *absence* of the clear path until A2: the node stays `partial` + drillable, no error, **no eject**.

---

## 5. API contracts & error handling
- **API:** none new in Spec B. The surface read (gameplan ⋈ record) is a Spec C concern.
- **Errors:** migration ran on an empty table; `listFluencyNodes` returns `null`/`[]` on DB error (Spec A pattern). No new paths.

---

## 6. Test strategy
- **Built + green:** the `listFluencyNodes` projection change + fake-db parity are covered (full suite green); unlock-by-record-membership + cross-session dedup are exercised by Spec A's tests.
- **Deferred:** the surface *composition* (gameplan ⋈ record) tests land with Spec C; the partial set/clear tests land with their consumers.

## 7. Deferred (to Spec C / close-path / A2)
- The **surface composition** (gameplan ⋈ record; consolidate/originate/flagged-fallback) — Spec C, gated on A2 (#41 ids, #42 `type`).
- Partial **set** (Fluency runtime) — Spec C; partial **clear** (server-side at close) — close-path; both A2-gated.
- A `source_session_id` index on `fluency_node_traces` for the per-session surface — add when Spec C builds that query.
