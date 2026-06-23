# Fluency Mode — Build Context

*Orienting document · v0.1 · June 2026.*

This document explains what Fluency Mode is and how it works, as standalone context. It is the "read this first" companion to the working set: the open-questions analysis (Fluency_Mode_Build_Analysis), the reasoned design decisions (Fluency_Mode_Design_Resolutions_v0_1), and the two handoff task lists (Fluency_Mode_Taylor_Responsibilities_v0_1 for engineering, Fluency_Mode_Prompt_Responsibilities_v0_1 for the system prompt). It mirrors the role Probe_Mode_Build_Context plays for Probe Mode. Treat it as the conceptual orientation; the task lists are authoritative for what gets built.

---

## What Summit Is

Summit is an AI learning system grounded in cognitive science — the synthesis of Sweller (cognitive load), Bjork (desirable difficulties, storage vs. retrieval strength), Evans & Stanovich (dual-process theory), Bransford (schema and transfer), and Chi (conceptual change).

The central thesis: **understanding is built by the learner through generation, not received from the AI through explanation.** Reception produces recognition. Generation produces understanding. Every behavioral rule in Summit's spec exists to protect this — most centrally Rule 1: never give the learner the answer.

A learner uploads source material and Summit runs a session guiding them to generate and build their own understanding, ending on the Close — a structured operational test that verifies the schema fires unaided. Summit runs inside a **Project**: a persistent container with a master gameplan, persistent source material, a session series, and per-learner memory that carries across sessions. Sessions are the rungs; the project is the climb.

---

## What Fluency Mode Is

A Summit session ends with the schema **built but expensive**. It is real — the learner generated it, working memory was engaged, the Close verified it. But deploying it still costs nearly all of working memory: the learner can use it, but using it leaves no room for anything else.

Fluency Mode is the back half of that same process. It is **not** a separate retrieval feature bolted onto the conceptual work, and it is **not** test prep. It is the continuation of the one process Summit already runs — a schema's journey from novel to automatic — operationalized as the part that happens *after* the first build.

The schema lifecycle, stated as a gradient:

- **Recognition** — the failure mode. The learner can identify the right answer when shown it but cannot produce it. No schema, only familiarity. Where every reception-based tool leaves the learner.
- **Built** — what a Push Back session produces. The schema exists and is real, but expensive: deploying it consumes nearly all working memory.
- **Consolidated** — what Fluency Mode produces. The schema is re-generated against, repeatedly, and each successful deployment lowers its working-memory cost as the retrieval pathways strengthen and it begins firing as a chunk.
- **Automatic** — the end state. The schema fires as a single unit at near-zero cost, freeing working memory for the next level of complexity.

One mechanism — generate and test — applied repeatedly, doing different work at each stage because the schema is at a different point on the curve. Fluency Mode is what "continued generation" looks like operationally. It is domain-general by construction: the same process serves an Isaiah arc, an accounting schema, a sales objection, a musician's harmony.

---

## The Governing Law

**Consolidation is generation repeated until automatic; it is never exposure repeated until familiar.**

This is the single most important constraint in the build. "Revisit until consolidated" has two possible mechanisms, and only one is synthesis-faithful:

- **Re-generation (the honest mechanism):** each revisit makes the learner *produce the schema again* — apply it to a new case, reason through it under slightly different conditions. The schema fires; each firing lowers the cost. Still effortful, still generation.
- **Re-exposure (the corrupting mechanism):** revisiting quietly becomes re-reading — reviewing the schema by *looking at it again*. This feels like consolidation (the warm glow of recognition) but produces the illusion of competence Bjork warns about. A schema "consolidated" this way will feel automatic in review and collapse under real deployment.

Every review event in Fluency Mode must be a production event. The system never shows the learner the answer to "consolidate" it; it always makes them produce it. If this isn't enforced at the mechanic level, Fluency Mode drifts toward re-exposure under product pressure (it feels more helpful) and becomes the exact trap the whole synthesis exists to prevent.

---

## How It Works

**One engine.** Fluency Mode is a single behavioral engine — Summit's posture-calibration apparatus pointed at consolidation — not a generative system plus a separate rote system. It drills at recognition speed (for the instant retrieval mastery requires) but every assist is the learner's own prior reasoning, never the system's answer. The "fast flashcard feel" and the "generative integrity" coexist in one mechanic. (It is built as a **standalone prompt**, so the behavioral core — Rule 1, posture calibration, the nudge discipline — is implemented in that prompt rather than inherited.)

**The rep is a micro-deployment.** Not a flashcard glance, not a full session: a fresh application worked to a small result — the smallest unit that demonstrably *carries load*. Critically, each rep deploys the schema against a **novel case**, not a replay of the original. Replaying the original is recall of that instance; a fresh application is redeployment of the schema. That distinction is what keeps the rep generative rather than collapsing to recognition. Scaffolding scales to where the node sits — heavier when the schema is still expensive, lighter as it chunks.

**The boundary is structural: trunks and branches in Summit, leaves in Fluency Mode.** Structural frameworks (the *arc* of Isaiah 1) must be built in a full session — they need the struggle sequence and can't be reached cold. Fluency Mode can *consolidate* them but never *originate* them. Leaves (a mechanism-bearing detail like Isaiah 1:8's "garden of cucumbers") can be both consolidated and originated, because the trunk constrains them tightly enough that scaffolded generation can reach them on the spot. The line is enforceable because the schema record knows whether a node is structural or terminal — a queryable property, not a judgment call.

**It builds up across the project via an unlock model.** Completing a session unlocks Fluency Mode for *that session's territory, scoped to what the learner produced*. The practiceable surface is the union of all unlocked territories across the project's sessions, growing session by session. Fluency Mode physically cannot wander into un-built structure, because it was never unlocked. When a leaf turns out to need structural support that was never built, Fluency Mode does **not** eject the learner back into Summit — it does its job as far as it honestly can and flags the leaf *partial*, to be upgraded when a later session builds the missing branch.

**Vocabulary is handled by cued generation, not exposition.** Much "arbitrary" material has a generable mechanism bolted to an arbitrary lexical pairing. You can't generate "garden of cucumbers" from nothing — but you *can* generate *why* that image (a besieged, isolated watchman's hut in a stripped field) fits where Zion sits in the chapter. So the rep gives the arbitrary half and makes the learner produce the load-bearing why. Even *first contact* with an item the session never reached is scaffolded generation — frame, neighbor, referent, "take your best guess" — so the item never enters as a received fact. When the learner stalls, the nudge is **their own words from when they built it**, fed back — the move no flashcard system can make, and the thing that keeps even fast drilling inside Rule 1.

**Strength is read, not certified.** Consolidated schemas decay (cramming proves it — a schema built momentarily that leaves rapidly), so "automatic" is never a permanent stamp; it is a reading true today that needs re-confirming. Working-memory cost can't be measured directly, so two honest proxies stand in: **assistance-required** (how much scaffolding a rep needed — uncheatable by recognition, because the rep demands production) and an **end-of-session speed round** (a tight production window only a chunked schema can clear). The principle is *build slow, measure fast*: the generative process phase is unhurried (rushing it makes hollow schemas); the speed round is pure measurement at the end, never mixed into construction. The speed-round result doubles as the closing — capacity-pointed ("watch how fast that fired versus last week"), never grading language — so the measurement and the motivation are the same event.

**The queue is a prioritizer, not a gatekeeper.** Because Fluency Mode is paid and unmetered, there's no scarce daily-rep resource to ration, so no precise-interval scheduler is needed. The system surfaces *what's due* — hottest where current strength is low or time-since-last-strong is high — and the learner practices as much as they like. The declining-assistance trend over time *is* the consolidation curve, made visible.

---

## What Fluency Mode Is NOT

- **Not flashcards.** Flashcards are uncalibrated string-pairs with no underlying schema and no completeness check. Fluency Mode is generative recall against a structured schema the learner already built, with nudges drawn from their own encoding.
- **Not a test-prep tool.** It is the consolidation phase of learning, which happens to also help with tests.
- **Not re-reading or review-by-skimming.** Every event is production. The system never reveals the answer to consolidate it.
- **Not a separate product.** It is the second half of the one process Summit has always run.
- **Not Anki-with-Summit-branding.** The anchoring to the per-learner encoding pathway is the architectural difference; without it, Fluency Mode degrades to flashcards and loses its reason to exist.
- **Not a teaching mode.** It "slightly teaches and corrects" only in the sense of turning the scaffolding dial up — higher-tier scaffolded *generation*, never exposition. It is deliberately not a full Summit session.

---

## Where It Sits in the Architecture

**Relative to the session (Agents 1–3):** the session *builds* the schema (trunks and branches); Fluency Mode *consolidates* it and originates leaves. The session is upstream and indispensable — Fluency Mode operates only on what the session unlocked.

**Relative to the Project Layer:** Fluency Mode lives here. The Project Layer is where the built schema persists between sessions and where the per-learner encoding record lives — which is exactly the substrate Fluency Mode drills against. The encoding record must store each node's schema *with its boundary* (scope) and the learner's verbatim phrasing (for nudges), and the trace must be rewritable (consolidation can repair a shaky node by having the learner regenerate the corrected reasoning, then drilling it).

**Relative to Probe Mode:** Probe Mode is the free diagnostic that maps where understanding ends without teaching. Fluency Mode is the opposite end — it consolidates understanding that has already been built. They share the no-answers discipline but do opposite jobs.

**Relative to Agent 4 review mode (distinct, don't conflate):** Agent 4 builds the learner's *metacognitive map* of how they learned (object = the cognitive event; output = understanding-of-understanding). Fluency Mode consolidates the *content schemas themselves* (object = the topic schema; output = automaticity). Different object, different job. If Agent 4 ever exists, its solid/shaky/uncharted map *could* seed Fluency Mode's queue — but that is an optional future integration, not a dependency. Fluency Mode's queue runs on strength + decay alone.

---

## Status and Gating

Fluency Mode is designed, not built. The decisions above are settled (see the Resolutions doc for the reasoning); two small details remain to finalize during prompt drafting (the exact shape of the speed round, and the precise threshold for repairing a shaky trace before drilling) — neither gates engineering.

The whole build hinges on one technical question that only the codebase can answer: **does the Project Layer already persist a structured, queryable, per-node schema record, or only raw transcript?** If the structured record largely exists, Fluency Mode is a few weeks of focused work. If it doesn't, building that record ("Step Zero") is the dominant cost and most of the prompt work waits behind it. That question should be resolved before anything else is scheduled.
