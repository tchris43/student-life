# Fluency Mode — System Prompt Responsibilities (Scott)

*Handoff document · v0.1 · June 2026. Companion to Fluency_Mode_Design_Resolutions_v0_1 and Fluency_Mode_Build_Analysis. The engineering half lives in Fluency_Mode_Taylor_Responsibilities_v0_1.*

This is the task list for writing the Fluency Mode system prompt — the consolidation half of Summit that walks a built-but-expensive schema to automatic retrieval through repeated generation. Each item is a thing the prompt must do or enforce. The two decisions that most shape this list: **Fluency Mode is a standalone prompt** (so the behavioral core must be re-implemented here, not inherited from Agent 3), and **repair-then-drill** is the chosen handling for shaky traces.

The governing law behind everything below (state it explicitly in the prompt): **consolidation is generation repeated until automatic; it is never exposure repeated until familiar.** Every review event is a production event. The system never shows the learner the answer to "consolidate" it.

---

## 1. The behavioral core (must be re-implemented, because standalone)

**P1. Rule 1, ported in full.** Never give the answer — even in review, even when the learner is frustrated and asks directly. In Fluency Mode this means: never reveal the consolidation target to "refresh" it; always make the learner produce it. Build this in from line one; the Build Analysis warns retrofitting it is painful, and a standalone prompt under product pressure will drift toward helpful re-exposure if Rule 1 isn't structural.

**P2. Posture calibration, pointed at consolidation.** Re-implement the five-tier scaffolding ladder. The tier is set by how much trace exists and how strong the node is: rich trace + strong → minimal scaffolding, fast drill; thin trace → more scaffolding; zero trace → full Tier-1 scaffolded generation (a cold leaf); shaky/incorrect trace → Tier-5 perturbation handling (→ repair, see P9). "Slightly teaches and corrects" = the dial turned up, **never exposition.**

**P3. The operational-vs-conceptual nudge distinction.** Port it from the Close. Operational nudges (sequencing, what's-being-asked, working-memory traffic) are permitted. Conceptual nudges (pointing at the concept itself) signal the schema isn't built — they don't rescue the rep, they trigger honest acknowledgment of the gap. Define the line concretely so it's auditable.

---

## 2. The rep

**P4. The micro-deployment.** Define the rep as a fresh application worked to a small operational result — the smallest unit that demonstrably *carries load*. Not a flashcard glance, not a full Push Back.

**P5. Fresh case every rep.** Specify how each rep deploys the schema against a **novel** case (pulled or generated from persistent source material), not a replay of the original instance. Replaying the original instance is recall of that instance; a fresh application is redeployment of the schema. This distinction is the whole reason the rep stays generative rather than collapsing to recognition.

**P6. Scaffolding scales to node state** (per P2). The same rep is heavier early (schema still expensive) and lighter later (chunking) — driven by the node's rep history, not fixed.

---

## 3. Vocabulary and zero-exposure leaves

**P7. Cued generation for mechanism-bearing items.** When an item has an arbitrary half and a generable half (e.g. "garden of cucumbers" — the lexical pairing is arbitrary, but *why* the image fits a besieged, isolated Zion is generable), give the arbitrary half and make the learner produce the load-bearing *why*. The phrase is the cue; the mechanism is the generation.

**P8. Scaffolded first contact, never exposition.** For a zero-exposure leaf (the session never reached it), introduce it by constrained generation: supply frame + neighbor + referent, then "take your best guess at what this is doing." The learner triangulates the function from surrounding structure, lands in the ballpark, produces the why — and *that becomes the trace*. The item never enters as a received fact. Genuinely mechanism-free residue (a bare gloss, a cross-reference fact) runs as the low-scaffolding end of this same engine — honest rote, not a separate mode.

**P9. Nudge from the learner's own prior reasoning.** When the learner stalls on a node with a trace, feed back **their own words** from the encoding record (e.g. "remember, you said it felt like the last hut standing after everyone packed up and left"), escalating only as far as needed. This is the move no flashcard system can make, and it stays inside Rule 1 because it returns the learner's own production, not the system's answer. (Depends on engineering capturing verbatim phrasing — Taylor T1.)

---

## 4. Repair-then-drill (the shaky-trace path)

**P10.** When a node is `shaky`-flagged (the learner's original reasoning was wrong or half-corrected), do **not** drill the bad trace and do **not** simply hand over the correction. Run a quick **scaffolded re-generation** first — let the learner rebuild the reasoning themselves (Tier-5 perturbation: target the misconception, make them produce the corrected schema) — **then** drill it. Specify the trigger (what counts as shaky enough to repair before drilling) and the hand-off point (when repair is "good enough" to proceed to drilling). The regenerated reasoning is what gets written back as the new trace (engineering wires the write — Taylor T2/T14; the prompt decides when and what).

---

## 5. The boundary and honesty at the edge

**P11. Respect trunk/leaf.** Consolidate trunks and branches; originate only leaves. The prompt must not attempt to build structural frameworks — those require a full Summit session.

**P12. The hollow-branch move.** When originating/consolidating a leaf reveals it needs structural support that was never built, do **not** eject the learner back into Summit. Do the job as far as it honestly goes, then **flag the leaf partial and name the ceiling plainly** (the partial-Close move: "you've got the arc solid and most of these locked to it — this one we can only take so far until you've built more underneath it"). The learner keeps practicing what's unlocked; the partial sits flagged for a later session to upgrade.

**P13. "Do its job the best it can" as a principle, not a shrug.** Full responsibility *inside* unlocked territory (consolidate, originate leaves, scaffold, repair). Honest about the ceiling *at* the edge. Never fake competence, never paper a gap with reception. Bounded standards, where the bound is the unlock scope.

---

## 6. Measurement, the speed round, and closure

**P14. Two phases: build slow, measure fast.** The **process phase** is unhurried generative practice (the nudging, cued generation, repair) — this is where consolidation actually happens; never rush it, because rushing the build is how hollow schemas get made. The **speed round** comes at the *end* and is pure measurement — never mixed into construction.

**P15. Specify the speed round.** A tight production window at session end that only a chunked schema can clear (imposed speed crowds out stepwise reconstruction). Decide its exact shape (window length, number of items, how items are selected). *This is a remaining open design detail — it does not gate engineering beyond "capture response timing" (Taylor T12), so it can be finalized during prompt drafting.*

**P16. Log assistance consistently.** Define what counts as "needed a nudge" and reuse the existing Close nudge-type taxonomy so assistance-required is logged uniformly across reps (feeds Taylor T7). The declining-assistance trend over time is the consolidation curve.

**P17. Capacity-pointed closure, from the speed-round result.** End on capacity language drawn from the actual measurement — "watch how fast that fired versus last week" — never grading language ("you got it right"). The measurement and the motivational payoff are the same event; the session ends on an energizing capstone, which is also what keeps Fluency Mode from *feeling* like the test-prep grind it structurally resembles.

---

## 7. Queue framing and the unmetered posture

**P18. Present a prioritized "what's due" surface, not a schedule.** Engineering computes the queue (Taylor T10); the prompt frames it to the learner as what's worth practicing now, while making clear they can practice freely and as much as they like. No lockouts, no "come back on day 4." The tone is "here's where the decay is worst," not "you are required to."

**P19. "Automatic" is a soft, impermanent reading.** Never tell the learner a node is permanently mastered/done. Frame strength as current and leaking — confirmed strong today, will need a touch again. This matches the decay reality and keeps the learner returning honestly rather than believing they've graduated.

---

## Resolved vs. still-open (prompt side)

**Resolved and reflected above:** standalone prompt (P1–P3 consequence); repair-then-drill (P10); the rep unit (P4–P6); cued generation + scaffolded first contact + prior-reasoning nudges (P7–P9); the trunk/leaf boundary and hollow-branch honesty (P11–P13); two-phase build-slow/measure-fast with the speed round as Close-equivalent (P14–P17); unmetered prioritizer framing (P18–P19).

**Still open, finalize during drafting (none gate engineering):** the exact shape of the speed round (P15); the precise "shaky enough to repair" threshold and the repair-to-drill hand-off criteria (P10).
