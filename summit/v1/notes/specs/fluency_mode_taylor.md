# Fluency Mode — Engineering Responsibilities (Taylor)

*Handoff document · v0.1 · June 2026. Companion to Fluency_Mode_Design_Resolutions_v0_1 and Fluency_Mode_Build_Analysis. The pedagogy/prompt half lives in Fluency_Mode_Prompt_Responsibilities_v0_1.*

This is the engineering task list for building Fluency Mode — the consolidation half of Summit that takes a schema from "built but expensive" (where a Push Back session leaves it) to automatic retrieval, entirely through repeated generation. It is written assuming the reader has the codebase in view; items that depend on current state are marked **[CONDITIONAL]** with the branch logic spelled out, so they can be resolved against what actually exists rather than guessed.

Design decisions that shaped this list are already made (see the Resolutions doc). The two that most affect engineering: **the encoding trace must be rewritable** (because of repair-then-drill), and **Fluency Mode is a standalone prompt/agent**, not a mode of Agent 3.

---

## 0. The gating question (resolve first — it sizes everything below)

**T0.** Determine whether the Project Layer (Vision Log §2.18) already persists a **structured, queryable, per-node schema record**, or only raw transcript / unstructured summary.

- **If the structured record largely exists:** most of Section 1 is an extension, and the whole build is a few weeks of focused work.
- **If it persists only transcript/summary:** Section 1 (the encoding record) is the dominant cost and everything else waits on it. This is the "Step Zero" the Build Analysis names as the single most important open question.

Every item below is written to work in either world; this question just decides how much of Section 1 is new construction vs. extension.

---

## 1. The encoding record (the substrate)

**T1. Write a structured encoding record at session close.** When an Agent 3 session closes, persist a per-node object. Per node, at minimum:
- Parent/child structure (the principle tree).
- A **structural-vs-terminal type flag** (trunk/branch vs. leaf). This flag is load-bearing — it enforces the Fluency Mode boundary in data (see T6).
- Encoding metadata: which analogy landed, where the learner struggled, what they got wrong and corrected, which mechanism they grasped immediately vs. worked through.
- **Verbatim learner phrasing snippets** — the learner's own words as they built the node. This is what makes encoding-anchored nudging possible (the drill quotes the learner back to themselves); without it, Fluency Mode degrades to generic flashcard nudges. Capturing this richly is the highest-leverage single thing on this list.
- Initial consolidation state = `built, not consolidated`.
- A scope/unlock flag (see Section 2).

**T2. The encoding trace must be UPDATABLE.** Repair-then-drill (T7) rewrites a node's reasoning trace when the learner regenerates a corrected understanding. Decide whether to **version** the trace (retain prior versions — recommended, since the progress narrative and any future self-assessment-vs-observed comparison may want the history) or **overwrite**. At minimum it must be mutable, not write-once.

---

## 2. Scope and the unlock model

**T3. Per-node scope flag.** A node becomes `unlocked` for Fluency Mode when its session territory is completed, scoped to what the learner actually produced. Fluency Mode operates only on unlocked nodes — it physically cannot wander into un-built structure.

**T4. Scope is the cross-session union, and is updatable.** The Fluency surface for a project = the union of all unlocked nodes across all of the project's sessions. This is the concrete mechanism behind "Fluency Mode builds up over time." Later sessions can change scope.

**T5. Partial/unsupported state, upgradable.** A node can hold a `partial` state (a leaf Fluency Mode could only take so far because structure beneath it wasn't built). A later session that builds the missing branch must be able to **un-flag** the partial, promoting it to fully consolidatable. So scope is something sessions keep updating, not a stamp applied once.

---

## 3. Leaf origination (boundary enforcement in the write path)

**T6.** Fluency Mode may **create new terminal (leaf) nodes** in the record but must **never create structural (trunk/branch) nodes**. Constrain the standalone prompt's write path so any node it originates is terminal and hung off an existing, in-scope structural parent. This is how the trunk/leaf boundary (a pedagogy decision) becomes a hard, queryable data constraint rather than a behavioral hope.

---

## 4. Rep history and strength (no stored score)

**T7. Per-node rep history.** Each drill rep appends a record: nudge count + nudge type, response latency/timing, pass/fail (or outcome), timestamp. **Retain full history** — the progress curve (declining assistance over time) needs it, and it doubles as the learner's motivation surface.

**T8. Strength is derived, not stored.** Compute current strength from rep history on the fly (primary signal: assistance-required trend; weak secondary: speed-round latency). Do not store a single mutable "strength score" — the history is the source of truth.

**T9. Decay clock.** Store `time-since-last-confirmed-strong` per node (or derive it from history timestamps). Strength leaks with time; the queue needs this.

---

## 5. The queue

**T10. Prioritized "what's due" queue.** Compute from **strength + decay clock only** for v1. Resurface hottest where presumed current strength is low OR time-since-last-strong is high. This is a *prioritizer*, not a *gatekeeper* — it surfaces what's due; it does not lock the learner out until an optimal interval (no Anki/SM-2-style scheduler needed, because the mode is unmetered). **No dependency on Agent 4 for v1** (see Section 8).

---

## 6. Source access and the speed round

**T11. Read persistent source material at drill time.** Fluency Mode needs read access to the Project Layer's persistent source material so it can originate leaves it never saw in-session and generate fresh novel cases for redeployment (the rep must be a *new* application, not a replay of the original instance).

**T12. Capture response timing.** The end-of-session speed round needs response timing per item. Provide a timing mechanism (and, if the speed round uses an imposed window, the client-side enforcement of that window — final shape is a prompt-side decision, but the timing capture is required either way).

---

## 7. Routing, the standalone prompt, and repair-then-drill

**T13. Fluency Mode is a standalone prompt/agent.** Route to it as a separate prompt, not a mode flag on Agent 3. It needs: **read** access to the encoding record + persistent source material + rep history; **write** access constrained to terminal-node creation (T6), rep-history appends (T7), trace updates (T2), and scope/state flags (T3–T5).

**T14. Wire repair-then-drill write-back.** When a node is `shaky`-flagged, the standalone prompt runs a scaffolded re-generation (learner rebuilds the reasoning), then drills. The **repaired reasoning trace must be written back** to the encoding record (per T2's versioning decision). Engineering owns the write-back path; the prompt owns when/what (see prompt list).

---

## 8. Entitlement, and explicit v1 exclusions

**T15. Entitlement-gated, unmetered.** Access is gated by payment (learner or principal). Once entitled, **no per-use metering** — the learner practices as much as they want. (This is what lets the queue be a prioritizer rather than a rationer.)

**T16. Out of scope for v1 — mark, don't build:**
- **Agent 4 queue-seeding.** If/when Agent 4 review mode exists, its solid/shaky/uncharted map could seed initial queue priors. Not a v1 dependency; the queue runs on strength + decay alone (T10). Leave a clean seam, build nothing.
- **Principal-facing consolidation dashboard.** How consolidation surfaces to a manager/professor (Build Analysis Q18) is not yet designed. Don't build it into v1; just don't make it impossible.

---

## Quick dependency map

T0 gates the *size* of T1–T2. T1 (especially verbatim phrasing) gates the quality of the entire prompt-side nudging behavior. T6 depends on T1's structural/terminal flag. T10 depends on T7–T9. Everything depends on T13's standalone routing existing. If T0 comes back "structured record exists," start at T2/T3; if it comes back "transcript only," T1 is the critical path and the prompt-side work is blocked behind it.
