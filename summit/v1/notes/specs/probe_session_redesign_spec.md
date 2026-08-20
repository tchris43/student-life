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
