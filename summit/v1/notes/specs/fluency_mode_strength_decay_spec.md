# Fluency Mode — Spec C, Slice 1: Strength, Decay & Rep History

*Spec layer (WHAT/WHY + acceptance/failure) · v0.1 · 2026-06-25. Author: Taylor (decisions) · transcribed by Claude. First slice of **Spec C** (the consolidation runtime); covers engineering responsibilities **T7–T9**. Builds on the encoding record (Spec A) + scope/unlock (Spec B). Companions: `fluency_mode_index.md`, `fluency_mode_taylor.md` (T7–T10), `fluency_mode_scott.md` (P14–P19).*

---

## Scope boundary

**This slice covers (T7–T9):** how each drill rep is logged, how a node's **strength** is read from that history, and how **decay** is read. The strength model is settled here as **half-life retrievability**.

**Out of scope:** the **queue ordering policy** + the deepen-vs-review weighting (slice 2, T10 — this slice only produces the per-node signals the queue consumes); the **drill behavior**, speed-round mechanics, leaf origination, repair-then-drill (Scott's Fluency prompt — P1–P19, later slices); billing (Spec D).

---

## WHY

- **(stakes — Taylor):** *If the rep log, the strength reading, or the decay clock is wrong, the priority queue recommends the wrong reviews — the learner doesn't get the right things to practice, which is the whole job of Fluency's triage.*
- **Strength is derived, never stored as a score (T8):** a stored strength would drift and lie (P19 — strength is impermanent; "automatic" is a soft, leaking reading). The rep history is the source of truth.
- **Continuous, not scheduled:** because Fluency is **unmetered (T10)**, there are no due dates to enforce or miss. A continuous **retrievability** estimate (recall probability *right now*) is the natural fit — compute it for every node and sort; no scheduler, no gating.

---

## WHAT (the behavior contract)

### Rep history (T7)
- Each drill rep **appends one row** to a new append-only rep store; **full history retained** (no pruning).
- Per rep: the **node**, the **drill session**, the **assistance level**, **latency**, **outcome**, **timestamp**.
- **More than one rep on the same node in a single drill turn is allowed** (not constrained to one). **[Scott — confirm the grain.]**
- **assistance level** = a small **enum** — its *levels* and their meaning are the nudge taxonomy. **[Scott]**
- **outcome** shape (pass/fail vs. richer). **[Scott]**

### Strength = half-life retrievability (T8)
- A node's **strength right now = recall probability = `2^(−elapsed / half_life)`**, where `elapsed = now − last_rep_at`. **Computed on read** — never stored as a score.
- **After each rep, the half-life updates, graded by assistance:** `half_life_new = half_life_old × multiplier`, where the multiplier is larger for less assistance (a clean, minimal-assistance recall stretches the interval a lot; a heavily-nudged one barely; a failure resets `half_life` small).
- **Desirable-difficulty bonus (Bjork — on-brand):** the boost is *larger* when the node is recalled at *low* retrievability (recalling something nearly forgotten strengthens it more). So `multiplier = f(assistance, retrievability-at-recall)`.
- The **multiplier values, the assistance→multiplier mapping, and the bonus shape** are pedagogy. **[Scott]**

### Decay (T9)
- Decay is **built into** the half-life model: as `elapsed` grows, retrievability falls. No separate decay computation.
- **Stored per node:** `half_life` + `last_rep_at`. (This *subsumes* the earlier `last_confirmed_strong_at` idea — `half_life` + `last_rep_at` *is* the decay model. Storing `half_life` does not violate T8: it's the decay *rate*, not the strength score.)

### Depth — a second, orthogonal axis (the moat direction)
- Retention (above) is **one** axis. Understanding has **depth** — a separate axis the spacing model is blind to. Ladder (Taylor): **define/identify → apply in an unfamiliar context → compare/contrast against related concepts.**
- A node carries a **`demonstrated_depth`** level (the highest it's shown). It is **orthogonal** to strength — never multiplied in.
- **v1 ships the column** (schema room); the **deepen-queue logic** (surfacing "ready to push deeper") is the **#1 fast-follow**, and **whether/how to do depth is the most important pedagogy question for Scott.** **[Scott]**

### Not a gatekeeper
- This model **only estimates strength and orders the queue for recommendations** — it **never locks** the learner out of any node (T10: prioritizer, not scheduler, because Fluency is unmetered). The learner may drill anything anytime.

---

## Acceptance criteria

1. **Given** the learner completes a drill rep on a node, **When** recorded, **Then** one rep row is appended (node, drill-session, assistance, latency, outcome, timestamp).
2. **Given** a node with prior reps, **When** strength is requested, **Then** it is computed on read as `2^(−elapsed / half_life)` — no stored strength score is read.
3. **Given** a rep, **When** recorded, **Then** the node's `half_life` is updated by the assistance-graded multiplier (with the low-retrievability bonus) and `last_rep_at` is set to its timestamp.
4. **Given** the queue needs urgency, **When** it reads nodes, **Then** they order by current recall probability ascending (lowest = most urgent).
5. **Given** a node that is **never confirmed strong / has zero reps**, **When** strength is read, **Then** it is **unknown**, and the queue treats it as **top priority** (surface it to gather data).
6. **Given** a failed (or heavily-nudged) rep, **When** recorded, **Then** `half_life` resets small, so the node resurfaces soon.
7. **Given** the rep history, **When** retained, **Then** the full history is kept — no pruning (T7).
8. **Given** a node, **When** its depth is read, **Then** `demonstrated_depth` returns the highest level shown — independent of strength.

## Failure / edge

9. **Given** two reps append concurrently, **When** both write, **Then** both are retained (append-only; ordering by timestamp).
10. **Given** the speed round, **When** its items are recorded, **Then** they are stored **separately** (with timing + accuracy) from drill reps — they have no assistance factors. How the speed-round result feeds strength is **[Scott]**.

---

## Open items → Scott (this is the most important input)

- **assistance enum levels** (the nudge taxonomy) + the **multiplier values** + the **desirable-difficulty bonus** shape.
- what counts as a **"success"** (and what counts as **"confirmed strong"**).
- **outcome** shape; rep **grain** (>1 per turn).
- how the **speed round** feeds strength.
- **Depth — the headline question:** do we track + drive a `demonstrated_depth` ladder (define → apply → compare/contrast), and how do we weigh *deepen* vs. *re-review* in the queue?

**Framing for the handoff (Taylor):** the moat is **not** the scheduler — spaced repetition is a commodity. Keep the scheduler dead-simple (this half-life model). Spend the design budget on **depth + rep quality.** For triage, the strongest version surfaces **two** things: *what you're about to forget* (retention/decay) **and** *what's worth pushing deeper* (leverage/depth). A pure spacing model gives only the first; the depth axis gives the second — and that pairing is the review experience no flashcard tool offers.

---

## Schema delta (for the plan)

- **New table `fluency_reps`** (append-only): node ref, drill-session ref, assistance level (enum), latency, outcome, timestamp.
- **New table for speed-round items** (timing + accuracy), separate from reps.
- **`fluency_nodes`:** add `half_life`, `last_rep_at`, `demonstrated_depth`.
- Strength + decay are **derived on read** from `half_life` + `last_rep_at`; never stored as scores.
