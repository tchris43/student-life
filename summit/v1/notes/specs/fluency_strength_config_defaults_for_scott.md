# Fluency Strength — Config Defaults (for Scott)

*2026-06-25. Every number below is an **engineering placeholder** — the *structure* is built and tested; the *values* are pedagogy and they're yours. Companion to `fluency_mode_strength_decay_spec.md` (Spec C slice 1). These live in `DEFAULT_CONFIG` in `summit/v1/lib/fluency-strength.js`.*

**Not blocking.** The feature is flag-off, and the scores are **derived on read**, so changing any value **re-applies retroactively** (no migration, no re-run). So: skim, sanity-check the *shapes*, flag anything that's pedagogically wrong; fine-tuning can happen against real data later.

There are **two scores**, both per node, both derived from the logs: **retention** (half-life — "about to forget?") and **automaticity** (speed — "fires instantly?").

---

## Retention (half-life) — the values

`half_life` (in **days**) is folded from a node's reps; current retention = `2^(−days_since_last_rep / half_life)`. Each successful rep grows `half_life`, **gated by spacing** (see below).

| Param | Default | What it means |
|---|---|---|
| `initialHalfLifeDays` | **1** | Durability before any *spaced* success. A brand-new node is "due" in ~a day. |
| `resetHalfLifeDays` | **0.5** | A **failed** rep drops `half_life` back to this (it comes back fast). |
| `multiplierByAssistance` | `{ none: 2.5, operational: 1.6, conceptual: 1.05 }` | The **max** `half_life` growth a **well-spaced** success earns, by how much help it needed. Clean recall (`none`) → ×2.5; needed an operational nudge → ×1.6; needed a conceptual nudge → barely (×1.05). |
| `defaultMultiplier` | **1.0** | Unknown assistance label → no growth. |
| `bjorkPeakRetrievability` | **0.5** | The **spacing gate** (your "max should be reachable at ~0.25" point). At/below this retrievability-at-recall → **full** growth; at retrievability 1 (massed, no waiting) → **none**; linear between. |

### How spacing-gating works (and why)
The key behavior: **`half_life` only grows to the extent the rep was *spaced*.** A rep recalled while the node is still fresh (massed / cramming) earns ~no durability — only recalling it *after it's started to fade* builds lasting memory. This is the spacing effect (Bjork), and it's why **drilling something 7 times in 10 minutes does NOT make it "permanent"** — the learner has to come back after it decays. `bjorkPeakRetrievability` sets how *overdue* a recall must be to count as fully spaced.

**Open questions for you:**
- The **assistance enum levels** themselves (`none`/`operational`/`conceptual` are placeholders — they should be your nudge taxonomy) and each level's **growth cap**.
- Should a **heavily-assisted** rep *shrink* `half_life` (multiplier < 1), not just grow it slowly? (The structure allows it.)
- `bjorkPeakRetrievability` — how overdue = "fully spaced"?
- What **`outcome`** values count as a **failure** (the reset trigger)? Currently `fail`/`failed`/`incorrect`.

---

## Automaticity (speed) — the values

Scored from a node's speed-round items: a recency-weighted blend of **accuracy** (% correct) and **speed** (latency). Measures how *automatic* the recall is — distinct from retention.

| Param | Default | What it means |
|---|---|---|
| `recencyHalfLifeDays` | **7** | Older speed items count less. At 7, an item a week old weighs **half** as much as a fresh one — recent speed dominates. |
| `accuracyWeight` | **0.6** | How much **accuracy** counts in the blend. |
| `latencyWeight` | **0.4** | How much **speed** counts. *(These two are your call — we never decided the split; 0.6/0.4 is a placeholder.)* |
| `fastLatencyMs` | **1500** | At/under this → full speed credit (1.0). |
| `slowLatencyMs` | **6000** | At/over this → zero speed credit. Linear between. |

**Open questions for you:**
- The **accuracy ↔ latency weighting** (we explicitly left this for you).
- The **fast/slow latency thresholds** — what's "instant" vs. "slow" for your reps?
- The **recency window** — how fast should old speed measurements fade?
- Does the speed round feed *only* automaticity, or should it also nudge retention?

---

## Priority (slice 2 — flagged, not built)
The queue combines the two scores per **lean B**: retention is the floor (never lose built schema), then automaticity (push the not-yet-automatic). The exact weighting is yours when we build slice 2.

## How to change a value
Edit `DEFAULT_CONFIG` in `summit/v1/lib/fluency-strength.js`. Because everything derives on read, the change applies to all existing nodes immediately — no migration, no backfill.
