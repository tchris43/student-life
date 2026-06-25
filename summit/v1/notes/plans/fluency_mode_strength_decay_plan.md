# Fluency Mode — Plan C, Slice 1: Strength, Decay & Rep History (the HOW)

*Plan layer (technical) · v0.1 · 2026-06-25. Author: Claude, mapped from the locked spec. Reviewed by: Taylor (pending).*

## Related docs
- **Spec:** [`../specs/fluency_mode_strength_decay_spec.md`](../specs/fluency_mode_strength_decay_spec.md)
- **Index:** [`../specs/fluency_mode_index.md`](../specs/fluency_mode_index.md)
- **Builds on:** Spec/Plan A (encoding record, migration 036), Spec/Plan B (scope/unlock, migration 038), `db.js` fluency helpers.

**Status:** this slice has a **real testable core** (the half-life math is pure logic — TDD it). The *multiplier values* are Scott-tunable config placeholders; the *consumers* (the queue in slice 2, the drill runtime that appends reps) are later. So slice 1 builds: schema + the strength module + append helpers + the math tests — no endpoint, no live consumer yet (like Spec A's helpers before the close-path wiring).

---

## 0. Load-bearing decisions (from the spec)

- **Strength = half-life retrievability**, `2^(−elapsed / half_life)`, **derived on read** — never stored as a score.
- **`half_life` updates per rep**, graded by assistance (× multiplier) + the **Bjork low-retrievability bonus**.
- **Stored per node:** `half_life`, `last_rep_at`, `demonstrated_depth`. `half_life = null` ⟺ never repped ⟺ **unknown** strength ⟺ top of queue.
- **Multiplier values / assistance levels / bonus shape = Scott-tunable config** (placeholders until Scott rules) — `[SCOTT]`.

---

## 1. Spec ↔ plan trace

| Spec AC | Mechanism |
|---|---|
| AC1 rep appended | `db.appendFluencyRep` → INSERT into `fluency_reps` (§2, §3) |
| AC2 strength derived on read | `computeRetrievability(half_life, last_rep_at, now)` — pure fn (§3) |
| AC3 rep updates half_life + last_rep_at | `applyRep(...)` computes new `half_life`; `appendFluencyRep` writes it + `last_rep_at` (§3) |
| AC4 queue orders by recall prob | the queue (slice 2) sorts nodes by `computeRetrievability` ascending — slice 1 exposes the fn |
| AC5 never-strong/zero-reps → unknown → top | `half_life = null` → `computeRetrievability` returns `UNKNOWN` → queue treats as max-urgency |
| AC6 failed/heavy rep → resets small | `applyRep` returns `config.resetHalfLife` on a failed outcome |
| AC7 full history retained | `fluency_reps` append-only, no prune |
| AC8 depth independent | `demonstrated_depth` column, separate from `half_life` |
| AC9 concurrent reps both retained | append-only INSERTs; no upsert/clobber |
| AC10 speed items stored separately | `fluency_speed_items` table, distinct from reps |

---

## 2. Data model — migration `039_fluency_reps_strength.sql`

(036 = encoding record, 037 = demo, 038 = scope/unlock; **039** next.)

```sql
-- rep history (append-only) — T7
CREATE TABLE public.fluency_reps (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id          uuid NOT NULL REFERENCES public.fluency_nodes(id) ON DELETE CASCADE,
  drill_session_id text,                 -- nullable until the drill-runtime slice (T13) creates sessions
  assistance_level text,                 -- enum values = Scott's nudge taxonomy [SCOTT]
  latency_ms       integer,
  outcome          text,                 -- shape [SCOTT]
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_fluency_reps_node_id ON public.fluency_reps(node_id);

-- speed-round items (append-only, SEPARATE — no assistance factors) — T12
CREATE TABLE public.fluency_speed_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id         uuid NOT NULL REFERENCES public.fluency_nodes(id) ON DELETE CASCADE,
  speed_round_id  text,                  -- nullable until the speed-round slice
  latency_ms      integer,
  correct         boolean,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_fluency_speed_items_node_id ON public.fluency_speed_items(node_id);

-- node strength/decay/depth state
ALTER TABLE public.fluency_nodes
  ADD COLUMN IF NOT EXISTS half_life          numeric,        -- null = never repped (unknown)
  ADD COLUMN IF NOT EXISTS last_rep_at        timestamptz,    -- anchor for decay
  ADD COLUMN IF NOT EXISTS demonstrated_depth text;           -- depth axis; levels [SCOTT]
```
- GRANTs: `SELECT, INSERT` to `service_role` on both new tables (append-only); `fluency_nodes` already has UPDATE (for `half_life`/`last_rep_at`). New-table GRANTs per the 2026-10-30 rule.
- `half_life` numeric (days). `null` is the unknown sentinel — drives AC5/AC6.

---

## 3. The HOW — the strength module (the testable core)

**New pure module `lib/fluency-strength.js`** (no DB — fully unit-testable):

```
const UNKNOWN = null;

// AC2/AC5: recall probability now. null half_life → UNKNOWN.
computeRetrievability(halfLife, lastRepAt, now):
  if halfLife == null || lastRepAt == null → return UNKNOWN
  elapsedDays = (now - lastRepAt) / DAY
  return 2 ** (-elapsedDays / halfLife)

// AC3/AC6: new half_life after a rep. config holds the [SCOTT] numbers.
applyRep(prevHalfLife, prevLastRepAt, repTime, assistanceLevel, outcome, config):
  if outcome is failure → return config.resetHalfLife
  if prevHalfLife == null → return config.initialHalfLife[assistanceLevel]   // first rep
  rAtRecall = computeRetrievability(prevHalfLife, prevLastRepAt, repTime)     // how overdue
  mult = config.multiplierByAssistance[assistanceLevel] * bjorkBonus(rAtRecall, config)
  return prevHalfLife * mult
```
- **`STRENGTH_CONFIG`** = `{ initialHalfLife, multiplierByAssistance, resetHalfLife, bjork params }` — **placeholder values, `[SCOTT]`-tunable.** The module's *structure* is engineering; the *numbers* are Scott's.
- **`bjorkBonus`**: larger when `rAtRecall` is low (recalling a nearly-forgotten node strengthens it more) — the desirable-difficulty upgrade.

**`db.js` helpers (write side):**
- `appendFluencyRep({ nodeId, drillSessionId, assistanceLevel, latencyMs, outcome })` — INSERT the rep, then UPDATE the node's `half_life` (via `applyRep`) + `last_rep_at`. (Read the node's current `half_life`/`last_rep_at`, apply, write back.)
- `appendFluencySpeedItem({ nodeId, speedRoundId, latencyMs, correct })` — INSERT only.
- `getNodeStrength(nodeId)` / the queue read — return `computeRetrievability` from the node's stored `half_life` + `last_rep_at`.

**Derive-on-read:** the queue (slice 2) computes retrievability per node at sort time; nothing stores the current strength.

---

## 4. API contracts
**None new for slice 1.** Consumers are later: the **queue** (slice 2) reads strength; the **drill runtime** (Scott's Fluency prompt + standalone routing, T13) calls `appendFluencyRep`. Slice 1 ships the schema + module + helpers with no endpoint and no live caller (flag-gated feature; same posture as Spec A's helpers before wiring).

## 5. Error handling
- `half_life = null` → `UNKNOWN` sentinel → queue treats as max-urgency (AC5/AC6). No error path.
- Append helpers throw on DB error (Spec A pattern), fired by the drill runtime (later) which fault-isolates.
- `applyRep` concurrency: a node's `half_life` update is read-modify-write; at single-learner v1 scale serial drilling makes races unlikely. If concurrency ever matters, recompute `half_life` from the full `fluency_reps` history (a fold) instead of incremental update — note, don't build now.

## 6. Test strategy (TDD the math — real surface, unlike Spec B)
Unit-test `lib/fluency-strength.js` against a **fixed test-config** (not Scott's final numbers — we test the *mechanism*, counter-examples = wrong direction):
- `computeRetrievability`: `h=4, elapsed=4d → 0.5`; `elapsed=8d → 0.25`; `h=null → UNKNOWN`.
- `applyRep`: minimal-assistance → `h` grows ×base; failed → `h = resetHalfLife`; first rep → `initialHalfLife`; **Bjork** → recalling at low retrievability yields a *bigger* `h` than at high retrievability (same assistance).
- edges: zero reps → UNKNOWN; a never-strong node sorts above a fresh strong one.
`db` append helpers: light/in-process with a fake db (Spec A pattern).

## 7. Deferred
- **Slice 2:** the queue/prioritizer (T10) — order by retrievability + the depth/deepen weighting.
- **Scott:** multiplier values, assistance levels, "success"/"confirmed-strong" defs, speed→strength, the depth ladder + deepen-vs-review policy.
- **Drill runtime (T13):** standalone Fluency routing that creates drill sessions + calls `appendFluencyRep`.
- **Depth deepen-queue:** the #1 fast-follow once retention core is validated.
