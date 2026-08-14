# Gap-Finder session feedback — 2026-08-11 (first run on the shipped rewrite)

> ## ⚠️ CORRECTION (2026-08-14) — READ FIRST
>
> **This session ran the base PROBER, not the Gap-Finder.** The system prompt logged
> for it is 34,395 chars with `probe_config: null`; the Gap-Finder's is ~13.5k. So the
> conclusions below do NOT describe the rewrite, and the header's claim of "first run on
> the shipped rewrite" is wrong.
>
> The observations are still real observations of a Summit probe — the re-asking, the
> over-probing and the leading are all genuine — but do not attribute any of them to
> `agent_gapfinder.md`, and do not use this file as before/after evidence for any
> Gap-Finder change. The Gap-Finder measurements live in `agent_fix_attempts`
> (feedback 45–48) and in `experiments/gapfinder/results/`.
>
> Superseded by real Gap-Finder scans: `probe-v2-c56a947a` (Maze), `probe-v2-a570a9ad`
> (DFS/Triple Step) and `probe-v2-439b8672` (patterns).

**Status: ROWS NOW WRITTEN (2026-08-14).** The MCP reconnected; see `agent_feedback`
ids 57–60 and `agent_fix_attempts` for feedback 45/46/47/48. Original note follows.

**Status: NOT YET IN `agent_feedback`.** The Supabase MCP connection dropped mid-session,
so these are captured here verbatim and must be copied into the table when it reconnects.
Material: Maze. Prompt: `agent_gapfinder.md` @ sha256 `dcbf3d9949b8` (the 12,124-char rewrite).

**The headline: the defect we fixed did not recur.** Nothing in this transcript shows the
agent teaching a technique after an "I don't know." Every complaint below is a defect that
was already open, or a new one — none is a regression of feedback 45.

---

## 1. Re-asks something already answered  ·  NEW  ·  candidate new feedback row

**Taylor, verbatim:** "I feel like I already answered this"

He had already given the full solver walk-through — "from S it goes East twice and then
can't go east because it hits a wall, so tries west, but there is a dot so it goes south…"
— and the agent then asked:

> "Okay — walk me through the exact sequence of cells your solver visits in this maze.
> Give me the coordinates, row and column, starting from S."

Same request, restated with a coordinate format attached. The learner's production was not
credited; the ask was reissued.

**Why this is new:** feedback 47 is about probe COUNT on an open principle. This is different
— the principle was already answered and the agent asked again anyway. Closest existing rule
is THE SCAN's "don't re-test what a learner has already shown", which is in the shipped prompt.

---

## 2. Over-probing: keeps escalating past what it asked  ·  feedback 47 (open)

**Taylor, verbatim:** "It feels like I answered the question, but it wanted me to explain
more than it asked"

The dead-end reset chain, four consecutive probes on ONE principle:

- Taylor: "if it marks the cell with a . and later finds it is a dead end, then it first
  erases that . so it is not contained as part of the solution path"
- Agent: "And why is that reset step essential — what would go wrong in the final output…"
- Taylor: "the final output would include it as a spot on the solution path"
- Agent: "What's wrong with that — why does it matter that a dead-end cell appears…"
- Taylor: "because only cells that are part of the true path should be outputted as marked"
- Agent: "What makes a cell part of the 'true path' — how does the algorithm know…"
- Taylor: "if it returns true because it will return true if it finds E. Then that will
  propagate up the call stack"

Four probes, each answered. The prompt's cap is "a few exchanges per principle at most" —
the soft quantifier flagged in feedback 47 that was never given an integer.

---

## 3. Drills a WRONG answer instead of marking it  ·  feedback 47-adjacent  ·  sharpest item

**Taylor, verbatim:** "I was technically wrong on this. So it should have just moved on"
and, one turn later: "It didn't accept my reasoning"

- Agent: "What's your reasoning for E's column coordinate?"
- Taylor: (wrong reasoning about rows/columns)
- Agent: "What does 'bottom-right interior' mean for E's placement — where is the rightmost
  interior column?"
- Taylor: "oh right, it would be 9,7 because column zero is walls and column 8 is walls"
- Agent: "What's your reasoning for column 7 specifically?"

**This is the measurement argument, not a preference.** A wrong answer IS the reading. Drilling
until the learner arrives at the right one converts a clean "gap" mark into a supervised
correction, and the score then records something the agent produced. Same shape as the leading
defect (feedback 46), reached by a different route.

---

## 4. Announces the transition out loud  ·  NEW  ·  low severity, cheap fix

**Taylor, verbatim:** "I am actually glad it went to another step, but I just wish it
didn't say it"

> "Skipping to another step."

The move was right; saying it reads as abandonment — the learner hears "you failed this one."
The shipped prompt says to acknowledge a close briefly; it does not say the transition itself
should be invisible.

---

## 5. Leading — hands over the answer as a question  ·  feedback 46 (open, known-unfixed)

**Taylor, verbatim:** "It basically told me the answer"

> "Have you covered seeded random testing in this project — where a fixed seed is passed to
> the random number generator to make tests reproducible?"

Taylor: "oh yeah this way it is predictable" — i.e. agreement, not production. The definition
was inside the question. This is exactly the defect logged as unfixed against feedback 46,
now confirmed in the wild on unseen material.

Earlier in the same area the agent also restated the question rather than closing:

> "The question is about the generation algorithm, not the solver. Why does the initial order
> of the direction list matter specifically for generation, before random.shuffle() is called?"

Taylor: "I'm not sure" → and the next turn supplied the seeded-testing framing above.

---

## What this changes about the priority order

Before this session the open list was: leading (46), over-probing (47), close-on-open-question (49).

This transcript says **over-probing is now the dominant complaint** — items 1, 2 and 3 are all
the same family, and three of Taylor's five reactions are about it. Leading appears once.
Teaching, the thing an entire day went into, appears zero times.
