# Fluency Mode — The Speed Round (Spec)

*Spec layer (WHAT/WHY + acceptance/failure) · v0.1 · 2026-07-03. The **measurement** half of the drill. Behavior contract — no implementation. Pedagogy-facing; the decisions at the bottom need Scott's ruling. Companion plan: [`../plans/fluency_speed_round_plan.md`](../plans/fluency_speed_round_plan.md). Part of **Spec C — Drill Runtime** (TD4–TD6).*

> **Note on order:** the checker (TD4) + cue storage were built ahead of this spec (committed `d913b66`). **Scott RULED the flagged decisions 2026-07-03 (shared-todo #94)** — see the ruled decisions at the bottom; the checker was updated to match (directional full coverage). This spec is the contract they answer to.

## WHY
The speed round is **pure measurement** — a tight timed production window only a *chunked* schema can clear. Imposed speed crowds out stepwise reconstruction: a consolidated chain fires the link; a chain still being reasoned out can't beat the clock. It produces Fluency's actual goal-signal — **automaticity** — and doubles as the motivational capstone (the learner races their own previous time; the session ends on capacity language — "watch how fast that fired versus last week" — never grading). It is **never a matching task**: matching is recognition, the illusion Fluency exists to kill.

## WHAT (the behavior)

**The window.** At session end, after the unhurried process phase, the learner produces against the clock, one item at a time. **Build slow, measure fast** — never mixed into construction. The learner sees their **time the instant they finish**; correctness resolves a beat later without blocking the next item.

**Two item types:**
- **Conceptual (a load-bearing link):** the cue asks for a specific link in a consolidated chain; the learner produces **their own sharpened link**.
- **Terminal / recall:** the cue asks for a crisp answer; the learner produces it fast.

**Correctness is deterministic — the agent does not judge it.**
- **Conceptual:** matched against the learner's **own stored sharp link**. The standard is **tight**: **every load-bearing word must be present** (Scott #94 B — no dropped content words). Trivial differences (case, punctuation, tense, a dropped **article/stopword**, word order) **pass** — the learner is not dinged for wording noise; a **dropped load-bearing word**, or a reworded restatement that loses the precise words, **fails**.
- **Terminal:** a strict, near-exact match to the answer.

**Correctness gates speed.** A fast **wrong** answer scores **zero** automaticity; speed is scored **only among correct** items.

**Rotation.** For a conceptual chain, **rotate which link is asked** across the learner's consolidated links — never fixate on one — so the whole chain must be consolidated, not one rehearsed string. Each link is scored against its own stored form.

**Selection.** The round draws nodes where automaticity is the live question — **well-retained but not-yet-automatic**. (A fading node is a *retention* problem, surfaced in the drill queue, not here.)

**Cues come from the drill.** A speed item needs a *question*; the sentence bank stores the *answer* (the sharp link). So the drill agent captures the **cue** when it sharpens a link — stored per learner, per link. The timed round reads (cue, answer) pairs; **no AI runs in the timed loop** (deterministic + instant).

**Closure.** Ends on **capacity** language drawn from the measurement, never grading.

## Acceptance criteria
1. **Given** a consolidated link with a stored cue, **When** the learner produces a close variant of their crystallized sentence under the clock, **Then** it is scored **correct** and recorded (time + correct).
2. **Given** a loose paraphrase (same idea, reworded, precision lost) **or a production missing any load-bearing content word**, **When** scored, **Then** it is **incorrect**.
3. **Given** trivial form differences (case, punctuation, tense, a dropped **article/stopword**, word order) with **every load-bearing word present**, **When** scored, **Then** it is **correct**.
4. **Given** a terminal/recall item, **When** scored, **Then** a **strict near-exact** match decides correctness.
5. **Given** a fast but **wrong** answer, **When** automaticity is computed, **Then** it contributes **zero** (correctness gates speed).
6. **Given** a conceptual chain drawn across a session series, **When** items are selected, **Then** **which link is asked rotates** across the learner's consolidated links.
7. **Given** selection, **When** it chooses nodes, **Then** it draws from **well-retained, not-yet-automatic** nodes.
8. **Given** an item, **When** presented, **Then** the cue + a timer show; on submit the learner sees their **time immediately**.
9. **Given** the round ends, **When** it closes, **Then** it uses **capacity** language, never grading.

## Failure / edge
10. **Given** a link with **no stored cue**, **When** the round is built, **Then** that link is **not** a speed item (skipped); if no items exist at all, the round is skipped and the session closes on the process phase.
11. **Given** the learner produces nothing / times out, **When** scored, **Then** it is **not-correct** (non-production = zero automaticity).
12. **Given** the timed loop, **When** an item is scored, **Then** **no AI/LLM judgment** runs inside it — scoring is deterministic and instant.
13. **Given** the learner abandons mid-round, **When** they return, **Then** recorded items stand; the timed round is a **fresh measurement** each session (not resumed).

## Decisions — RULED by Scott 2026-07-03 (shared-todo #94)
- **A. Lexical vs. embedding (the #81 revisit). → RULED: lexical, not embedding.** Embeddings score *meaning* and accept same-idea-different-words — exactly the loose paraphrase to reject. A normalized lexical match (forgive form, reject reworded content) fits "tight, reject paraphrase" and is truly AI-free. *Implemented in `lib/fluency-speed-checker.js`.*
- **B. How tight is "tight." → RULED: every load-bearing word must be present — no dropped content words.** (Reverses the earlier "allow ~one dropped content word" lean.) Encoded as **directional full coverage**: every content token in the target must appear in the production (`coverageThreshold` default `1.0`, tunable — Scott may loosen later without a code change). Extra words in the production don't fail it — the ruling constrains *presence*, not verbosity.
- **C. Cue authoring. → RULED: the agent's own judgment per link, not a fixed template.** (Prompt work — Scott's lane; lands in the drill prompt, not this checker.)
- **D. Terminal strictness. → RULED: strict near-exact match (confirmed).** Terminal/recall items use the stricter `terminalThreshold` (near-exact key-match), distinct from the conceptual coverage rule. *(Ref AC4.)*
- **E. Anything missing? → RULED: spec reviewed in full, no gaps.** Speed-round behavior contract is locked; safe to build against.

> **Carry-over (unruled, low-stakes):** an earlier draft of this section had a *Decision D — correctness visibility* (show the learner only their time, right/wrong fed to automaticity silently). It was **not** in the version Scott ruled on (that version's D was terminal strictness, above). It remains an engineering default per the "never grading" closure rule; flag to Scott only if per-item right/wrong display is later wanted.

## Config defaults (engineering — tunable, not load-bearing; Scott may override)
- Round length / item count; selection breadth (top-N not-yet-automatic nodes); the tight-match threshold; "beat your time" scope (per node). All config (#50), sane defaults set in code.

## Non-Taylor decisions (settled — engineering picks, no ruling needed)
Selection order, the client timer, rotation mechanics, abandon/empty handling — plumbing that follows from the checker + queue. Defaults in the plan.
