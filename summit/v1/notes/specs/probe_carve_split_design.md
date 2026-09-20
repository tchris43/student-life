# Splitting the Probe Decomposer into two phases — design for review

**Status: BUILT AND SHIPPING, 2026-09-19 — Taylor overrode the measure-first
recommendation below and ruled that Scott's review can follow rather than precede.**

What changed since this was written:

- The engine is built (`lib/probe-carve-split.js`), 18 contracts red→green, with
  counter-examples proven by injection.
- The three phase prompts are REAL, not the sketches in §5. Scott's instructions were
  ported **verbatim by construction** — sliced out of `agent_probe_decomposer.md` by
  section rather than retyped — into `prompts/agent_probe_structure.md`,
  `agent_probe_unit.md` and `agent_probe_prose.md`. A test asserts the load-bearing
  sentences survived in all three.
- The ENGINEERING SCAFFOLD lock is **removed**. `PROBE_CARVE_SPLIT_ENABLED` is now the
  only thing standing between a real upload and the split carve.
- `scripts/verify-carve-split.js` runs both paths against the same real material and
  reports failure rate and wall time. Live API, opt-in, ~$6 for a default run.

**⚠ WHAT THAT MEANS, PLAINLY.** One env var in Render now puts a three-call carve in
front of a professor's material, and Scott has not seen the split. The four open
questions in §6 are still open — they were not answered, they were overridden. The
single-shot carve remains the floor: if the split declines, the old path runs, so the
worst case is a wasted experiment rather than a stranded professor.

The rest of this document is the original design, unchanged, because it is what Scott
is being asked to review.

**Author:** Claude, 2026-09-19, at Taylor's request.
**Reviewers:** Taylor (technical), then Scott (pedagogy — he is the intent author here).

---

## 1. The problem, in plain language

One upload triggers one enormous model call. That call has to produce, in a single
unbroken run:

- a full teaching-prose rewrite of the professor's entire source, and
- a hierarchy of concept units, and
- for **every** unit: its leaves, its scoring path, its open question, and a seed
  problem with an answer, a rubric and extensions.

It runs on Opus 5 with thinking on, capped at 32,000 output tokens. Measured in
production: **about $1 and about 255 seconds per carve** (the numbers are written on the
call itself in `lib/probe-carve.js`, and again in migration 103).

Four minutes, one shot, near a ceiling. If anything goes wrong at 90% through, the entire
thing is discarded.

## 2. The seam

The single call is doing two jobs that have different needs.

| | Needs the whole source? | Output size |
|---|---|---|
| **Structure** — the unit hierarchy, what depends on what, the depth target | **Yes** | Small |
| **Per-unit content** — leaves, scoring path, open question, seed | **No** — only that unit | **Large** |

Authoring the seed for "overlapping subproblems" does not require the section on base
cases. The per-unit content is where nearly all the output volume lives, and it is
almost entirely independent unit to unit.

So the proposal splits along that seam rather than by chopping the source into byte
ranges.

**Why not chunk the source the way the projects carve does.** Chunking splits the
*input* at arbitrary offsets, which is why the projects path needs a reconcile pass to
merge duplicate units that were carved out of different chunks — and that reconcile is
itself a failure point. Our problem is *output* size, not input size. Splitting
structure-from-content cuts along a seam that already exists in the data, so there is
nothing to stitch back together.

## 3. The proposed shape

**Phase 1 — Structure.** One call. Whole source in. Emits the unit graph and the depth
target, and nothing else. Small output, well under any cap.

**Phase 2 — Unit content.** One call per unit, each given the full source plus *that
unit's* entry from phase 1 plus the labels of its siblings (see §5 on why the siblings
are there). Emits that unit's leaves, scoring path, open question and seed.

**Phase 3 — Assembly.** Deterministic code, no model. Stitches phase 2's results onto
phase 1's graph and produces exactly the payload shape the existing validator and
`deriveLegacyProbeView` already expect. **No downstream consumer changes.**

What this buys, concretely:

- **Truncation stops being a category.** No call is near a ceiling.
- **A failure costs one unit, not the carve.** Today a bad draw at the end throws away
  everything. This is the invisible retry you have been waiting through.
- **The per-unit calls can run in parallel**, so wall-clock drops even though total
  tokens are similar.
- **Partial progress is persistable.** A crash resumes instead of restarting.
- **Each call has far less to get wrong**, so the `invalid` rate should fall on its own.

## 4. The thing I got wrong, and it matters for this design

I initially believed `decomposed_source_material` — the full prose rewrite, and probably
the single largest output component — was dead weight on the probe path, because nothing
references it by name at runtime.

**That was wrong.** `_formatProberPayload` in `lib/probe-v2.js:1508` does
`JSON.stringify(formatted)` on the **whole sealed payload**. The prose is in there. The
Prober receives it every session as its context on the material, which is exactly what
`lib/probe-recarve.js:194` already says in words: *"`decomposed_source_material` is what
the Prober reads to ask about it."*

So it cannot simply be dropped. In this design it becomes its own phase-1b call, or is
accumulated per-unit in phase 2 and concatenated. **Which of those is right is a
pedagogy question, not a technical one** — see the open questions.

## 5. The draft prompt split

Both drafts are derived from the current `prompts/agent_probe_decomposer.md` (260 lines).
Neither is a rewrite of Scott's pedagogy. The intent is that **every pedagogical
instruction survives verbatim**, redistributed to the phase that needs it. Scott's job on
review is to say where that redistribution silently changed what the agent is being asked
to do.

### Phase 1 — `agent_probe_structure.md` (draft)

> You are given a professor's source material. Your task on this turn is **the structure
> only**.
>
> Produce the concept hierarchy: every unit the material teaches, its label, its status,
> its dependencies on other units, and the depth target for the probe as a whole.
>
> Do **not** author seed problems, leaves, scoring paths or open questions on this turn.
> They are produced one unit at a time in a later step, and a unit you sketch here will
> be handed back to you with the full source for that purpose. Authoring them now would
> mean authoring them with less attention than each will get.
>
> [→ carries forward, unchanged: every instruction in the current prompt about what
> counts as a unit, how dependencies are decided, how the depth target is chosen, and
> the rule that the upcoming exam is never an input and is never seen.]
>
> Output only the tool call.

### Phase 2 — `agent_probe_unit.md` (draft)

> You are given a professor's source material, one unit from a hierarchy already carved
> from it, and the labels of the units either side of it.
>
> Author that unit's content: its leaves, its scoring path, its open question, and its
> seed problem with answer, rubric and extensions.
>
> The sibling labels are context, not scope. Do not author content for them, and do not
> restate what they cover — they are there so your seed does not duplicate theirs and so
> you can assume what a learner reaching this unit has already been asked.
>
> [→ carries forward, unchanged: every instruction in the current prompt about seed
> construction, the past-exam variant rule ("never a copy, so it never appears on the
> real exam"), the no-instruction-tail rule, rubric construction, scoring-path
> construction, and the leaf/recall rules.]
>
> Output only the tool call.

## 6. Open questions — these are Scott's, not ours

Each is a real fork where I do not think the obvious default is safe to assume.

1. **Does a seed authored per-unit lose anything?** Today one call authors every seed
   with all of them in view. Split, each is authored knowing only its siblings' labels.
   Does the set still form the progression he intends, or is cross-seed visibility doing
   work I cannot see from the code?

2. **Where does the teaching prose come from?** One pass over the whole source (phase
   1b), or accumulated per unit and concatenated? The second keeps every call small, but
   the Prober then reads prose assembled from fragments rather than written as one piece.

3. **Are the sibling labels the right context window?** Alternatives: the full hierarchy,
   or only ancestors, or nothing at all. More context is safer pedagogically and costs
   tokens; less is cheaper and risks duplicate seeds.

4. **Should phase 1 ever be retried independently of phase 2?** If the structure is good
   and one unit's content keeps failing, do we ship a probe with a gap in it, or fail the
   whole carve? My instinct is ship-with-a-gap and flag it, but that is a pedagogy call
   about what a professor is willing to hand a class.

## 7. What I would do before building this

**Measure first.** The instrumentation that shipped alongside this design (migration 106,
`probe_carve_outcomes`) gives a failure rate by reason and a source-size column. A week
of real uploads answers two things this design is currently assuming:

- Is `invalid` actually the dominant decline, or is it `truncated`? If it is mostly
  truncation, the split is clearly right. If it is mostly invalid payloads, the split
  helps less than I am claiming and the real answer is elsewhere.
- Does failure track with file size? Taylor's read is "it feels pretty random," and
  random would be evidence *against* the size-pressure story this design rests on.

**Then build it dark.** Behind `PROBE_CARVE_SPLIT_ENABLED`, default off, with the diff
rig comparing split-carve output against single-carve output on the same material. The
existing replay rig (`lib/replay-decompose-diff.js`) is pointed at the *projects* prompt
and would need repointing.

**The honest floor.** None of this makes the model author better pedagogy. It makes a bad
draw cheap, retryable and visible. If Scott's decomposer produces a weak carve, it will
produce a weak carve in four small calls exactly as it does in one large one.
