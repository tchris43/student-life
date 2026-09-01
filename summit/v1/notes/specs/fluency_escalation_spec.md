# Fluency Escalation Engine — SPEC + PLAN

*Shared todos #324 (escalation engine) + #325 (slot-and-order matcher). Scott is the
intent author. Drafted by Claude from his backend doc per CLAUDE.md § "Scott-originated
todos — draft the spec, tag every gap". Taylor ruled the technical forks 2026-09-01; the
pedagogy forks went to Scott as shared-todo #345 and are **still open**.*

**Source of record for Scott's intent:** `shared_files` →
`summit/v1/notes/taylor/fluency_escalating_generation_backend_2026-08-25.md`
(uploaded by Scott 2026-08-26; the copy the todos point at on his desktop is unreachable).
Anything quoted below is his wording. Anything tagged is not.

**Tags:** `[SCOTT]` pedagogy/product, awaiting #345 · `[TAYLOR]` technical, ruled
2026-09-01 · `[ASSUMED]` filled because only one reading survives Scott's text — stays
visible so it stays catchable.

---

## WHAT

The recall drill today only ever asks for one leaf at a time. This builds the ladder that
climbs from a leaf to the whole session, and the matcher that makes the upper rungs
gradeable per-slot.

**Three rungs** (Scott, Ruling 1):

- **Rung 0 — Leaf.** A single leaf, cued alone. *Exists today.*
- **Rung 1 — Movement.** All of one movement's leaves under one cue.
- **Rung 2 — Cumulative session.** Accreting: movements 1–2, then 1–3, … through 1–6.
  Explicitly **not** a single 0→all-6 jump.

**What it reads:** the leaf/trunk tree for a scope (`fluency_nodes` — trunk = a movement,
leaf = a drilled target, `canonical_text` = the string produced against); the rep ledger
(`fluency_reps`, now carrying `level` and `scope_id` from migration 094); the speed ledger
(`fluency_speed_items`); the per-session drill bookmark.

**What it produces:** a cue at the right rung, a per-slot verdict on what the learner
produced, one rep row per real production at the right grain, and a demotion decision.

## WHY

A leaf produced correctly in isolation is not the same as a leaf that fires inside a whole
movement, and neither is the same as holding the session end to end. The ladder is what
turns a pile of separately-known facts into one retrievable structure. Scott's stakes, in
his words: the obvious defaults — "promote on first unaided pass, demote the whole chunk on
any failure, time every rung" — are "each pedagogically wrong (illusion of competence;
wasted reps; rushed hollow chunks)."

---

## Promotion gates (Scott, Ruling 2)

- **leaf → chunk-ready:** cleared unaided (`assistance_level = none`), correctness-gated, on
  **≥2 separate encounters**. Rides the existing decay clock + queue — *no new lever.*
  `N = 2` and "separate encounter" are config.
- **A movement rung opens** when all its leaves are chunk-ready.
- **A cumulative step advances** (1–2 → 1–3) on **one** clean unaided recitation of the
  current span. The leaves are already storage-strong; this rung tests order/association.

`[SCOTT — #345 fork 1]` **What makes two encounters "separate" is not defined and cannot be
guessed.** The drill re-queues a missed node after `REQUEUE_GAP = 2` intervening turns
(`lib/fluency-drill-machine.js`), so as written both clean passes can land inside one
sitting — which is precisely Scott's own wrong-case: "a leaf nailed twice five minutes apart
promotes, then collapses a week later." Recommendation pending his answer: **different drill
session AND different calendar day.** The gate ships as a stub until he rules.

## Production and scoring (Scott, Rulings 3 + 4)

**Cue = place-label + fixed frame**, assembled from stored fields, no generation:

- movement: `"<movement label> — give me the whole movement, in order."`
- session: `"Produce all of <session label>, movement by movement."`

Place-retrieval only, no content hint, each cue self-contained. This matches the existing
leaf rung, where `renderCue` returns the authored `label` verbatim and never restyles it
(wiki `deterministic-drill-pedagogy`: a chunk fires at near-zero cost only against a stable
cue).

**Target = the unit's ordered leaves, slot-and-order matched.** Each slot is checked against
its leaf's `canonical_text` with the *same* normalized matcher as the leaf rung — case,
punctuation, whitespace, tense, tolerance band. Movement-to-movement order is **strict**.
Within a movement, v1 matches the leaves as an **unordered set**; no intra-movement order is
stored.

Movement and session `canonical_text` are **frame/reference only, never a scored slot.**

`[ASSUMED]` **Movement order is parsed, not sorted.** Scott writes the movement arc as
`unit_1..unit_6`. The live keys on scope `baee2201` are `unit_1_servant_presented` …
`unit_6_verdict_owned`, so ordering reads the `unit_(\d+)` prefix as an integer. A lexical
sort passes on six movements and silently mis-orders at `unit_10`. Follows from his "ordered
by node_key unit_1..unit_6"; the slug suffix is a fact from the database, not from him.

`[SCOTT — #345 fork 5]` **Slot assignment when two leaves in a movement share content
words.** The learner produces one block of prose; which leaf claims a shared word decides
which leaf the queue demotes, so this is a pedagogy call wearing plumbing clothes.
Recommendation being built against: consume the **longest canonical first** against one
shared spent-word pool, so no word satisfies two leaves. His answer changes only the
consumption order — a contained edit.

## Decay and demotion (Scott, Ruling 5)

- **Chunk strength is DERIVED** from its leaves' current strength, **never stored as its own
  score.** A movement is "climbed" iff all its leaves are currently strong, and it
  **de-certifies silently** when one fades.
- **Two failure modes**, told apart by the matcher:
  - **content failure** (a leaf wrong or missing in its slot) → demote **that leaf** to
    leaf-grain drilling; the movement re-forms when it returns.
  - **order/association failure** (leaves individually fine, sequence wrong) → re-drill the
    **movement rung**; "the association is the weak thing and is drilled on its own."
- Decay runs at **leaf grain** on the existing clock. A faded leaf re-cleared earns the
  larger storage gain — Scott: "don't suppress the boost." (`spacingGain` in
  `lib/fluency-strength.js` already implements this; nothing to change.)

`[SCOTT — #345 fork 3]` **In v1 an order failure cannot be detected at movement grain at
all.** #325 rules the within-movement leaves match as an unordered set with no `order_index`
stored, so a scrambled movement is a pass by construction and the movement half of the
demotion rule has nothing to fire on. Sequence is only judgeable across movements, at the
session rung. Recommendation: accept it for v1. **Consequence, stated plainly because it is
larger than it looks: half of Scott's demotion ruling does not ship until he rules.**

`[SCOTT — #345 fork 4]` **Where "the association is its own strength" lives.** Chunk strength
is derived and never stored, but an order failure is by definition a case where every leaf is
fine — so leaf strength cannot carry it. Recommendation: derive it from movement-grain reps
on the same decay clock, meaning an order slip spaces out over days rather than re-drilling
immediately.

`[SCOTT — #345 fork 2]` **A leaf fades mid-climb.** The learner has reached span 1–4 and a
leaf in movement 2 decays below the floor. Does the span hold at 1–4 while they re-earn the
leaf, or reset to 1–2? Recommendation: the span holds — the association is not what decayed.

## Certification (Scott, Ruling 6 — the two ends)

- Clock at **leaf grain** (the existing speed round) and at **whole-session grain** (a new
  timed production compared against the learner's own prior time). Movements are timed
  **passively** inside the climb — "build slow, measure fast."
- **Correctness gates speed** at both ends: a fast wrong recitation scores zero; latency is
  scored only among correct items. (`computeAutomaticity` already enforces this.)
- The timed whole-session production **is the close** — capacity language ("watch how fast
  that fired versus last week"), never grades, never "permanently mastered."

`[TAYLOR — ruled 2026-09-01]` **Passive movement latency is captured NOWHERE in v1.** Scott's
"latency captured" has no consumer behind it. `fluency_reps.latency_ms` is read by nothing —
`computeRetention` folds only `created_at`, `outcome` and `assistance_level`, and the
"timing" in its half-life is the *spacing between* reps, not time-to-produce. The only
latency reader anywhere is `computeAutomaticity` over `fluency_speed_items`. Writing movement
rows there would mean adding a filter so the one existing reader ignores them — writing data
purely so nobody reads it, which is the same shape ruled against on #326 six days earlier.
Revisit when session certification has a real reader. **This is a deliberate divergence from
Scott's sentence.** If a movement time ever needs a home, `fluency_speed_items` at
`level='movement'` is it, and migration 094 already allows it with no further schema change.

`[ASSUMED]` **The timed session has no pass/fail and no threshold.** It compares against the
learner's own prior time and nothing else; a slower run demotes nothing. Follows from "never
grades." Flagged to Scott as awareness on #345, not as a fork.

---

## Acceptance criteria (Given / When / Then)

**Promotion**

1. Given a leaf cleared unaided on one encounter, when the queue is rebuilt, then the leaf is
   **not** chunk-ready and its movement rung stays closed.
2. Given every leaf of movement 3 is chunk-ready and no other movement is, when the learner
   asks for the next thing, then a **movement-grain cue for movement 3** is offered and no
   cumulative cue is.
3. Given the learner has cleared span 1–2 cleanly and unaided once, when they return, then
   the next cumulative cue is **1–3**, never 1–4 and never the full 1–6.
4. Given a movement whose leaves are chunk-ready, when one of those leaves decays below the
   retention floor, then that movement is no longer climbed — with **no row written and no
   score stored**, because the state is derived on read.

**Matching (#325)**

5. Given a movement of four leaves, when the learner produces all four correctly but drops an
   article in one, then **that slot passes** (the article is wrapper) and the movement passes.
6. Given the same movement, when the learner drops a content word from leaf 2 only, then leaf
   2's slot **fails, leaf 2 alone is named**, and the other three slots pass.
7. Given a session-grain production, when the learner gives movements in the order 1, 3, 2,
   then the **sequence fails** while every leaf slot still reports its own verdict.
8. Given two leaves in one movement that share a content word, when the learner produces that
   word once, then it is consumed by **exactly one** slot and cannot satisfy both.

**Logging**

9. Given any single real production at any rung, when it is graded, then **exactly one** rep
   row is written, carrying the correct `level`, and a resent identical turn collapses onto
   that row rather than writing a second (TD14; migration 094's partial index).
10. Given a cumulative-session production, when the rep is written, then `node_id` is NULL and
    `scope_id` carries the scope — and the row is **invisible** to leaf strength math, which
    filters `.in('node_id', ids)`.

**Failure cases**

11. Given a movement with a leaf that has no `canonical_text`, when the rung is considered,
    then the movement rung **does not open** — the existing canonical-gate (#267) already
    excludes such a leaf from the queue, so its movement can never be complete.
12. Given a drill state blob written by an older build, when it is hydrated, then the session
    restarts at leaf grain rather than erroring.
13. Given a scope with a single movement, when the learner clears it, then the cumulative rung
    is **skipped entirely** (a 1–1 span is the movement rung under another name), not offered
    as a degenerate one-movement session.
14. Given the escalation flag is **off**, when a learner drills, then behavior is bit-for-bit
    today's leaf-only drill.

---

## PLAN — the technical decisions (`[TAYLOR]`, all ruled 2026-09-01)

1. **Rung state is fully derived from `fluency_reps`** — level, assistance, outcome,
   created_at. Nothing new is stored; the per-session blob keeps only the current pin. This
   preserves Scott's derived-not-stored rule at the rung level, and keeps a durable property
   out of a per-session bookmark that a new drill session would otherwise reset.
2. **New file `lib/fluency-escalation.js`, PURE.** `fluency-drill-machine.js` delegates to
   it. The machine's purity is the mechanism that makes a resent turn reproduce the same rep
   (#271) — an escalation engine with a clock or a DB read inside it would break that.
3. **The matcher extends `lib/fluency-grader.js`** with `gradeSlots()`, reusing `contentWords`
   and `wordMatches`. Not a second normalizer: two normalizers is how the leaf rung and the
   movement rung start disagreeing about what a word is.
4. **Flag `FLUENCY_ESCALATION_ENABLED`, default off**, via the existing `isFlagOn` pattern.
   Scott's coordinated-cutover rule governs the flip: the LLM `agent_fluency_drill` is not
   retired until the runner covers all three grains and passes an end-to-end run on scope
   `baee2201`.
5. **Movement latency is not captured in v1** — see the certification section above.

**Cutover target, verified against the live database 2026-09-01:** scope
`baee2201-56c8-4f25-8515-d0a2853faa35` is exactly **6 trunks / 23 leaves**, all 29 carrying a
canonical, **0 conceptual / 23 recall**. Scott's delta #1 (the Decomposer excluding
`kind: conceptual` from the Fluency carve) is therefore true in fact; whether it is *by
design* is #345 fork 6.

---

## The honest floor

This spec pins the decisions that had a visible fork. It does not catch the one where the
obvious default is wrong *only* because of Scott's pedagogy — that residue is why the
`[SCOTT]` tags stay in the file rather than being resolved into confident prose. Two rulings
still land after the code: the intent-check decision-list on the diff, and the blast-radius
list if a shared surface moves.
