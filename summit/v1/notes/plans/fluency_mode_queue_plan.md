# Fluency Mode — Plan C, Slice 2: The Queue & Selection (the HOW)

*Plan layer (technical) · v0.1 · 2026-06-26. Author: Claude, mapped from the locked spec. Reviewed by: Taylor (pending).*

## Related docs
- **Spec:** [`../specs/fluency_mode_queue_spec.md`](../specs/fluency_mode_queue_spec.md)
- **Index:** [`../specs/fluency_mode_index.md`](../specs/fluency_mode_index.md)
- **Builds on:** slice 1 (`lib/fluency-strength.js`, the logs/migration 039), Spec B (the surface), `db.js` fluency helpers.

**Status:** the queue is a **pure ordering function over data** — testable without a server. **No new schema** (reads slice-1 logs + the built nodes). The **consolidate** queue (built nodes) ships now on slice-1 scores; the **originate** half (un-built leaves from the gameplan) is **gated on A2 (#41/#42)** and deferred. Endpoint + UI + free-selection mechanism = the drill-runtime slice. So this slice builds: the `buildQueue` function + the batch read helpers + tests.

---

## 0. Load-bearing decisions (from the spec)

- **lean-B buckets** (top → bottom): **Unknown → At-risk → Not-yet-automatic → Done.** Thresholds (`retentionFloor`, `automaticityTarget`) = Scott-tunable config.
- **No new schema** — scores derive on read from slice-1 logs; built nodes come from `db.listFluencyNodes`.
- **Originate items deferred** (A2-gated) — graceful degradation to built-only (spec AC6).
- **Free selection = runtime** — the queue exposes the full surface + the recommended order; *selecting/drilling* a chosen set is the drill-runtime/UX, not this slice.

---

## 1. Spec ↔ plan trace

| Spec AC | Mechanism |
|---|---|
| AC1 project queue ordered by buckets | `buildQueue(nodes, repsByNode, speedByNode, now, config)` (§3) |
| AC2 session queue | same `buildQueue`, caller passes the session's nodes (filtered by `source_session_id`) |
| AC3 synced views | both views read the same logs/scores → a drill updates the logs once; nothing cached |
| AC4 free selection | not built here — the surface is fully returned; selecting a set is runtime |
| AC5 originate item → Unknown bucket | originate items have no reps → `computeRetention` UNKNOWN → bucket 0 (deferred w/ A2) |
| AC6 A2 absent → built-only | `buildQueue` over `listFluencyNodes` (record) only; originate join skipped until A2 |
| AC7 Done sorts bottom, still selectable | bucket 3; the surface returns all nodes regardless of bucket |
| AC8 empty scope → empty | `buildQueue([], …)` → `[]` |
| AC9 all-Unknown → top | classify → bucket 0 |

---

## 2. Data model
**No migration.** Add the bucket thresholds to `DEFAULT_CONFIG` in `lib/fluency-strength.js`:
```
thresholds: { retentionFloor: 0.6, automaticityTarget: 0.7 }   // [SCOTT] placeholders
```
*(Deferred perf note: a `source_session_id` index on `fluency_node_traces` helps the per-session node filter — add when scale needs it, per slice 1.)*

---

## 3. The HOW

**New pure module `lib/fluency-queue.js`** (no DB — testable):
```
// bucket: 0 Unknown · 1 At-risk · 2 Not-yet-automatic · 3 Done
classify(retention, automaticity, cfg):
  if retention === UNKNOWN            → 0   // never drilled / originate item
  if retention < cfg.retentionFloor   → 1   // at-risk
  if automaticity === UNKNOWN ||
     automaticity < cfg.automaticityTarget → 2   // retained but not confirmed automatic
  return 3                                   // done

buildQueue(nodes, repsByNodeId, speedByNodeId, now, config):
  scored = nodes.map(n => {
    retention    = computeRetention(repsByNodeId[n.id] || [], now, config)
    automaticity = computeAutomaticity(speedByNodeId[n.id] || [], now, config)
    return { node: n, retention, automaticity, bucket: classify(...) }
  })
  // stable sort: bucket asc; within bucket, the "most worth it" first
  sort by (bucket asc,
           then within-bucket key:
             bucket 1 → retention asc (closest to lost first)
             bucket 2 → automaticity asc (UNKNOWN treated as -∞ → top)
             bucket 0/3 → retention asc)
  return scored
```
- Uses slice-1's `computeRetention`/`computeAutomaticity` (full-derive).
- `config.thresholds` holds the Scott-tunable floor/target.

**`db.js` batch read helpers (avoid N+1 — slice-1 review note):**
- `getFluencyRepsByNodeIds(nodeIds)` → `SELECT … WHERE node_id = ANY($1) ORDER BY created_at` → caller groups by `node_id`.
- `getFluencySpeedItemsByNodeIds(nodeIds)` → same shape.

**Assemble (the read path, thin):** fetch the scope's nodes (`listFluencyNodes` by `scope_id`; for per-session, filter to the session's nodes), batch-fetch their reps + speed items, group by node, call `buildQueue`. Originate join (gameplan ⋈ record) skipped until A2 (AC6).

---

## 4. API contracts
**None built this slice.** The queue is consumed by the drill runtime / Fluency UI (later). Slice 2 ships `buildQueue` + the read helpers; the endpoint (`GET /api/fluency/queue?scope=…`) lands with the runtime/UI. (Same posture as slice 1.)

## 5. Error handling
- Empty scope → `buildQueue([])` → `[]` (AC8). No error.
- A node with no reps / no speed items → `UNKNOWN` scores → bucket 0 (handled by `classify`).
- Read helpers return `[]`/`null` on DB error (Spec A pattern).

## 6. Test strategy (TDD the ordering)
Unit-test `lib/fluency-queue.js` against fixed data + a fixed test-config:
- `classify`: each bucket boundary (UNKNOWN→0; below floor→1; retained+low/unknown automaticity→2; retained+automatic→3).
- `buildQueue`: bucket ordering (a low-retention node outranks a not-automatic one outranks a done one); within-bucket (lowest retention first in at-risk; lowest automaticity first in not-automatic); empty → `[]`; all-unknown → all bucket 0.
Read helpers: light/in-process with a fake db (Spec A pattern).

## 7. Deferred
- **Originate items** (un-built leaves; gameplan ⋈ record) — A2-gated (#41/#42).
- **The endpoint + Fluency UI + the free-selection mechanism** — drill-runtime slice.
- **`source_session_id` index** — when per-session scale needs it.
- **The bucket thresholds' real values + the scaffolded-generation for originate** — Scott.
