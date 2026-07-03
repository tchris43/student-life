# Fluency Mode — Drill Runtime Engineering Responsibilities (Taylor)

*Handoff document · 2026-06-29. Companion to `Fluency_Mode_Taylor_Responsibilities_v0_1.md` (the substrate build, T0–T16) and to the finished prompt `Fluency_Mode_Drill_Prompt_Developer.md`. This doc is the **delta**: what making the drill prompt live on the website now requires, beyond the substrate. It does not restate v0_1 — it extends it.*

This is the "wire the prompt up and ship it" layer. v0_1 built the record the prompt reads and writes; this list is what the finished prompt assumes around it. Items are written assuming the codebase is in view. The gating question **T0** (does the Project Layer already persist a structured per-node record, or only transcript?) still governs the size of everything here.

---

## What v0_1 already covers (pointer, not restated)

The encoding record + verbatim phrasing (T1), rewritable/versioned trace (T2), scope/unlock + partial flag (T3–T5), terminal-only write path (T6), rep history (T7), derived strength (T8), decay clock (T9), the prioritized queue (T10), source access (T11), timing capture (T12), standalone routing + read/write surface (T13), repair-then-drill write-back (T14), entitlement/unmetered (T15). **All still required.** The items below are new or sharpened by the finished prompt and the 2026-06-29 prompt-side decisions.

---

## 1. The input contract — the prompt's first message (NEW, blocking)

**TD1.** The prompt reads "the encoding record," "the queue is computed for you," and "persistent source material," but does **not** define what arrives in its context — every sibling prompt (Agent 3, the Prober) has an explicit first-message contract; this one needs one built. Assemble and inject, as the drill agent's opening context:

- the computed **queue** (due nodes, in priority order — T10);
- per due node, its **encoding record slice**: trace + verbatim snippets, trunk/leaf `type`, `is_thin` / `is_partial` / `shaky` flags, scope, rep-history-derived strength (T1, T7–T9), and the node's **sharp-link bank** (TD3);
- the **gameplan-annotated surface** for the node's neighborhood (so cold leaves can be originated — scope rulings: surface = full gameplan annotated by the record, not the record alone);
- **read access to persistent source material** at drill time (T11) for novel cases.

Until TD1 is specified, the prompt is not runnable. This is the top engineering blocker.

## 2. The tool surface — the verbs the prompt calls (NEW, blocking)

**TD2.** The prompt says "log every rep," "set the partial flag," "write the regenerated reasoning back," "emit speed-round items" — but names no tools. Define the runtime tool contract (names are engineering's; the prompt needs the verbs to exist):

- `log_rep(node_id, assistance_level, latency_ms, outcome)` — append-only, multiple per node per turn allowed (T7; [Rul-Str] #7). `outcome` is binary pass/fail; `assistance_level` on the five-tier ladder + operational/conceptual; a **conceptual nudge logs as a weak pass, never a fail** ([Rul-Str] #1).
- `set_partial(node_id)` — set at drill-time on discovery of a hollow leaf (T5; cleared server-side at a later close).
- `write_trace(node_id, regenerated_reasoning)` — repair write-back, versioned (T2/T14).
- `emit_speed_item(node_id, latency_ms, correct)` — speed-round result (T12).
- sentence-bank read/write (TD3).

## 3. The sentence bank — store the learner's sharpest links (NEW — from P14.5)

**TD3.** The 2026-06-29 prompt added a responsibility the original spec didn't have: the drill **pressure-tests and polishes each load-bearing link toward the learner's own sharpest phrasing** — a per-learner "sentence bank." Engineering:

- Store, per node/link, the learner's **sharpened load-bearing link(s)** — their own words, never authored phrasing. This is a natural extension of the versioned, rewritable trace (T1/T2); it is stored encoding, not new machinery.
- **Overwrite-with-sharper / versioned:** when the learner later produces a tighter version of their own link, it can replace (or version over) the stored one. Decide version vs. overwrite consistent with T2.
- Allow **more than one accepted crystallization** per link for the rare learner with two equally-consolidated forms.
- Per-learner by construction: **learners converge on different sharpest outputs** — never a shared canonical key.

## 4. The speed round — deterministic scoring + timing (NEW/sharpened — from P15)

**TD4. Deterministic correctness checker (not the LLM agent).** The speed round's correctness gate is decided as **deterministic near-exact match to the learner's own stored sharp link** — AI-free. Build a checker that: normalizes (case, punctuation, whitespace, tense), then accepts within a **tolerance band** (edit distance / token overlap) against the stored sharp link(s) from TD3. The **agent does not judge the match** — it hands the production to this checker, which renders correctness. Tune the tolerance band (too tight dings a dropped article; too loose passes a near-miss). Recall/terminal items check against a fixed answer key (fully deterministic).

> **✅ RESOLVED (Scott, shared-todo #81, 2026-07-03): deterministic SEMANTIC (embedding) match — tight threshold.** Scott confirmed embedding-based semantic match honors the "AI-free / deterministic" intent for TD4. This supersedes the lexical tolerance-band description in the paragraph above **for conceptual-link items.** Build it: **embedding match for conceptual-link speed items** (precompute the embedding of the learner's stored sharp link (TD3), embed their production at speed-time, accept on cosine similarity above threshold — deterministic, instant, no LLM judge in the timed loop); **strict deterministic key-match for terminal/recall items** (unchanged). **Threshold is TIGHT, by ruling (Scott's Q2 caveat):** the point of fluency mode is that a link is drilled down to a polished, precise sentence, so at speed-time the learner must produce a *very close* version of that crystallized sentence — accept close variants of the drilled sentence, **reject a loose paraphrase that keeps the gist but loses the precision.** Neither pure verbatim nor "any faithful wording." The optional "ambiguous middle" similarity band (benefit-of-the-doubt / escalate a rare item to a single cheap LLM-judge call) is Taylor's engineering call, but must stay **within the strictness steer** — benefit-of-the-doubt must not soften the precision requirement. Checker implementation is now unblocked.

**TD5. Timed production UI + "beat your time."** Client-side timer (the timing is AI-free and instant); capture per-item latency (extends T12); surface the learner's previous time so they push to beat it. **Correctness gates speed:** a fast wrong answer scores zero automaticity; latency is scored only among correct items ([Rul-Str] #3). The learner sees their *time* the instant they finish; the correctness/automaticity score may resolve a beat later without blocking the loop.

**TD6. Item selection + link rotation.** The speed round draws the nodes where automaticity is the live question (well-retained, not-yet-automatic — T10 priority). For a conceptual chain, **rotate which load-bearing link is asked** across the learner's consolidated links (each scored against its own stored sharp form) — never fixate on one. The raw numbers (window length, item count) are config (#50), not hardcoded.

## 5. Variant compile (mechanical — mirror Probe)

**TD7.** Ship a developer variant (carries the `[Fluency — <phase> — Tier <N>]` tags) and a live variant (tags stripped), the only difference being the tag block — same pattern as the Prober developer/live split. Handle variant selection at build/deploy, with a tag-strip backstop at the render layer.

---

## What is NOT engineering — leave for Scott's testing

These gaps in the prompt are **prompt-refinement, surfaced by testing**, not engineering — flagged so they aren't mistaken for build items:

- The **sharpening procedure** (how to push phrasing tighter without supplying phrasing — the Rule 1 tightrope; when a link is "sharp enough" to enter the bank). Newest mechanic; needs live testing.
- The **process-phase → speed-round transition** (what tells the agent a node/session is done building).
- The **originate-cold-leaf vs. consolidate-built-node** runtime branch.

The Prober reached its current form over seven revisions of real-session testing; this drill prompt is a v1 draft that has had none. Expect testing to send it back for tightening before it's final.

---

## Dependency map

TD1 (input contract) and TD2 (tool surface) are the blocking pair — nothing runs without them. TD3 (sentence bank) extends T1/T2 and feeds TD4. TD4/TD5/TD6 (speed round) extend T12 and depend on TD3. TD7 is mechanical. All of this sits on the v0_1 substrate (T1–T14); **T0's gating question still sizes the substrate work underneath it.**
