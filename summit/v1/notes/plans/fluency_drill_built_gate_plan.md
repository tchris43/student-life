# Plan — Fluency drill "built-gate" (todo #134 follow-on)

**Date:** 2026-07-18 · **Author:** Taylor (decisions) / Claude (write-up)
**Tier:** modification to a load-bearing pedagogy path (drill queue) → pseudocode-with-inline-contract, no standalone spec.

## Problem (diagnosed 2026-07-18)

"Fluency memory is still failing." A real drill (scope `9bf07a71`, an LED-display sales course)
opened with the coach asking "what's Unit 1 about?" for every node — acting like it had never
heard of the material, even though the Architect word bank (`u1` = "LED display fundamentals",
canonical text + reasoning) is in the DB.

Root cause is NOT persistence (that was #134's migration 047/049 work) and NOT the trace-render
path (that was #124). It is the **queue's notion of drillable**:

- `buildQueue` ranks by **retention**, computed from **reps** ([fluency-queue.js:22](../../lib/fluency-queue.js#L22)).
- A learner *building* a node writes a **trace**, not a rep. So every node reads
  `retention = UNKNOWN → bucket 0 → top priority`, whether or not the learner ever built it.
- The queue therefore floats **canonical-only word-bank nodes the learner never built** to the
  top. On those, the agent has no trace → scaffolds a cold "produce it yourself" — the exact
  generation→exposure inversion (#124) the whole design forbids.

Verified in the live scope: the 10 nodes the failing drill surfaced (`u1`, `u1_led_types`,
`u1_cabinet`, `u2_*`, `u3_*`) all have **0 traces**; traces exist only on *other* leaves
(`u1_brightness`, `u1_pixel_pitch`, …) the queue didn't reach in its top-10.

## Behavior contract (Taylor-ruled 2026-07-18)

**Drillable ⟺ the learner has generated on it.**

- **A1** — Scope with traced + canonical-only nodes → queue contains **only nodes with ≥1 trace**;
  canonical-only nodes never appear.
- **A2** — A traced node renders its encoding trace as the agent's memory (existing #124 render, now reached).
- **A3** — A node with 0 traces is **not selectable**: its key is absent from `nodeIndex`, so any
  tool call against it resolves `unknown_node` (no-op).
- **A4** — Scope whose canonical map exists but **no node has a trace** → handler returns
  **409 `empty_scope`** before opening SSE / any side effect (reuses the existing code; client
  redirects to run a Summit session first).
- **A5** — Scope with zero nodes at all → 409 `empty_scope` (unchanged).
- **E1** — Node with ≥1 rep but 0 traces (drilled under the old buggy behavior) → excluded +
  unselectable. Trace-only wins; rep history alone no longer keeps a node drillable.
- **E2** — A **trunk** unlocks when **any of its leaves is built** (has a trace), even with no
  trace of its own — you build the framework by building its parts, so it becomes consolidatable
  once a part is. (Taylor 2026-07-18.)
- **E3** — Queue header copy "free selection — pick any" now means "any *built* node." Cosmetic.

## The HOW

All logic lives in **`buildDrillContext`** ([lib/fluency-drill.js](../../lib/fluency-drill.js)).
`buildQueue` stays PURE and untouched — it is just fed the filtered node set.

```
built-gate (after the reps/speed/traces fetch, before buildQueue):
  builtTrunkKeys = { n.parentNodeKey : for each n where tracesByNodeId[n.id] and n.parentNodeKey }
  isTrunk(n)      = !n.parentNodeKey                       # top-level: parent_node_key is null
  isDrillable(n)  = !!tracesByNodeId[n.id]                 # built directly (own trace)  [A1/E1]
                 || (isTrunk(n) && builtTrunkKeys.has(n.nodeKey))   # trunk unlocked by a built leaf [E2]
  drillable = nodes.filter(isDrillable)
  nodeIndex = Map(drillable → node)                        # built-only → unbuilt key = unknown_node [A3]
  if drillable.length == 0: return { ..., nodeIndex, drillableCount: 0 }   # [A4] handler 409s on empty nodeIndex
  queue = buildQueue(drillable, reps, speed, now)          # [A1] canonical-only never enters
  ...render topN exactly as today (traced nodes show their trace) [A2]...
  return { contextText, nodeIndex, drillableCount: drillable.length }
```

**Handler** ([lib/fluency-drill.js](../../lib/fluency-drill.js), empty-scope guard): NO logic change —
because `nodeIndex` is now the built-only set, the existing `nodeIndex.size === 0` check already
means "nothing drillable" and 409s per **A4**. Only the explanatory comment is updated.

## Test strategy (TDD, one assertion per contract line)

`tests/unit/fluency-drill.test.js` — the module takes injected deps, so all in-process:

- **NEW G1 (A1/A3/E1):** scope = 1 traced leaf + 1 canonical-only leaf → queue/context contain only
  the traced key; `nodeIndex.get(canonicalKey)` is `undefined`; `drillableCount === 1`.
  CE: drop the filter → the canonical key reappears.
- **NEW G2 (E2):** scope = trunk (no trace) + its leaf (traced) → BOTH keys drillable; trunk key in
  `nodeIndex` + context. CE: require own-trace only → trunk excluded, framework never consolidatable.
- **NEW G3 (A4):** scope = only canonical-only nodes → `drillableCount === 0`; handler → 409
  `empty_scope`, no SSE, **no mint**. CE: keep nodeIndex full → drill proceeds cold.
- **UPDATED existing** (were exercising render/mint/happy-path on a trace-less leaf, which is no
  longer drillable): give their fixtures a trace, or (for the zero-trace-render test) convert to a
  trunk-with-built-leaf so the zero-trace *render* is still exercised on a now-drillable trunk.

## Known limitations (v1, logged not fixed)

- A trunk unlocked via a child renders its OWN trace block as zero-trace (the child's trace is not
  aggregated into the trunk render). Agent still has the built leaves in the queue. Follow-up if the
  framework-consolidation feel is wrong.
- Trunk-unlock is non-transitive (direct parent only). Data is 2-level (trunk→leaf); fine today.
- If trace-writing is ever lossy (the #124/#134 silent-loss shape), a legitimately-built node with a
  dropped trace would be hidden. Mitigated for trunks by E2; monitor.
