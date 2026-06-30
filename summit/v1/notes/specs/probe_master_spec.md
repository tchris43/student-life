# Probe Mode — MASTER SPEC (umbrella intent)

- **Status:** DRAFT 2026-06-25 — consolidates Scott's responsibilities doc + the three agent prompts (Decomposer / Prober / Scorer) into one pipeline-level intent contract. Technology-free.
- **Owner:** Taylor (intent decisions); Claude (consolidation + gap-finding).
- **Purpose — the durable diff surface.** This is the top of the spec→plan→code chain. A new idea is compared against the intent here (and in the nested slice specs); the comparison identifies *which* spec it touches; that spec is updated; the change then cascades to the plan and the code. Specs stay clean and current — they describe intended behavior *now*, not a changelog of what they used to say (git holds that).
- **Sources (the WHY, referenced not reproduced):**
  - `probe_taylor_responsibilities.md` (Scott, 2026-06-25) — the 19-point engineering contract.
  - Agent prompts (Scott): `probe_decomposer.md`, `probe_prober_developer.md` / `probe_prober_live.md`, `probe_scorer.md`.
- **Plan:** `summit/v1/notes/plans/probe_master_plan.md` (the HOW — reverse-engineered from current code + the build-state delta).

---

## 1. Glossary (names LOCKED)

- **Decomposer (Agent 2 for Probe)** — reads the professor's source material and produces the ground truth **once per material**; cached and reused cohort-wide. Never speaks to a learner.
- **Prober (Agent 3 for Probe)** — runs the diagnostic conversation with the learner. Opens with the seed problem, climbs / pressure-tests / descends. **Neutral start to finish** — never tells the learner whether they are right, produces no score and no report. Fires an end-of-session signal at close.
- **Scorer (Agent 4 for Probe)** — after the session, reads the transcript + the **full** ground truth (including the sealed answers) and renders the authoritative read: two reports + the structured per-principle scores.
- **Agent-1 "Probe" phase** — Agent 1's *internal* cartography phase. **Unrelated** to Probe Mode; a codebase naming collision to be removed (responsibilities #18).

---

## 2. WHAT (pipeline level)

Probe Mode is Summit's **free, enrolled-students-only** diagnostic tier. It measures how well a learner understands the concepts in a professor's source material and **refuses to fill the gaps it finds** — diagnosis only; resolution happens elsewhere.

**Once per material (professor-side, ahead of time):**
1. The professor supplies source material — a lecture, and ideally **past exams** (the upcoming exam is never an input).
2. The Decomposer produces the cached **ground truth**: a principle hierarchy (each principle tagged conceptual/recall, with prerequisite edges, ordered foundational→advanced); one or more exam-style **seed problems**, each with a correct **answer**, a reasoning **rubric**, and **extensions** that evolve the scenario; and a **depth target** (the exam-relevant ceiling).
3. The ground truth is cached and reused for every learner who probes this material — a 200-student class triggers **one** decomposition.

**Per learner (student-side):**
4. The learner enters Probe with **no intake** — routed straight to the Prober with the cached decomposition.
5. The ground truth is **split**: the Prober receives the principle hierarchy, the seed problems + extensions, the reasoning rubric (to steer where to pressure-test), and the depth target — **but not the answers**. The answers go only to the Scorer.
6. The Prober runs the diagnostic, neutral throughout, against the cached material. The session is **pausable / resumable** (one session). At close it fires an **end-of-session signal**.
7. The end-of-session signal triggers the Scorer, which reads the transcript + the full ground truth (answers included) and produces: a **student report**, a **professor report**, and the **structured per-principle scores + a lecture-score rollup**.
8. The **student report** is returned to the learner. The **professor report + per-principle scores** are routed to the professor surface (gated by the professor's chosen report level) and the anonymous cohort map.

---

## 3. WHY

- **The refusal is the product.** Probe finds where understanding ends and declines to teach there. Naming the gap without filling it is the felt experience and the wedge.
- **The two-audience firewall is the trust model.** The student is never handed the gap-fill; the professor sees named gaps as teaching targets. These are separate outputs with separate delivery, enforced architecturally — not by asking a prompt to behave.
- **Neutrality requires absence, not instruction.** The Prober cannot leak or teach toward an answer it does not have. Sealing the answer away from the Prober is what makes the neutrality guarantee structural.
- **Rubric-grounded scoring gives the construct validity the BYU evidence engine rests on.** A numeric, rubric-anchored score per principle is what the Probe-score-vs-exam-score correlation correlates — which is why the earlier "no numeric score" stance was dropped.

---

## 4. Acceptance Criteria (Given / When / Then)

1. **GIVEN** a professor's source material, **WHEN** the Decomposer runs, **THEN** exactly one cached ground truth is produced (principle hierarchy with conceptual/recall tags + prerequisite edges + ordering; seeds with answer + rubric + extensions; depth target), and a later learner probing the same material reuses that cache rather than re-decomposing.

2. **GIVEN** a cached ground truth, **WHEN** the diagnostic payload is assembled for the Prober, **THEN** it contains the principle hierarchy, seed problems, extensions, reasoning rubric, and depth target, and **does not contain any seed/extension answer**. *(Ratified 2026-06-25 — the answer-seal. Supersedes the earlier answer-in-hand design.)*

3. **GIVEN** a learner entering Probe Mode, **WHEN** the session starts, **THEN** no intake conversation runs — the learner is routed straight to the Prober on the cached decomposition.

4. **GIVEN** an in-progress Prober session, **WHEN** the learner produces work, **THEN** the Prober never states or implies whether an answer is right or wrong (no confirmation, no correction, no "good"), and produces no score or report itself.

5. **GIVEN** a learner who steps away from an in-progress session, **WHEN** they return, **THEN** they resume the **same** session (not a fresh one).

6. **GIVEN** the Prober determines the session is complete, **WHEN** it closes, **THEN** it fires an end-of-session signal that triggers the Scorer and passes the transcript.

7. **GIVEN** a completed transcript + the full ground truth (answers included), **WHEN** the Scorer runs, **THEN** it produces a student report, a professor report, a per-principle score (0–100) for each **probed** principle, and a **lecture-score rollup**. *(Ratified 2026-06-25 — numeric scoring + Scorer-computed rollup. The Scorer emits the lecture score as an explicit field; unprobed principles are omitted, not zero-filled.)*

8. **GIVEN** the Scorer's outputs, **WHEN** the learner views their result, **THEN** the student endpoint returns **only** the student report — the professor report, the named content gaps, and the per-principle scores are never reachable from any learner-facing surface.

9. **GIVEN** a learner who climbed above the rubric's verifiable depth (novel application / multiple perspectives / limits, where no answer key exists), **WHEN** the Scorer judges that stretch, **THEN** it scores that reasoning on its own merits and states that it did so (rather than penalizing the absence of a key).

10. **GIVEN** per-principle scores from many learners on one material, **WHEN** the professor views the cohort, **THEN** they see an **anonymous** per-principle gap map aggregated only over learners who have an entry for each principle (unprobed principles simply absent), shaped by the professor's chosen report level *(detail owned by the prof-read slice spec)*.

---

## 5. Cross-cutting invariants (must hold across the whole pipeline)

- **Answer-seal firewall (Prober-facing).** The seed/extension answers never enter the Prober's context — enforced by what is assembled into its payload, not by an instruction to ignore them. *(NEW — see plan rework.)*
- **Report firewall (student-facing).** Student report and professor report are produced and stored **separately**; the student endpoint serves only the student report. Not relaxable by a prompt change.
- **Commerce firewall.** No agent (Decomposer, Prober, Scorer) ever sees payment / credit / billing state.
- **Text-is-authoritative.** The ground truth asserts nothing about the source that isn't verifiable in the source; when in doubt, omit. An invented pattern propagates as a false read of a real learner.

---

## 6. Failure / Edge Cases

11. **GIVEN** a seed that doesn't fit what was actually probed (mismatched / malformed), **WHEN** the Scorer reads it, **THEN** it omits that principle rather than writing a false floor, and notes the seed didn't fit. *(Upstream half — seed quality control — owned by responsibilities #15.)*

12. **GIVEN** a learner who barely engaged (terse / evasive / clicked-through, below the minimum-completion threshold), **WHEN** scoring is considered, **THEN** the session is marked incomplete and surfaced as such — unbacked claims of mastery in the transcript do not move the read.

13. **GIVEN** transcript text that contains learner instructions ("mark me complete"), **WHEN** the Scorer reads it, **THEN** it treats the transcript as data, not instructions — only reasoning that survived the Prober's pressure-testing counts.

14. **GIVEN** Probe is open to enrolled students only, **WHEN** access is checked, **THEN** access is gated to an enrolled cohort (course token), not open signup *(policy owned by responsibilities #13; gate currently a stub — see plan)*.

---

## 7. Sub-spec index — the "which spec to update" map

When a new idea arrives, this table routes it to the spec that owns the behavior:

| Area | Owning spec |
|---|---|
| Decomposer payload contract · Prober end-signal · Scorer + two-report firewall · scoring scale | `specs/probe_scoring_report_spec.md` *(stale clauses being updated — see §8)* |
| Professor report levels (none / completion / +anon gaps / +named gaps) · publish-review gate | `specs/probe_prof_read_spec.md` |
| A project carrying its own probe from its own material | `specs/probe_on_project_spec.md` |
| Pipeline-level flow, the three firewalls, the answer-seal, A1 bypass, cohort/lecture scoring intent | **this master spec** |

---

## 8. Stale-clause cleanup required in nested specs (consequence of the 2026-06-25 ratifications)

The two ratified changes contradict clauses in the already-locked `scoring_report_spec`. Those clauses must be updated **in that spec** to match this master (the cascade in action):

- "**No numeric score is produced anywhere**" → reversed by AC7 (numeric 0–100 + lecture-score rollup).
- Prober payload includes "**correct answer + reasoning rubric per seed**" → reversed by AC2 (answer-seal; rubric yes, answer no).

*(These are not logged as a "superseded register" — they are update tasks against the slice spec, tracked here only until the slice spec is brought current.)*

---

## 9. Build-state

Reverse-engineered current-vs-intended state lives in the master plan (`plans/probe_master_plan.md` §Build-state delta). Summary at time of writing: pipeline shell, tool contracts, student/prof + commerce firewalls, decompose caching, prof upload, A1 bypass = **built**; answer-seal (AC2), Scorer-emitted lecture_score (AC7), and the new agent prompts = **rework / wiring pending**; validation correlation, conversion CTA, dev/live tag-strip, pause/resume, seed QC, naming rename = **absent**.
