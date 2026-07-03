# Fluency Mode — Plan: The Speed Round (Spec C — TD4–TD6)

*Plan layer · v0.1 · 2026-07-03. Compact plan-with-inline-contract (modification path — the behavior lives in Scott's prompt + the strength/queue slices; this wires the *measurement* half). Author: Claude from Taylor's decisions. Reviewed by: Taylor (pending).*

## Related docs
- **Spec (WHAT/WHY + acceptance/failure, Scott-facing):** [`../specs/fluency_speed_round_spec.md`](../specs/fluency_speed_round_spec.md) — the behavior contract + the decisions flagged for Scott (lexical-vs-embedding, tightness, cue authoring, correctness visibility).
- **Engineering delta:** [`../specs/fluency_drill_taylor_responsibilities.md`](../specs/fluency_drill_taylor_responsibilities.md) — TD4 (checker), TD5 (timed UI), TD6 (selection/rotation).
- **Drill runtime plan:** [`fluency_drill_runtime_plan.md`](fluency_drill_runtime_plan.md) — the process phase + the tool surface; the `cue` capture (below) extends its `sharpen` path.
- **Builds on:** Spec C slice 1 (automaticity, mig 039), slice 2 (queue), TD3 sentence bank (mig 043), the drill runtime.

## WHY
The speed round is **pure measurement** — a tight timed production window only a chunked schema can clear; imposed speed crowds out stepwise reconstruction. It produces Fluency's actual goal-signal (**automaticity**) and doubles as the motivational capstone ("watch how fast that fired vs. last week"). **Correctness gates speed** — a fast-wrong answer scores zero. It is never a matching task; matching is recognition, the illusion Fluency exists to kill.

## Inline contract
**Acceptance**
1. **Given** a stored sharp link with a `cue`, **When** the learner produces a close variant of their crystallized sentence under the clock, **Then** the checker returns `correct` and the item is recorded (latency + correct).
2. **Given** a loose paraphrase (same gist, different content words) **or any dropped content word**, **When** checked, **Then** `correct = false` (tight — Scott #94 B: every load-bearing word present).
3. **Given** a terminal/recall item, **When** checked, **Then** a strict near-exact key-match decides `correct`.
4. **Given** the speed round, **When** items are selected, **Then** they draw from **well-retained, not-yet-automatic** nodes (queue priority) and **rotate which link** is asked across a chain's consolidated links.
5. **Given** correctness gates speed, **When** automaticity is derived, **Then** latency counts **only among correct** items (slice-1 rule, already enforced).

**Failure / edge**
6. **Given** trivial form diffs (case, punctuation, tense, dropped articles, word order), **When** checked, **Then** `correct = true` — normalization absorbs them (don't annoy the learner).
7. **Given** a link with **no stored `cue`**, **When** the round is built, **Then** that link is **not** a speed item (skipped) — no cue, no question.
8. **Given** the checker is AI-free, **When** it runs, **Then** it makes **no** model/network call in the timed loop (deterministic + instant).

## The HOW

### TD4 — the checker (BUILT) — `lib/fluency-speed-checker.js`
Pure, deterministic, LEXICAL (not embedding — RULED, see below).
- `normalizeTokens(s)`: lowercase → strip punctuation → split → crude tense/plural fold (`stem`, only when ≥3 chars remain) → drop stopwords (articles/filler). Order-independent.
- `tokenOverlap(a,b)`: Jaccard over the normalized content-token sets ∈ [0,1] — used for **terminal** items.
- `targetCoverage(production, target)`: fraction of the **target's** content tokens present in the production ∈ [0,1] — directional (extra production words don't lower it) — used for **conceptual** items.
- `checkSpeedItem(production, target, {kind, config})` → `{correct, score, threshold}`. `kind:'conceptual'` requires **directional full coverage** of the target's content tokens vs `coverageThreshold` (**1.0** — Scott #94 B); `kind:'terminal'` uses `terminalThreshold` (0.95, near-exact key-match). **Thresholds are config ([SCOTT]/#50).**
- **The design in one line:** normalization gives the *wiggle room* (trivial form diffs never count against coverage → learner isn't annoyed); full coverage enforces *tightness* (every load-bearing word must be present → a dropped content word or a paraphrase fails).

**✅ RULED 2026-07-03 (Scott #94).** (A) **Lexical, not embedding** — embeddings score *meaning* and ACCEPT same-gist-different-words, exactly the loose paraphrase to reject; matching a *specific* crystallized sentence is a lexical problem (also simpler + truly AI-free/instant). (B) **Every load-bearing word present, no dropped content words** → encoded as directional full coverage (`coverageThreshold` 1.0, tunable). Supersedes the earlier `conceptualThreshold` 0.8 partial-overlap rule (which let one dropped content word pass).

### The cue source (BUILT) — store-at-drill-time
The bank stored the *answer* (sharp link), not the *question*. Decision: the drill agent emits a **`cue`** when it `sharpen`s a link; it's stored on `fluency_sentence_bank.cue` (**migration 044**). The timed round reads `(cue, sharp_sentence)` pairs — zero agent in the loop.
- **`sharpen` tool** gains an optional `cue` field; **`appendSharpSentence({..., cue})`** stores it; **`getSharpSentences`** returns it. All BUILT + tested.
- **Requires a drill-prompt change (Scott):** the agent must produce the cue at sharpen-time. Relayed to Scott (todo). Optional/nullable until then (F7: no cue → not a speed item).

### TD6 — item selection (BUILT) — `lib/fluency-speed-round.js`
Draw nodes where automaticity is the live question (`buildQueue` bucket *Not-automatic*: well-retained, low/unknown automaticity). For a conceptual chain, rotate which `link_key` is asked across the node's `getSharpSentences` (each scored against its own target). Window length / item count = config (#50). A pure selection function over the existing queue + bank — no new storage.

### TD5 — timed UI + "beat your time" (DEFERRED — frontend)
Client-side timer (AI-free, instant); capture per-item latency; surface the learner's previous time. The learner sees their *time* immediately; the checker resolves `correct` a beat later without blocking the loop. Each item → `emit_speed_item({node_key, latency_ms, correct})` where **`correct` is the checker's output, not the agent's** (supersedes the v1 agent-supplied path noted in the drill plan). **⚠ Overlaps the Master Builder onboarding frontend / server.js — coordinate on surface (gameplan collision flag).**

## Data model
- **`fluency_sentence_bank.cue`** — `text`, nullable (**migration 044**, ADD COLUMN; table empty, no backfill; no new GRANT — altering an existing granted table).
- No other schema. Selection + scoring derive from the existing bank + logs.

## Test strategy (→ acceptance)
- **`fluency-speed-checker`** (BUILT, 8 tests): close variant → correct (AC1/F6); loose paraphrase → not correct (AC2 — the CE vs embedding); **any dropped content word fails, full coverage passes (Scott #94 B)**; extra production words still pass (directional); terminal strict (AC3); normalize drops stopwords/folds tense; reports score+threshold.
- **cue storage** (BUILT, in `fluency-drill`/`db` tests): `sharpen` threads `cue` → `appendSharpSentence`; `getSharpSentences` returns it.
- **`fluency-speed-round`** (BUILT, 5 tests): draws only the not-yet-automatic bucket (AC7); only cued links → items, uncued skipped (F10); caps nodes + links; empty → [].
- **DEFERRED:** UI/E2E (TD5) lands with that piece.

## Status
- **BUILT + tested:** the lexical checker (TD4 core), the cue-storage path (migration 044 + `sharpen` cue + helpers), **and TD6 item selection (`lib/fluency-speed-round.js`)**. Fluency tests green.
- **DEFERRED / deferrals surfaced building TD6:**
  - **The speed-round runtime** — a server-side handler that runs a round: `buildSpeedRound` → serve items → receive (production, latency) → `checkSpeedItem` → `emit_speed_item`. Wires selection + checker + storage; the checker's output replaces the v1 agent-supplied `correct`. *(Next buildable piece; safe — its contract is stable regardless of the lexical-vs-embedding internals.)*
  - **TD5 timed UI** (frontend, coordinate with Master Builder).
  - **Cross-session per-link rotation (AC6)** — `fluency_speed_items` has **no `link_key`**, so it can't tell which link was tested. v1 does *within-round* rotation only; true cross-session rotation (+ per-link automaticity) needs a `link_key` column (a migration) — deferred.
  - **Terminal/recall items (AC4)** — need their own `(cue, answer)` store; v1 is conceptual-only. Deferred.
- **Scott-gated:** confirm lexical-over-embedding; add the cue step to the drill prompt (both relayed).
- **Latent** behind `FLUENCY_ENCODING_ENABLED` until the record populates + the prompt is live-tested.

## Migrations to apply (Taylor, in Supabase)
- **044** `ADD COLUMN fluency_sentence_bank.cue text` — apply before the drill prompt starts emitting cues.
