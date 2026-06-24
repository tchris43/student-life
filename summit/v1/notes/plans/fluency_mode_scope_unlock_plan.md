# Fluency Mode — Plan B: Scope & Unlock Model (the HOW)

*Plan layer (technical) · v0.1 · 2026-06-24. Author: Claude, mapped from the locked spec. Reviewed by: Taylor (pending).*

## Related docs
- **Spec:** [`../specs/fluency_mode_scope_unlock_spec.md`](../specs/fluency_mode_scope_unlock_spec.md)
- **Index:** [`../specs/fluency_mode_index.md`](../specs/fluency_mode_index.md)
- **Builds on:** Spec/Plan A (the encoding record), migration 036, `lib/encoding-record.js`, `db.js` fluency helpers.

**Status:** Spec B is mostly a *state-model cleanup + one new flag*; the unlock model is already realized by Spec A (a node exists ⟺ it's unlocked). The partial **write logic** (set/clear) is **deferred** — it needs Scott's prompts + A2's structure (decision B). This plan builds the schema + read side; the write side lands with its consumers.

---

## 0. Load-bearing decision (confirmed by Taylor 2026-06-24)

The node state model = **two orthogonal flags `is_thin` + `is_partial`**; consolidation level/strength/decay are **derived** from rep history (T8), never stored. Therefore: **drop `is_unlocked`** (always true) and **drop `consolidation_state`** (a stored level misleads vs. T8); **add `is_partial`**.

---

## 1. Spec ↔ plan trace

| Spec AC | Mechanism |
|---|---|
| AC1 engaged → in surface | No new work — Spec A writes the node; it exists ⟺ unlocked. `db.listFluencyNodes({scopeId})` returns it (§3). |
| AC2 thin → in surface + flagged | `is_thin` already written by A5 (Spec A). |
| AC3 two sessions same project → one node | Existing UPSERT dedup on `(scope_id, node_key)` (Spec A). |
| AC4 surface = cross-session union | `listFluencyNodes({scopeId})` returns all nodes for the scope = the union (project) / the session's nodes (standalone). §3 |
| AC5 never re-locks | No code revokes a node; nothing to build (absence of a lock state). |
| AC6 partial leaf still drillable | `is_partial` flag (§2); it does not gate the surface read. |
| AC7 upgrade clears partial, history retained | **Deferred** — A5 clears `is_partial` at a later close (needs A2 structure). §4 |
| AC8 strength derived, not stored | Enforced by **removing** `consolidation_state` (§2); strength is Spec C's derived computation. |
| AC9 thin + partial independent | Two separate boolean columns (§2). |
| AC10 partial-forever stays drillable | No expiry logic; `is_partial` just stays true. |
| AC11 partial-clear detection unavailable → stays partial silently | The auto-upgrade simply doesn't fire (no code path until A2); the node remains drillable. §4 |

---

## 2. Data model

**Migration:** `038_fluency_scope_unlock.sql` (036 = encoding record, 037 = demo taste_variant; 038 next). Altering an existing table → **no new GRANTs** (cf. the 2026-10-30 rule applies to *new* tables; `fluency_nodes` already has service-role grants).

```sql
ALTER TABLE public.fluency_nodes DROP COLUMN IF EXISTS is_unlocked;
ALTER TABLE public.fluency_nodes DROP COLUMN IF EXISTS consolidation_state;
ALTER TABLE public.fluency_nodes ADD COLUMN IF NOT EXISTS is_partial boolean NOT NULL DEFAULT false;
```
- **Safe because the table is empty** (feature flag off, no rows) — no backfill, no data loss.
- `is_partial` default `false`: a freshly recorded node is complete until something flags it partial.

---

## 3. The HOW — read side (build now)

**`db.js` `listFluencyNodes({ scopeId })`** — update the SELECT + camelCase mapping: **remove** `consolidation_state` + `is_unlocked`; **add** `is_partial` (→ `isPartial`). This is coupled with the migration (the current SELECT names the dropped columns → must land together).

```
.select('id, node_key, parent_node_key, type, is_thin, is_partial, created_at, updated_at')
```

**The Fluency surface IS this read.** `listFluencyNodes({ scopeId })` already returns every node for the scope = the project union (scope_id = projectId) or the session's nodes (scope_id = sessionId). Spec B adds **no new endpoint** — Fluency Mode (Spec C) is the consumer, and it reads through this helper.

**`lib/encoding-record.js`** — no change needed: `upsertFluencyNode` already omits the dropped columns (used their defaults). It does not write `is_partial` yet (default false on insert) — correct, since the set/clear logic is deferred (§4).

---

## 4. The HOW — write side (DEFERRED, gated)

The partial **set** and **clear/upgrade** are not built here:
- **SET `is_partial=true`** — happens when Fluency hits a hollow branch. **Open (Scott):** A5 at close vs. the Fluency runtime agent at drill-time (P12 → drill-time). Spec C / Scott's prompt.
- **CLEAR `is_partial=false` (upgrade)** — at a later close once the missing structure exists. A5's lane, **gated on A2 emitting structure** (`type`/`depends_on`) — the same deferred dependency as Spec A's decision B.
- When that logic lands, `upsertFluencyNode` gains an `isPartial` param (so the UPSERT payload can set/clear it; today it omits the column so a re-run preserves whatever's there). Trace it then.

**AC11 degradation** is the *absence* of this path: until A2 detection exists, no upgrade fires and the node stays partial + drillable — no error, no eject.

---

## 5. API contracts & error handling
- **API:** none new. The surface read is the existing `listFluencyNodes` (internal helper, consumed by Spec C).
- **Errors:** the migration runs on an empty table (no failure surface). The read helper already returns `null`/`[]` on DB error (Spec A pattern). No new error paths.

---

## 6. Test strategy
- **Inherited (already green):** unlock-by-existence (a recorded node appears in `listFluencyNodes`) and cross-session dedup-as-union are covered by Spec A's tests (`encoding-record.test.js` AC1/AC2/AC10 + the two-sessions-one-node test).
- **Adjust:** the Spec A fake-db `listFluencyNodes` already omits `consolidation_state`/`is_unlocked`; after the real SELECT change, no test breaks. Add `isPartial` to the fake's returned shape for parity.
- **New (light):** a surface test — `listFluencyNodes({scopeId})` returns both nodes for a project scope (the union); `is_partial` defaults false; `thin` and `partial` are independent. These are mostly schema/mapping checks.
- **Not tested yet:** the partial set/clear logic (deferred §4).

## 7. Deferred (to Scott / A2 / Spec C)
- Partial **set** (Fluency runtime, P12) + **clear/upgrade** (A5 at close) — needs A2 structure.
- The surface **filtering / queue / recommended task** — Spec C (T7–T10).
- A `source_session_id` index on `fluency_node_traces` for the per-session task surface — add when Spec C builds that query.
