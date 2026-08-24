# Gap Finder — the funnel: what it takes, and what we have to decide

**Created:** 2026-08-24 (Claude, from Taylor's questions in session)
**Status:** scoping doc, no build started. Nothing here is approved.
**Reads on:** `notes/specs/gap_finder_intent_spec.md` (v2, 2026-08-07 — the funnel design)
**Decisions tagged `[SCOTT]` / `[TAYLOR]` per CLAUDE.md.**

---

## IN ONE LINE

The funnel was designed on 2026-08-07 and never implemented; the "our scan only
covers a quarter of the material" defect we have been logging is mostly a
**labeling** failure, not a coverage failure — and the historical sessions can
already tell us the one number the funnel depends on.

---

## 1. What was decided, and what is actually running

`gap_finder_intent_spec.md` v2 decided the **funnel**:

- The scan opens at the **apex of each dependency cluster** — 5–8 apexes for a
  typical material — not at every concept.
- If the learner has the apex, everything beneath it is **deprioritized without
  being asked**.
- Every principle ends up positioned one of three ways — **measured**,
  **inferred**, **defaulted** — and *the handoff must say which*.

**None of that is built.** Verified 2026-08-24:

- "apex" and "funnel" appear nowhere in `prompts/agent_prober.md` or
  `prompts/agent_decomposer.md`.
- No inference step exists anywhere in `lib/`.
- `prompts/agent_scorer.md:31` instructs the opposite: *"only genuinely probed
  principles appear there"* — and the learner report closes with "what went
  unprobed."

**Consequence.** When Interview Prep probed `topological_sort` and skipped
`graphs_bfs_dfs` beneath it, that was the funnel behaving exactly as designed —
and we filed it as a coverage defect. The report has no way to say
*"skipped because you had the concept above it,"* so everything unreached reads
as a hole.

---

## 2. Evidence: what coverage actually looks like

All scored probe-v2 sessions, read from the DB 2026-08-24. Two older sessions
(`AI Sprints`, `probe test`) are EXCLUDED — their result rows carry no scores
(pre-batch-3 shape) and including them would have shown false 100%s.

| Material | Concepts | Seeds | Concepts measured |
|---|---|---|---|
| Price Elasticity | 7 | 2 | 7 |
| Monopolies | 10 | 1 | 10 |
| Maze | 11 | 2 | 8.2 avg (5 sessions) |
| DFS with Memoization | 13 | 2 | 9.4 avg (9 sessions) |
| AI building | 24 | 3 | 8 |
| Interview Prep | 31 | 5 | 8 (2 sessions) |

**The measured column lands on 8–10 regardless of map size or seed count.** One
seed problem covered all ten concepts of Monopolies; two carried DFS to ten;
Interview Prep had *more* seeds than DFS and measured fewer concepts.

So **seed count is not the binding constraint** — session length is. This
matches `lib/probe-spine.js`'s independently measured `TYPICAL_SCAN` (median 8,
p25 7, p75 10 over 43 sessions). Coverage looks fine on a small map and terrible
on a big one because the numerator is fixed and the denominator is not.

**This retires the earlier root-cause note** ("the Gap-Finder cannot ask about a
concept that has no seed problem," registry 2026-08-21) as the primary
explanation. It is true that a concept needs a way in, but with two seeds DFS
reached ten concepts, so seeds are clearly not consumed one-per-concept.

---

## 3. The number the funnel rests on — already measurable

Inference is only as good as "the learner has the apex, so what's underneath is
fine." That is a **testable claim against sessions we already have**: find every
prerequisite pair where BOTH ends were probed and scored, then ask how often a
solid dependent sat on top of a solid prerequisite.

Run 2026-08-24 over every scored session:

| | pairs | dependent solid | prerequisite also ≥70 | worst prerequisite seen |
|---|---|---|---|---|
| One level down, dependent ≥70 | 220 | 68 | **78%** | **15** |
| One level down, dependent ≥80 | 220 | 13 | **100%** | — |
| Two levels down, dependent ≥70 | 244 | 69 | **83%** | 30 |

**How to read it:**

- **Inferring at 70 is not safe.** It would be wrong about one time in five, and
  the tail is ugly — a learner scored ≥70 on a concept while sitting on a
  prerequisite at **15**. That is exactly the hollow-apex case the intent spec
  predicted ("a memorized procedure with A and B hollow underneath").
- **80 looks clean but is not yet bankable** — 13 pairs is too few to set a
  threshold on. It is, however, a cheap thing to keep measuring.
- **Capping inference at one level buys nothing.** Two levels down scored
  *better* (83%) than one (78%). The failure is not distance from the apex; it is
  that some prerequisites are hollow no matter where they sit. Any "only infer
  one level" rule should be justified on other grounds, not on this data.

**Caveats, stated plainly.** 68 pairs above threshold is a small sample; the nine
DFS sessions dominate it, so the pairs are not independent; and most sessions are
Taylor rather than real learners. This is enough to rule out 70 and not enough to
ratify 80.

---

## 4. What building it takes

### Code (predictable — roughly half a day, AI-assisted)

1. **Apex + cluster computation.** Walk `depends_on` for connected components and
   the top of each. Pure function, no model, fully testable. Bonus: it names a
   map's *shape* — a ladder two seeds can open vs. a star of independent families
   that they cannot. That shape is the real predictor of whether seeds suffice.
2. **Supply the apex list to the Prober** at session start, through the existing
   scan-config path.
3. **Inference in code, not in the Scorer.** When an apex closes solid, walk the
   graph and mark what is beneath it. Deterministic and auditable; the Scorer
   keeps its single job of scoring what was actually probed. (Putting it in the
   Scorer would make the funnel a model judgment we cannot replay.)
4. **A `source` field on every result** — `measured` / `inferred` / `defaulted`.
   **This is the widest part of the change.** Eight files read results today and
   all of them assume scored-or-unprobed: `lib/misconception-cards.js`,
   `lib/probe-spine.js`, `lib/probe-v2.js`, `lib/replay-worker.js`, `server.js`,
   `public/class-gap-map.html`, `public/probe-report-rows.js`, `public/probe.html`.
5. **Copy.** "Not probed" becomes "skipped — you had the concept above it," in
   both the learner and professor reports.

### Prompts (the long pole, and unsized)

- **Prober** — open at apexes, walk down only as needed.
- **Decomposer** — one seed per *cluster*, replacing `agent_decomposer.md:61`'s
  "Supply one or more."

Both are prompt edits, so both run the four-step process in CLAUDE.md: name the
technique, show Taylor the wording, **replay-test against recorded sessions**,
then edit and log. The replay harness exists and **has never been run**, so the
first of these carries the cost of proving the harness as well as the edit.

---

## 5. What we actually have to decide

### `[SCOTT]` 1. How solid is solid enough to skip what is underneath?

**Fork:** 70 (the existing "ready to advance" line) / 80 / something else, and
whether a hollow-prerequisite risk is acceptable at all for test-prep ordering.

**How to decide it:** the backtest in §3, rerun as the sample grows. It already
rules out 70 on 68 real pairs. **Recommendation:** 80 provisionally, and keep the
query in the repo so the number is re-checkable rather than remembered.

### `[SCOTT]` 2. Does an inferred concept ever show the learner a score?

**Fork:** inferred concepts get a *position in the ordering only* / they get a
score derived from the apex / they are invisible to the learner.

**Recommendation:** position only, never a number. Gap Finder explicitly does not
certify (intent spec, "Not a certification"), and a derived number is the fastest
way to turn a priority ordering into a grade the learner will argue with.

### `[TAYLOR]` 3. Does the professor count an inferred concept as covered?

**Fork:** the coverage line counts measured only / measured + inferred, labelled.

**How to decide it:** this one is not a data question — it is what the number
*means* to the person reading it. Per the licensure-sprint lesson (don't send
Reynolds an open question), send him one probe report and ask a yes/no:
*"Concepts we skipped because the student had the harder concept above them — do
you want those counted as covered?"* Answerable one-handed.

**Recommendation:** measured only in the headline number, with inferred shown
separately. Overstating coverage to a professor is the one error here that costs
trust rather than time.

---

## 6. The honest floor

- **The graph is the whole foundation and its trustworthiness is unresolved** —
  the intent spec flags it as the design's most expensive silent failure. A wrong
  `depends_on` edge deprioritizes something the learner needed, silently, because
  they are never asked. Nothing inside the scan can detect it. The stated
  mitigation is downstream: the course must let the learner skip. That dependency
  is real and belongs on whoever owns the Architect.
- **§3 rules a threshold out, not in.** Do not read "80 was 100%" as a validated
  threshold; it is 13 pairs.
- **Building the funnel does not raise the 8–10 concept ceiling.** It changes
  what the unmeasured remainder is *called* and how the ordering is built. If the
  goal is a 31-concept upload being genuinely covered, that is a different
  decision — split it into per-lecture probes — and it is not this doc.

---

## Appendix — the backtest query, so the number stays re-checkable

Run against the Summit project. Counts every prerequisite pair where BOTH ends
were probed and scored in the same session, then asks how often a solid
dependent sat on a solid prerequisite. Change `>= 70` to test another threshold.

```sql
with g as (
  select s.session_id, s.material_id,
         (gap->>'principle_id') as pid, (gap->>'score')::numeric as score
  from sessions s, lateral jsonb_array_elements(s.probe_principle_gaps) gap
  where s.probe_principle_gaps is not null and gap->>'score' is not null
),
e as (
  select m.material_id, (n->>'id') as dependent, dep as prereq
  from probe_materials m,
       lateral jsonb_array_elements(m.probe_payload->'principle_hierarchy') n,
       lateral jsonb_array_elements_text(coalesce(n->'depends_on','[]'::jsonb)) dep
),
pairs as (
  select gd.session_id, gd.score as dep_score, gp.score as pre_score
  from e
  join g gd on gd.material_id = e.material_id and gd.pid = e.dependent
  join g gp on gp.session_id = gd.session_id and gp.pid = e.prereq
)
select count(*) as pairs_both_probed,
       count(*) filter (where dep_score >= 70) as dependent_solid,
       round(100.0 * count(*) filter (where dep_score >= 70 and pre_score >= 70)
             / nullif(count(*) filter (where dep_score >= 70), 0), 0) as pct_prereq_also_solid,
       round(min(pre_score) filter (where dep_score >= 70), 1) as worst_prereq_seen
from pairs;
```

For two levels down, self-join `e` (`e2.dependent = e1.prereq`) before the pair
join. Recorded 2026-08-24: 220 pairs / 68 solid / 78% / worst 15.

---

## 7. Half A, built 2026-08-24 — `lib/probe-apex.js` (commit follows)

Apex + cluster + reach computation only. **No inference** — that half still waits
on the threshold §3 could not settle. 17 unit tests.

Run over the seven live materials, which corrected two things this doc asserted
earlier:

| Material | Concepts | Apexes | Best apex reaches | Shape |
|---|---|---|---|---|
| Monopolies | 10 | 3 | 7 | ladder |
| Maze | 11 | 5 | 6 | ladder |
| DFS with Memoization | 13 | 5 | 8 | ladder |
| Economics 30 + 31 | 18 | 7 | 5 | fan |
| UI | 21 | 10 | 6 | fan |
| AI building | 24 | 7 | 13 | ladder |
| Interview Prep | 31 | 15 | 5 | fan |

**Correction 1 — Interview Prep is not a star of independent families.** Every
real material is a SINGLE cluster (Economics is the only one with two). Interview
Prep is one root fanning into fifteen shallow tops. The connected-components
theory this doc and the 2026-08-21 registry note both leaned on does not survive
contact with the data.

**Correction 2 — the discriminator is APEX COUNT and REACH, not cluster count.**
DFS has 5 apexes and its best one implicates 8 of 13 concepts, so a handful of
questions speaks for most of the map. Interview Prep has 15 apexes whose best
reach is 5, so no question speaks for much and a short scan can only sample it.

**What that means for the pilot.** A scan runs 8–10 questions. On lecture-sized
material the apexes FIT — 3, 5, 5, 7 — so opening at them can cover every top of
the map in one session, which is a real improvement over landing wherever the
model chooses. On a 31-concept review upload with 15 apexes they do not fit, and
apex-first turns into "spend the scan on the 8 highest-reach tops" — better than
today, still a sample. That is the honest ceiling of half A, and it is an argument
for splitting big uploads rather than against apex-first.

**Still not built:** the Prober does not receive the apex list yet. That is a
prompt change (Taylor's lane) and runs the four-step prompt process, replay
harness included.
