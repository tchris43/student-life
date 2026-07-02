# Fluency Mode — Spec C, Slice 1: Strength, Automaticity & Rep History

*Spec layer (WHAT/WHY + acceptance/failure) · v0.2 · 2026-06-25 (supersedes the v0.1 retention-only draft — **if Scott reads this one, disregard the earlier Spec C**). Author: Taylor (decisions) · transcribed by Claude. First slice of **Spec C** (the consolidation runtime); covers **T7–T9** + the speed-round measure (T12). Builds on the encoding record (Spec A) + scope/unlock (Spec B). Companions: `fluency_mode_index.md`, `fluency_mode_taylor.md` (T7–T12), `fluency_mode_scott.md` (P14–P19).*

---

## Scope boundary

**This slice covers:** the two append-only logs Fluency writes, and the **two derived per-node scores** read from them — **retention** (half-life) and **automaticity** (speed). It defines *how the measures are produced and stored*.

**Out of scope:** the **queue** itself + the exact priority weighting (slice 2, T10 — this slice produces the signals + names the recommended policy); the **drill behavior**, the speed-round *mechanics/UX*, leaf origination, repair (Scott's Fluency prompt — P1–P19, later slices); billing (Spec D). **Depth is deliberately excluded — see WHAT.**

---

## WHY

- **(stakes — Taylor):** *If the rep log or the derived scores are wrong, the priority queue recommends the wrong reviews — the learner doesn't get the right things to practice, which is the whole job of Fluency's triage.*
- **Two distinct measures, because they answer different questions:**
  - **Retention** — *am I about to forget this?* (the decay/risk signal).
  - **Automaticity** — *does it fire instantly and unaided?* This is **Fluency's actual goal** — a schema "fires as a chunk at near-zero cost." A node can be well-retained but *slow* ("built but expensive") — exactly what Fluency exists to fix. Retention alone would never surface it.
- **Scores are derived, never stored (T8):** the logs are the source of truth. A stored score drifts and lies (P19); deriving also means **Scott's config tuning re-applies for free** and there's no lost-update race.
- **Continuous, not scheduled:** Fluency is **unmetered (T10)** — no due dates to enforce or miss. Compute the scores for a learner's nodes on demand and order; no scheduler, no gating.

---

## WHAT (the behavior contract)

### Two append-only logs (the source of truth)
- **`fluency_reps`** — one row per generative drill rep: the **node**, the **drill session**, the **assistance level**, **latency**, **outcome**, **timestamp**. Append-only; full history retained. **More than one rep on a node in a single drill turn is allowed.**
- **`fluency_speed_items`** — one row per speed-round item: the **node**, the **speed round**, **latency**, **correct**, **timestamp**. **Separate** from reps — speed items have no assistance factors; they measure automaticity, not retention.

### Retention = half-life retrievability (T8/T9) — derived from `fluency_reps`
- A node's retention right now = recall probability = **`2^(−elapsed / half_life)`**, where `elapsed = now − the node's latest rep`.
- **`half_life` is itself derived** by folding over the node's reps. Growth is **gated by spacing** (the spacing effect — Bjork): a rep earns half-life growth only to the extent it was recalled *after* meaningful decay. A **massed** rep (recalled while still fresh) earns ~none — so **cramming can't inflate durability**; a **well-spaced** rep earns up to the assistance-graded cap (less assistance → bigger cap). A failed rep resets `half_life` small.
- **Decay is built in** — retrievability falls as `elapsed` grows. No separate decay field.

### Automaticity — derived from `fluency_speed_items`
- A node's automaticity = a **recency-weighted speed score over its CORRECT speed-round items**. **Correctness GATES speed (Scott ruling #3), not a blend:** a wrong item scores **zero** — fast-but-wrong is guessing, not fluency. Speed is scored **only among correct** items; among those, faster → higher (a correct-but-slow item scores low too). So automaticity is high only when the node fires fast **and** correctly, consistently.
- **No separate decay model** — retention's half-life already carries the temporal "due" signal. Automaticity is a *quality snapshot* (how automatic when last measured), retention is the *urgency*.

### Depth — deliberately EXCLUDED (noted decision)
Depth (define → apply → compare) is **handled upstream in the Summit session** — the session builds understanding *at* a depth, and Fluency consolidates **what was built, at that depth.** So Fluency does **not** track or drive a depth axis. *Recorded as a decision, not an omission (Taylor, after Scott — 2026-06-25). Revisit only if a Fluency-specific depth need appears.*

### Priority — retention floor, then automaticity (lean **B**, recommended; flagged)
A node is "done" (for now) when it's **both** retained **and** automatic; the queue surfaces anything low on **either**. The recommended policy (**lean B**): **retention is the floor** — a low-retention node is urgent regardless (never lose built schema); **among well-retained nodes, the least-automatic rank higher** (that's the consolidation work). The exact ordering/weighting is **queue policy → slice 2 + Scott**; slice 1 only produces both scores.

### Nothing stored on the node; everything derived (the scale call)
`fluency_nodes` gets **no score columns** — both retention and automaticity derive from the two logs on read. The logs are bounded per learner (you only ever compute one learner's queue, on demand), so this **scales** and stays T8-faithful; config tuning re-applies and there are no update races.

### Not a gatekeeper
This **only estimates the scores and orders the queue for recommendations** — it **never locks** the learner out of any node (T10). The learner may drill anything anytime.

---

## Acceptance criteria

1. **Given** the learner completes a generative drill rep on a node, **When** recorded, **Then** one row is appended to `fluency_reps` (node, drill-session, assistance, latency, outcome, timestamp).
2. **Given** a speed-round item, **When** recorded, **Then** one row is appended to `fluency_speed_items` (node, speed-round, latency, correct, timestamp) — **separate** from reps.
3. **Given** a node with reps, **When** retention is requested, **Then** it is computed on read as `2^(−elapsed / half_life)` with `half_life` folded from the node's reps — **no stored score is read**.
4. **Given** a rep, **When** it folds into `half_life`, **Then** the growth is graded by assistance and boosted when retrievability-at-recall was low (Bjork); a failed/heavy rep resets `half_life` small.
5. **Given** a node with speed-round items, **When** automaticity is requested, **Then** it is computed on read as a **recency-weighted speed score over the CORRECT items** (correctness gates speed) — **no stored score is read**.
6. **Given** a node with **no reps** (retention) or **no speed items** (automaticity), **When** that score is requested, **Then** it is **unknown**, and the queue treats unknown as **high priority** (surface to gather data).
7. **Given** the priority order (lean B), **When** the queue reads nodes, **Then** low-retention nodes surface regardless (the floor), and among well-retained nodes the lower-automaticity rank higher. *(Exact policy = slice 2/Scott.)*
8. **Given** Scott changes the multiplier/weighting config, **When** scores are next read, **Then** they reflect the **new** config (because derived) — no stale stored values, no migration.
9. **Given** `fluency_nodes`, **When** inspected, **Then** it holds **no** retention/automaticity score columns — both derive from the logs.

## Failure / edge

10. **Given** the logs, **When** retained, **Then** full history is kept — no pruning (T7).
11. **Given** two appends to a log concurrently, **When** both write, **Then** both are retained (append-only; no read-modify-write on a node score → no lost-update race).
12. **Given** a **fast but wrong** speed-round item, **When** automaticity is computed, **Then** it contributes **zero** — correctness gates speed (a wrong answer is never automatic, however fast).

---

## Scott's rulings (resolved 2026-06-26 — `fluency_strength_rulings_scott_v1.md`)

All the open items are resolved and folded above:
- **Outcome = binary pass/fail;** gradation carried by **assistance level + latency**, not a third outcome state.
- **Conceptual nudge = weak pass, never a fail** (×1.05); **fail** (reset) is reserved for genuine non-production.
- **Half-life boost scales by recall effort = retrievability-at-recall** (relative to current strength) — the Bjork bonus.
- **Automaticity = correctness gates speed** (fast-wrong = 0; speed scored only among correct); **automatic** is a **high bar**.
- **Assistance enum = the existing five-tier ladder** + operational/conceptual (P2/P3/P16) — not a new taxonomy.
- **Depth excluded; priority lean B; rep grain >1 allowed** — all confirmed.

**Still open — deferred, not blocking:** the config **numbers** (assistance multipliers, Bjork magnitude, recency window, bucket thresholds) — `fluency_strength_config_defaults_for_scott.md` (#50). They derive on read, so any value re-applies retroactively.

**Framing for Scott (Taylor):** the moat is **not** the scheduler — spaced repetition is a commodity. Keep the scheduler dead-simple. The differentiation is **rep quality** (generative, own-words nudges) and surfacing the **right two things**: *what you're about to forget* (retention) **and** *what isn't automatic yet* (automaticity — Fluency's actual goal). That pairing is the review experience no flashcard tool offers.

---

## Schema delta (for the plan)

- **New table `fluency_reps`** (append-only): node ref, drill-session ref (nullable until the drill-runtime slice), assistance level (enum), latency_ms, outcome, created_at.
- **New table `fluency_speed_items`** (append-only): node ref, speed-round ref (nullable), latency_ms, correct, created_at.
- **`fluency_nodes`:** **no new columns** — retention + automaticity are derived on read from the two logs.
