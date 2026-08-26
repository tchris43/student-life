# Probe session screen — redesign spec

**Status:** approved in chat 2026-08-20 (Taylor). Scope is the SESSION screen only.
**Not in scope:** `#resultScreen` and the report renderer — a concurrent agent owns those.
**Collision flag:** `AGENT-FLAG: probe-session-spine` in the gameplan.

---

## WHY

The session screen reads as a ChatGPT clone: alternating speech bubbles, an infinite
scroll, an assistant persona, and a thin composer at the bottom. That framing tells a
learner "this is a chat, answering is optional." A probe is an assessment with a
beginning, a middle, and an end, and the screen should say so.

Second problem, discovered while specifying this: **the progress indicator has never
worked in production.** `public/probe-progress.js` parses a counter (`area 3 of 6`) out
of a bracketed tag the Prober is supposed to emit. Scott's prompt edit (shared-todo
#220) never landed, so every real turn hits the null path and the bar renders nothing.
The learner has no sense of length at all.

## WHAT

A stepper rail carrying the session's spine, a single focused question owning the main
column, and a split pane for the closing transfer problem.

### Data the rail needs — all of it already exists server-side, none of it is exposed

| Need | Source | Note |
|---|---|---|
| concept names, in order | `principleLabels` (id → label), from the decomposition | `lib/probe-v2.js:1526` |
| which concept is current | `probe_state.principle_id` | `sessions.probe_state`, migration 076 |
| questions spent on it | `probe_state.probes` | cap is TWO — `buildScanStateLine`, `lib/probe-v2.js:717` |
| which concepts have closed | derived: any principle behind the current one | |

Requires **one new read endpoint**. `probe-progress.js` is retired once it lands — the
prose-tag parser is strictly worse than reading the runtime's own state.

### Progress model — slots retired, not questions asked

Denominator = `concepts × 2 + 1` (the trailing 1 is the transfer problem, so the bar
cannot read 100% while a step remains).

A **closed** concept retires both of its slots however few it actually spent. An **open**
one retires only what it has spent. So a learner who closes a concept in one question
jumps two slots for the price of one, and the bar moves *faster* for a learner who is
solid. It still lands on exactly 100% at the end.

A naive "asked / total possible" bar was rejected: a strong learner would top out near
50% and the bar would read as punishment for being right.

Ruled out by Taylor 2026-08-20:
- **No time estimate.** Minutes anywhere on the screen.
- **No per-concept slot pips.** A hollow "spared" pip risked reading as a gap rather
  than as credit. The green `Closed in 1` label carries the same signal in words.

## SCREEN STATES

| State | Rail | Main column |
|---|---|---|
| Booting / resumed | skeleton, no numbers | "Picking up where you left off" |
| Probing | current concept, done/upcoming, slot bar | the question + composer |
| Prober in flight | unchanged | question stays put; a quiet indicator, not a bubble |
| Reviewing a past concept | ring on the reviewed step; **progress does not rewind** | read-only exchange + back bar |
| Transfer problem | collapsed to a 64px icon strip | split pane; composer posts to `/api/probe/v2/transfer` |
| Scoring → report | — | hands off to `#resultScreen` |

## FAILURE / DEGRADED CASES

**Given** the session has started but the server has not yet picked a `principle_id`,
**when** the rail renders, **then** it shows the full concept list with no current
marker and no progress figure — it never guesses "concept 1."

**Given** a Pre-Test probe, which walks no decomposition and therefore has no concept
list, **when** the rail renders, **then** it shows the current problem number with no
total and no list. It does not fabricate a spine.

**Given** the endpoint fails or returns nothing, **when** the rail renders, **then** the
session screen still works with the rail empty. The rail is orientation; it is never a
precondition for answering a question.

**Given** a concept somehow exceeds the two-question cap, **when** progress is computed,
**then** the bar clamps at 100% rather than overflowing.

## ACCEPTANCE CRITERIA

1. **Given** a probe with 5 concepts where 2 have closed and the third has taken one
   question, **when** the learner opens the session, **then** the bar reads 45%
   (5 retired of 11) and the readout reads "3 of 5 concepts."
2. **Given** a concept that closed after one question, **when** the rail renders it,
   **then** it is labelled `Closed in 1` in the success colour.
3. **Given** the learner clicks a finished concept in the rail, **when** the review
   opens, **then** the rail still marks the *actual* current concept as current, and the
   reviewed step carries a ring instead.
4. **Given** the transfer problem is posed, **when** the split pane opens, **then** the
   composer posts to `/api/probe/v2/transfer` and not to the chat endpoint.
5. **Given** any state above, **when** the screen renders, **then** no speech bubble,
   avatar, or assistant persona appears anywhere.

## CONSTRAINTS

- **Palette:** the results screen's blue-and-white tokens (`#2563eb` / `#eff5ff` /
  ink `#0f1b2d`). Session and report must not read as two products.
- **Do not disturb** the share/consent controls (`shareAsk`, `shareAskResult`) — they are
  a consent boundary shared with the result screen, not cosmetics.
- **Do not touch** `#resultScreen`, the `.gv-*` / `.db-*` / `rep*` code, or the report
  CSS block while the concurrent agent holds them.
- The rail's concept list and the report's arrival-screen principle map (migration 087)
  must show the same names in the same order — both read `principleLabels`.

## REFERENCE

Approved visual direction: the interactive mock built 2026-08-20 (three views —
concept probe, reading a concept back, transfer problem).

---

## AMENDMENT 2026-08-26 — "concept names" was the wrong noun. The spec caused a leak.

**What this spec got wrong.** The data table above says the rail needs *"concept names,
in order"* and names `principleLabels` (id → label) as the source. `label` is not a name.
`agent_decomposer.md` tells the Decomposer that everything it produces is *"confidential
ground truth — never shown to a learner"* and to *"be fully explicit: state the correct
answer and the reasoning plainly."* The Decomposer obeyed. `label` is therefore a full
ground-truth **assertion**, and this spec routed it to the learner's screen as if it were
a heading.

This is a **design bug, not an implementation bug** — the code did exactly what the spec
asked. `server.js:9378` even reasons about the firewall (*"allowlists {id, label} and
drops seed answers, rubrics, bridge_value"*) and lets `label` through, because this spec
had already declared it safe.

**What it cost.** Live walk 2026-08-26 (`notes/walk_2026-08-26.md`), material `DFS`:

> `Now: Memoized Fibonacci runtime: O(n) time because each of the O(n) distinct
> subproblems is computed exactly once`

and, in the same decomposition, `P11: Triple Step recurrence: ways(n) = ways(n-1) +
ways(n-2) + ways(n-3), with base cases ways(0)=1, ways(1)=1, ways(2)=2` — the literal
answer to the question the scan then asked. Handing the learner the answer before asking
does not degrade the diagnostic; it invalidates it.

### The corrected contract

**A concept's SHORT NAME is what the learner may see. Its LABEL is ground truth and is
not learner-facing at any point during a scan.** The name is derived server-side, at the
`pickConcept` allowlist, and only the name crosses the wire.

| | Learner, mid-scan | Prober / Scorer / professor |
|---|---|---|
| `label` (full assertion) | never | yes |
| derived short name | yes | n/a |

**Derivation (deterministic, no model call):** take the label up to the first `:`, `—`,
`–` or `;`, drop a trailing parenthetical, trim. If what remains is empty or longer than
six words, or carries a relational operator or an unbalanced parenthesis, there is
**no name** — the rail says `Area N` and the concept-change marker goes **nameless**
(`New area` / `Back to an earlier area`). Nothing is fabricated and nothing long is
shown.

**The marker is never suppressed** (Taylor ruled 2026-08-26). Dropping it was the first
draft, and it was wrong: no name derives on 72 of 373 published concepts, and the marker
exists (2026-08-24) precisely because a new-concept question looked identical to a
follow-up. Silence on one concept in five would restore the bug the marker was built to
fix. The seam is visible; the concept is not disclosed.

### Acceptance criteria

1. **Given** a concept whose label states its own answer, **when** the scan moves onto it,
   **then** neither the heading nor the rail contains any text after the label's first
   separator.
2. **Given** a label with no separator and more than six words, **when** the scan moves
   onto it, **then** the concept-change marker reads `New area` — present, carrying no
   concept text — and the rail row reads `Area N`.
3. **Given** any scan, **when** the `/spine` response is read off the wire, **then** no
   concept object carries text from after the label's first separator. (Stated this
   way, not as *"never contains the full label"* — a label that is already a short
   name, `Recursion tree`, crosses the wire verbatim and is supposed to.)
4. **Given** a head that carries a relational operator (`=`, `<`, `≈`) or an
   unbalanced parenthesis, **when** the name is derived, **then** there is no name.
   `Total revenue = P × Q` is six words and is the answer; `Recursion tree (n calls`
   is a fragment. Both fail to `Area N`.

### The honest floor — this does NOT close the leak completely

Measured against all 373 principle labels in the 29 published materials (2026-08-26,
after the intent-check hardening): **301 yield a clean short name; 72 do not** and fall
back to `Area N`. Suppressing relational notation and unbalanced parens cost 11 more
names than the first draft and closed `Total revenue = P × Q` and `Runtime (O(n))`.

**What is left is prose that asserts without notation** — `Tight specs make drift
mechanically detectable`, `Elasticity is not slope`. A deterministic rule cannot tell a
six-word name from a six-word claim, and no amount of tuning will. Ruling on which of
the 301 are still claims is a pedagogy read, not a code change.

**The complete fix is a Decomposer contract change** — a separate `name` field, authored
short and assertion-free, with this derivation as the fallback for already-carved
materials. That is a prompt edit and follows the four-step process in CLAUDE.md; it is
not in this amendment.

### Also amended

The CONSTRAINTS line *"the rail's concept list and the report's arrival-screen principle
map must show the same names"* no longer holds and is **withdrawn**. The report is
post-scan — disclosure there is the point — so it keeps the full label. The rail is
mid-scan and does not.
