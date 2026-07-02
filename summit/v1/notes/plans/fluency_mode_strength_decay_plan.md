# Fluency Mode — Plan C, Slice 1: Strength, Automaticity & Rep History (the HOW)

*Plan layer (technical) · v0.2 · 2026-06-25 (**resynced to Spec C slice-1 v0.2** — two derived scores, full-derive, depth excluded). Author: Claude, mapped from the locked spec. Reviewed by: Taylor (pending).*

## Related docs
- **Spec:** [`../specs/fluency_mode_strength_decay_spec.md`](../specs/fluency_mode_strength_decay_spec.md) (v0.2)
- **Index:** [`../specs/fluency_mode_index.md`](../specs/fluency_mode_index.md)
- **Builds on:** Spec/Plan A (encoding record, migration 036), Spec/Plan B (scope/unlock, migration 038), `db.js` fluency helpers.

**Status:** real testable core — the retention + automaticity functions are **pure** (a list of log rows → a score), TDD them. The *multiplier/weighting values* are Scott-tunable config placeholders; the *consumers* (the queue in slice 2, the drill runtime that appends rows) are later. Slice 1 builds: two log tables + the pure score module + append helpers + the math tests. No endpoint, no live consumer yet (flag-gated; same posture as Spec A's helpers before wiring).

---

## 0. Load-bearing decisions (from the spec)

- **Two append-only logs are the source of truth;** the two scores **derive on read** — **nothing stored on `fluency_nodes`.** (Full-derive = the scale call: one learner's logs are bounded, you only ever compute one learner's queue on demand; config tuning re-applies; no lost-update race; T8-faithful.)
- **Retention** = half-life retrievability folded from `fluency_reps` (assistance-graded `h` + Bjork bonus). **Automaticity** = recency-weighted accuracy+latency from `fluency_speed_items`. Both **unknown** when their log is empty → queue treats unknown as high priority.
- **Depth excluded** (handled upstream in Summit) — no `depth_level`, no `demonstrated_depth`.
- **Multiplier/weighting values = Scott-tunable config** placeholders — `[SCOTT]`.

---

## 1. Spec ↔ plan trace

| Spec AC | Mechanism |
|---|---|
| AC1 rep appended | `db.appendFluencyRep` → INSERT into `fluency_reps` (§2, §3) |
| AC2 speed item appended (separate) | `db.appendFluencySpeedItem` → INSERT into `fluency_speed_items` (§2, §3) |
| AC3 retention derived on read | `computeRetention(reps, now)` — pure fold over the node's reps (§3) |
| AC4 `h` grows by assistance + Bjork; fail resets | inside `computeRetention`'s fold (§3) |
| AC5 automaticity derived on read | `computeAutomaticity(speedItems, now)` — pure (§3) |
| AC6 empty log → unknown → high priority | both functions return `UNKNOWN` on empty input; queue (slice 2) sorts unknown to top |
| AC7 priority lean B | slice 2 — this slice exposes both scores; the policy is slice 2/Scott |
| AC8 config change re-applies | scores are recomputed from logs each read — no stored values to go stale |
| AC9 no score columns on nodes | migration adds **only** the two log tables (§2) |
| AC10 full history retained | both logs append-only, no prune |
| AC11 concurrent appends both retained | INSERT-only; no read-modify-write on a node score → no race |

---

## 2. Data model — migration `039_fluency_reps_strength.sql`

(036 = encoding record, 037 = demo, 038 = scope/unlock; **039** next.)

```sql
-- generative drill reps (append-only) — retention source
CREATE TABLE public.fluency_reps (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id          uuid NOT NULL REFERENCES public.fluency_nodes(id) ON DELETE CASCADE,
  drill_session_id text,                 -- nullable until the drill-runtime slice (T13)
  assistance_level text,                 -- enum values = Scott's nudge taxonomy [SCOTT]
  latency_ms       integer,
  outcome          text,                 -- shape [SCOTT]
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_fluency_reps_node_id ON public.fluency_reps(node_id);

-- speed-round items (append-only, SEPARATE) — automaticity source
CREATE TABLE public.fluency_speed_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id        uuid NOT NULL REFERENCES public.fluency_nodes(id) ON DELETE CASCADE,
  speed_round_id text,                   -- nullable until the speed-round slice
  latency_ms     integer,
  correct        boolean,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_fluency_speed_items_node_id ON public.fluency_speed_items(node_id);

-- fluency_nodes: NO new columns — both scores derive from the two logs.
```
- GRANTs: `SELECT, INSERT` to `service_role` on both (append-only). New-table GRANTs per the 2026-10-30 rule.
- **No `ALTER fluency_nodes`** — the v0.1 `half_life`/`last_rep_at`/`demonstrated_depth` columns are **gone** (full-derive; depth excluded).

---

## 3. The HOW — the score module (the testable core)

**New pure module `lib/fluency-strength.js`** (no DB — fully unit-testable; takes log rows, returns scores):

```
const UNKNOWN = null;

// AC3/AC4: retention = recall probability now, folding half_life from the reps.
computeRetention(reps /* chronological */, now, config):
  if reps is empty → return UNKNOWN
  h = config.initialHalfLife
  prevAt = reps[0].created_at
  for rep in reps:
    if isFailure(rep.outcome) → h = config.resetHalfLife
    else:
      rAtRecall = 2 ** (-(rep.created_at - prevAt) / h)              // how spaced this rep was
      maxMult = config.multiplierByAssistance[rep.assistance_level]  // cap (well-spaced)
      h *= 1 + (maxMult - 1) * spacingGain(rAtRecall, config)        // massed → ×1, spaced → ×maxMult
    prevAt = rep.created_at
  return 2 ** (-(now - lastRepAt) / h)

// AC5/AC12: automaticity = recency-weighted SPEED over the CORRECT items.
// Correctness GATES speed (Scott #3): a wrong item → 0; speed scored only among correct.
computeAutomaticity(speedItems, now, config):
  if speedItems is empty → return UNKNOWN
  for each item: w = recencyWeight(item, config); itemScore = item.correct ? latencyScore(item) : 0
  return Σ(w·itemScore) / Σ(w)
```
- **`STRENGTH_CONFIG`** = `{ initialHalfLife, multiplierByAssistance, resetHalfLife, bjork peak, automaticity recency window + latency band }` — **placeholder values, `[SCOTT]`-tunable.** No accuracy/latency blend weights — **correctness gates speed.** Structure is engineering; the numbers are Scott's.

**`db.js` helpers:**
- `appendFluencyRep({ nodeId, drillSessionId, assistanceLevel, latencyMs, outcome })` — **INSERT only** (no node update — full-derive).
- `appendFluencySpeedItem({ nodeId, speedRoundId, latencyMs, correct })` — INSERT only.
- read side (for the queue, slice 2): `getNodeReps(nodeId)` / `getNodeSpeedItems(nodeId)` (or a scope-wide fetch) → feed the pure functions. Slice 1 ships the fetch+compute path; the queue *ordering* is slice 2.

**Derive-on-read:** the queue computes both scores per node at sort time from the logs; nothing caches a score.

---

## 4. API contracts
**None new for slice 1.** Consumers are later: the **queue** (slice 2) reads logs + computes; the **drill runtime** (Scott's prompt + standalone routing, T13) calls the append helpers. Slice 1 = tables + module + helpers, no endpoint, no live caller.

## 5. Error handling
- Empty log → `UNKNOWN` → queue treats as high priority (AC6). No error path.
- Append helpers throw on DB error (Spec A pattern); fired by the drill runtime (later), fault-isolated.
- **No concurrency hazard** — appends are INSERT-only; scores derive from the immutable logs, so there's no read-modify-write to race (a key win of full-derive vs. the v0.1 stored-`h`).

## 6. Test strategy (TDD the math — real surface)
Unit-test `lib/fluency-strength.js` against a **fixed test-config** (not Scott's final numbers — test the *mechanism*; counter-examples = wrong direction):
- `computeRetention`: single clean rep → `h = initial`; `2^(−elapsed/h)` matches (`elapsed=h → 0.5`); a failed rep mid-history resets `h`; **Bjork** — a rep recalled at low retrievability yields a bigger `h` than the same rep at high retrievability; empty reps → `UNKNOWN`.
- `computeAutomaticity`: fast+correct → high; **any-wrong → 0** (correctness gates speed — the counter-example for the old blend); correct-but-slow → low; recency weighting (newer dominates); empty → `UNKNOWN`.
`db` append helpers: light/in-process with a fake db (Spec A pattern); assert INSERT-only (no node write).

## 7. Deferred
- **Slice 2:** the queue/prioritizer (T10) — order by retention + automaticity per **lean B** (Scott's exact weighting).
- **Scott (config numbers only — rulings landed `fluency_strength_rulings_scott_v1.md`):** assistance multiplier values, Bjork magnitude, the automaticity recency window + latency band, bucket thresholds — `fluency_strength_config_defaults_for_scott.md` (#50).
- **Drill runtime (T13):** standalone Fluency routing that creates drill/speed sessions + calls the append helpers.
- **Depth:** excluded (handled upstream in Summit) — no work here.
