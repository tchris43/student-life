# Decision: probe gaps — accumulate into one growing course, or spawn a course per probe?

**Date:** 2026-08-13
**Drove-by:** ⬜ OPEN — Taylor raised the question; **not yet ruled.**
**Status:** ⬜ UNRULED. Facts + forks scaffolded by Claude; the ★ sections below are Taylor's.

> **Why this one gets a log** (INDEX default is "skip unless pedagogy-operationalization or
> prompt-content"): the load-bearing sub-question — *when has a gap been hardened enough to stop
> re-testing it?* — is pedagogy encoded as a rule, and the term-vs-concept routing it depends on is
> Scott's distinction. That clears the bar. The storage mechanics do not, and are out of scope here.

---

## What was decided

Nothing yet. **The question:** in a class where a professor runs a probe per topic across a
semester, should each probe produce its own course, or should gaps fold into ONE growing
per-learner course that hardens over time?

Raised by Taylor 2026-08-13 while considering how the committed fall-pilot professor would actually
use Summit across intro CS and CS 391 — *"maybe rather than having it create a new course for them
for each probe they do, it could just add the gaps to a current course/fluency mode so that it is a
growing course aimed to harden their understanding."*

## Why it surfaced now

Migration **078** (`sessions.probe_gap_classes`, 2026-08-13) persists the Scorer's per-principle
`concept | term | polish` classification, on the stated rationale that *"a concept gap earns a unit
in the course the Architect builds. A term gap earns a drill."* That routing presupposes a
**persistent destination**. A course discarded after one probe gives the classification nowhere to
accumulate, so 078's value is only realised under the accumulate model.

## Current behavior (what exists today, for the record)

- `onScored` ([server.js:8251](../../server.js#L8251)) returns immediately when `meta.projectId` is
  null — a **standalone probe writes nothing durable**. Only project-bound, `stage='first_session'`
  probes fold gaps into a `learner_diagnostic` memory the Architect reads, and the hook then flips
  the project to `stage='normal'`.
- So today the bridge is **strictly first-session**: a *second* probe against the same project has
  no path into the existing course at all. That is the gap this decision closes, in one direction
  or the other.
- Fluency Mode exists as a drill destination (`FLUENCY_ENCODING_ENABLED` on since 2026-07-23).

## Files / surfaces affected

- `summit/v1/server.js` — the `onScored` hook (the only bridge from a scored probe into durable state)
- `summit/v1/lib/probe-v2.js` — `runScoringTrigger` / the `onScored` contract
- `summit/v1/lib/first-session-probe.js` — `buildProbeMemoryText`, currently first-session-shaped
- `summit/v1/migrations/078_sessions_probe_gap_classes.sql` — the routing signal this consumes
- `summit/v1/db.js` — `recordMemory`, `getProject`, `setProjectStage`
- Architect / Curriculum-Designer prompts — **Scott's lane** for the retire rule and the merge rule

## Related memory / notes

- `project_summit_fluency_mode_built.md` — the drill destination for `term` gaps
- `project_summit_fluency_v7_cutover.md` — ⚠️ `get_canonical` is inert until Scott's prompt calls it
- `project_summit_curriculum_designer_flag.md` — course construction sits behind a dark flag
- `project_summit_summer_2026_gameplan.md` § FALL PILOT — the usage shape driving the question
- Shared wiki page `coding-interview-prep` — the market-side half of this session

---

## ★ WHY this choice — TAYLOR WRITES ★

<Unruled. Fill this in when you decide — this is the IP-defining section and must be yours,
not a Claude paraphrase of the conversation.>

## ★ Alternatives considered — TAYLOR WRITES ★

<See the forks below for what's on the table; write the reasoning in your own words.>

## ★ Tradeoffs accepted — TAYLOR WRITES ★

<What does the chosen model give up? What would prompt a revisit?>

---

## Forks Claude surfaced — TAYLOR RULES (→ = Claude's recommendation, not a decision)

1. **Course-per-probe vs. one growing course per learner-per-course.** → **one growing course.**
   Twelve disposable courses are individually worthless to keep, so switching costs nothing — which
   directly contradicts the per-learner encoding trace the business model treats as the moat.

2. **Scope of "one course" — per learner, or per learner *per class*?** → **per learner per class.**
   A student in intro CS *and* CS 391 has two distinct hardening targets; merging them buries the
   391 signal, which is the one with a dated consequence attached.

3. **Dedup: what happens when the same principle is probed twice?** → **update in place, keep the
   history.** Needs a rule for the case where attempt 2 is *worse* than attempt 1.

4. **The retire rule — when is a gap hardened enough to stop re-testing?** ⚠️ **Scott's lane.**
   This is the pedagogy question in the decision and should not be settled by whoever writes the code.

5. **Ordering: does a newly-probed gap jump the queue, or append?** → **no recommendation.** Depends
   on whether the class is mid-topic (recency wins) or pre-exam (weakest wins).

6. **Does `polish` route anywhere at all,** or only `concept` → unit and `term` → drill? → **surface
   it, don't route it** until there's evidence a polish gap is worth a learner's time.

## Notes for future-me (Claude-scaffolded — not IP-defining)

- **Bigger than it looks.** The visible ask is "append instead of create," but the real work is dedup,
  ordering, and the retire rule — and the retire rule is a pedagogy decision, not an engineering one.
- **Blocked-ish:** the Curriculum Designer is behind `CURRICULUM_DESIGNER_ENABLED` (still dark), and
  drill v7's `get_canonical` is inert until Scott's prompt calls it. Both are destinations this
  design writes into. Check their real state before scoping.
- **Sequencing:** deliberately deferred until after Taylor's own dogfood run of the "Interview Prep"
  probe. If the gap map itself isn't good, neither architecture rescues it — the diagnosis is
  upstream of where the gaps go.
- **Free observation from that run:** are the gaps granular and durable enough to *accumulate*, or
  are they one-shot observations? That signal decides whether this design holds at all.
