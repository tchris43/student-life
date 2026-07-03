# Fluency Mode — Scott's Strength & Automaticity Rulings (v1)

*2026-06-26. Rulings on the six "Open items → Scott" in Spec C, Slice 1 (`fluency_mode_strength_decay_spec.md`, v0.2) — strength, automaticity & rep history (T7–T9 + T12). These resolve the open questions so the slice can build. Companion to `Fluency_Encoding_Rulings_Scott_v1.md` (Spec A) and `Fluency_Scope_Unlock_Rulings_Scott_v1.md` (Spec B).*

---

## 1. Rep outcome = pass / fail (binary)

Each `fluency_reps` row records outcome as a binary: **pass or fail.** The gradation *within* a pass is not stored in the outcome field — it is carried by the **assistance level** (the five-tier nudge ladder, P16/P2) and **latency**, which are logged separately. No three-state "partial."

- **Pass** = the learner produced the answer themselves — including when they needed a nudge to get there. The assistance level records *how much* help, and the half-life growth scales off it (clean recall grows most; operational nudge less; conceptual nudge barely).
  - **Clean recall / "confirmed strong"** = produced with at most *operational* nudges (sequencing, working-memory traffic — P3).
  - **Weak pass** = needed a *conceptual* nudge (a light pointer toward the concept — not a leading hint that hands over the reasoning) and then completed it themselves. Still a pass: the learner did the generation. Grows `half_life` only a little (×1.05 placeholder).
- **Fail** = the learner could **not** produce it, even with nudging. *This* resets `half_life` small — not the act of needing a nudge.

*Threshold correction (2026-06-26): an earlier draft of this ruling treated a conceptual nudge as a fail. Scott corrected it — nudges in Fluency are designed to be light (pointing, not leading), so completing after one is real generation and earns a weak pass, not a reset. Fail is reserved for genuine non-production. This also reconciles with the config default `multiplierByAssistance.conceptual = 1.05` (#50).*

*Rationale: P16 already designates assistance-required as the logged dimension of rep quality; a second graded outcome field would step on it and risk drift. Keeps the rep log dead-simple.*

## 2. The half-life boost scales by recall effort, measured relative to current strength

A successful rep grows `half_life`; **the size of that growth scales by how effortful the recall was.** Effort is operationalized as **spacing adjusted for the item's current strength** — i.e. the retrievability estimate at the moment of the rep (`2^(−elapsed/half_life)`), not raw elapsed time.

- A successful recall on a *faded* item (low retrievability at recall) earns a **bigger** boost.
- A successful recall on a still-fresh item earns a **smaller** boost.

*Scott's framing: the real driver is the **effort required to recall**, not "almost forgetting" as a separate construct. Effort, spacing, and fadedness are the same lever — spacing is the cause, effort is the experience, retrievability is the measure. Measuring effort **relative to current strength** (not raw spacing) is what makes it a true effort signal: 3 days is a large gap for a weakly-known item and trivial for a well-known one. This is the Bjork desirable-difficulty bonus, named in Scott's terms.*

## 3. Automaticity = correct gates speed; incorrect scores nothing

The automaticity score (over `fluency_speed_items`) treats **correctness as a gate, not a blend.** A fast *wrong* answer scores **zero** automaticity — it is guessing, not fluency. Speed is scored **only among correct items**; among those, faster = more automatic.

*Rationale: speed only carries meaning once the answer is right. Blending would reward fast-but-wrong, which is the opposite of a built schema.*

## 4. Depth stays excluded — confirmed

Fluency does **not** track or drive a depth axis. Depth (define → apply → compare) is built **upstream in the Summit session**; Fluency consolidates what was built, at the depth it was built. Confirms the Taylor-after-Scott decision in the spec.

## 5. Priority = retention floor, then automaticity (lean B) — confirmed

A node is "done (for now)" only when **both** retained and automatic; the queue surfaces anything low on either. **Retention is the floor** — a fading node is urgent regardless (never lose built schema). **Among well-retained nodes, the least-automatic rank higher** — that's the consolidation work. Exact ordering/weights = slice 2 + config (#50).

## 6. Assistance enum = the existing five-tier ladder — confirmed

The assistance levels are **not** a new taxonomy. They reuse Scott's existing **five-tier scaffolding ladder** (P2) and the **operational-vs-conceptual nudge distinction** (P3), logged uniformly per P16. Only the multiplier *numbers* remain open — those are config placeholders (#50), deferred.

## 7. Rep grain — more than one rep per node per turn allowed — confirmed

Each rep is its own append-only `fluency_reps` row, including multiple reps on the same node within a single drill turn. (Already in the spec; confirmed.)

---

## Slice 2 (the Queue) — bucket thresholds

*Rulings on the one open [SCOTT] decision in Spec C Slice 2 (`fluency_mode_queue_spec.md`) — the queue bucket thresholds. The other flagged item (scaffolded generation for originate items, P8) is deferred by the spec itself to the drill-runtime slice + the Fluency prompt.*

### 8. Retention floor (the "at-risk" line) — let it ripen, ~70–75%

Flag a node **at-risk** when its recall probability falls to roughly **0.70–0.75**, not earlier. **Posture: ripen, don't catch early.** Reviewing while a node is still near-certain works against the strength-building model — effortful recall (ruling #2) is what builds durability, so the queue should let a node fade toward the edge before flagging it, without crossing into actual forgetting. Exact value is tunable against real data; the *posture* (practice near the edge) is the ruling.

### 9. Automaticity target (the "automatic enough" line) — high bar

A node counts as **automatic** (drops to the "Done/solid" bucket) only when it fires **near-instant and clean, consistently** — a **high bar**. Automaticity is Fluency's actual goal (fires as a chunk at near-zero cost), so the target shouldn't declare victory on merely-quick recall. Low risk to set high: the not-yet-automatic bucket sits *below* at-risk, so near-automatic nodes are only drilled after fading ones — a high bar just keeps them in the polish line rather than prematurely "done." Bound: "genuinely automatic," not "literally perfect every time."

---

## What's still deferred (not blocked on these rulings)

- **The numbers** — assistance multiplier values, the Bjork bonus magnitude, the accuracy/latency weighting, the recency window length. These are the config placeholders in `fluency_strength_config_defaults_for_scott.md` (#50); they derive on read, so any value re-applies retroactively. Set later.
- **Speed-round shape** (window length, item count, selection) — P15, finalized during Fluency prompt drafting.
