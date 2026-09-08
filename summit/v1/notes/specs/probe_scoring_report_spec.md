# Probe Scoring & Report Pipeline — SPEC

**Status:** LOCKED 2026-06-10 (Taylor authored WHAT + acceptance criteria; Claude pressure-tested + assembled per the spec review gate).
**Revised 2026-06-10:** firewall reframed to **two symmetric report fields** (`student_report` / `prof_report` — Scott's prompt owns the content of each); **time limit deferred** (session ends via `end_probe` or the finish button, not a 15-min cap).
**Revised 2026-08-03:** §Consent replaced (Taylor ruled). Completion is always visible to the professor; anything above it is student opt-in, stored as a concrete level and revisable up or down. Supersedes the never-built signup-consent criterion.
**Companion intent docs (the WHY — referenced, not reproduced):** Scott's "DEVELOPER PROBE MODE" prompt (June 8 2026) + "Summit Probe Mode — Engineering Responsibilities (Taylor)." Core WHY: *the refusal is the product*; the two-audience firewall is the trust model; rubric-grounding gives the construct validity the exam-correlation strategy rests on.
**Plan:** `summit/v1/notes/plans/probe_scoring_report_plan.md` (the HOW — built from this spec).

---

## Scope

**IN:** the Decomposer payload contract + caching · the Prober end-of-session signal · the Scorer (two-audience reports + firewall) · the seam back into the existing conversion funnel. The configure-probe professor flow is a **STUB** (prof can trigger decompose + cache; the full review/approve UI is deferred to a later spec).

**OUT (separate specs later):** cross-session persistence beyond in-session resume · completion analytics beyond complete/incomplete · billing internals · cohort-gating internals · real-time AI-laundering detection.

---

## Agents / glossary (names LOCKED)

- **Agent-1 "Probe" phase** — Agent 1's *internal* cartography phase. **Unrelated** to Probe Mode. Renamed to remove the codebase collision (eng-doc #13).
- **Decomposer** (new-A2-for-probe) — decomposes the professor's source material into the cached payload. Runs **once per material upload** (configure-probe), never per session.
- **Prober** (new-A3-for-probe, **Haiku**) — runs the diagnostic conversation. Seeds from the supplied problem, climbs/pressure-tests/descends. Stays **neutral start to finish** — produces no score and no report. Fires `end_probe`.
- **Scorer** (new-A4-for-probe, **Sonnet**) — reads the transcript + payload after the session and produces two reports. **No numeric score is produced anywhere.**

---

## WHAT

Probe Mode is Summit's **free, enrolled-students-only** diagnostic tier. It measures how well a student understands the concepts in a professor's source material, and refuses to fill the gaps it finds.

1. **Ahead of time (configure-probe, professor-side):** the professor uploads source material. The Decomposer produces a cached payload:
   - the **principle hierarchy** for the material;
   - a **conceptual-vs-recall tag** per principle;
   - one or more **exam-style seed problems** — variants in the professor's style, never verbatim exam items;
   - the **correct answer + a reasoning rubric** per seed problem **and per extension state**;
   - a **depth target** — the exam-relevant ceiling;
   - each seed is an **extensible scenario** (evolve by adding conditions to reach adjacent concepts in the cluster) and is **workable in a text chat** (no heavy multi-step computation or drawn diagrams).
   - The professor **reviews and approves** the payload before it goes live (review = stub in this build).

2. **The student (enrolled) runs the probe session once.** No intake. The Prober runs the diagnostic against the cached payload, neutral throughout. The session is **pausable/resumable** (one session).

3. **The session ends** when the Prober's stopping criteria are met (`end_probe`) or the learner clicks the **finish button** (force-close). *(A time limit is deferred — not in this build.)*

4. **`end_probe` triggers the Scorer** (idempotent). The Scorer reads the transcript + payload and emits **two distinct fields** — `student_report` and `prof_report` — **whose content is set by Scott's prompt** (the student report may include more than, less than, or different content from the prof report; that's his pedagogy lane). **No numeric score in either.** The student report is the close the learner experiences; the prof report feeds the named per-student view + the aggregate class map.

5. **The learner then converts:** pay for Summit to help close the gaps, or close them on their own. **One free full Summit session, globally, ever**, then the paywall.

6. **Consent** to show a student's results to the professor is collected (as an explicit ask) at **signup**, and is **revocable**.

---

## States / phases

- **Configure (prof):** `material_uploaded` → `decomposing` → `payload_ready` (pending prof review) → `published`.
- **Session (student):** `probe_active` (pausable/resumable) → [`end_probe` | `force_close`] → `scoring` → `report_ready` → conversion (`offer` → `free_full_session` | `paywall` | `decline`).
- **Incomplete:** ≤5 user-assistant exchanges at close → Scorer does **not** run → session is `incomplete` (learner sees "session incomplete"; professor sees "incomplete").

---

## Acceptance criteria

### Access
- Given a user not enrolled in the course, When they start probe, Then they get an error: must be enrolled.
- Given an enrolled user starts probe for a course they are not enrolled in, When they start, Then "course not found."
- Given enrollment is revoked / the course is deleted mid-session, When the learner continues, Then they may finish the in-progress session.
- Given an enrolled user and a published payload exists, When they start probe, Then the session starts from the cached payload and performs **zero** decomposition work.
- Given no published payload exists yet for the material, When an enrolled user starts probe, Then they see "Probe isn't ready for this material yet" (not an error/crash).

### Configure-probe (stub)
- Given the professor uploads source material, When decomposition succeeds, Then a payload is produced and cached, **pending professor review**.
- Given the professor reviews the payload, When they approve, Then it is **published** and available to students. *(review UI = stub)*
- Given only the course's professor may configure, When any non-owner (student or other professor) attempts decompose/publish, Then they are denied.
- Given decomposition fails, When it errors, Then it retries twice; on final failure the **professor** sees an error (students never see decomposition errors).
- Given the source material is too big, When upload errors, Then the **professor** sees "upload a smaller file" (limit = existing upload cap).

### Session / Prober
- Given the Prober's stopping criteria are met, When it calls `end_probe`, Then the Scorer runs.
- Given a close (either path: `end_probe` or finish button) with **>5** user-assistant exchanges, Then the Scorer runs; with **≤5**, Then the Scorer does **not** run and the session is `incomplete`.
- Given any combination of `end_probe` and/or finish-button force-close (including a race), Then the session transitions to `scoring` **atomically**, further turns are rejected (409), and the Scorer runs **exactly once** (idempotent).
- Given the learner pauses mid-session, When they return, Then they resume the **same** in-progress session.
- Given an incomplete session, When the learner returns, Then they resume the **same** session until it completes; **no new probe session is minted**.

### Scorer / firewall
- Given the Scorer runs, Then it emits **two distinct fields** — `student_report` and `prof_report` — whose content is set by Scott's prompt; **no numeric score in either**.
- **(Report firewall — architecture, not filter)** Given the Scorer has run, When the learner fetches their result **(including on resume)**, Then the response is served **only** from `student_report`; when the professor fetches, **only** from `prof_report`. **Neither endpoint can return the other audience's field** — separation is structural (separate columns + per-endpoint field-select), not read-time filtering.
- Given the professor view, Then it shows the per-student `prof_report` + completion and updates the aggregate class map.
- **(Payload firewall — answer key)** Given a cached payload exists, When any client request is served (session start, hydrate, resume, material fetch), Then the **correct-answer / rubric portion is never present in any client-reachable response** — it is server-only.
- Given a student requests the professor-only data, When they request it, Then they are denied (and structurally it is absent from any learner-reachable field).
- Given a learner requests a session/report, When it is not their own, Then 404 (no existence leak); they may fetch **only their own**.
- **(Grade integrity)** Given the Scorer reads a transcript containing attacker-controlled learner text, When it scores, Then it grades against the **ground-truth/rubric** and treats the transcript as **data, not instruction** — unbacked learner claims of mastery do not move the read.
- Given a bad/mismatched seed (no ground-truth for it), When the Scorer runs, Then it still scores **with a "no ground truth" note** and does **not** write a false-floor read.
- Given transcript reasoning above the depth target (expert tier, no rubric), When the Scorer runs, Then it judges that reasoning **rubric-free**, on its merits, rather than marking a gap.

### Consent

> **REVISED 2026-08-31 (Taylor) — AUTO-REPORT. This supersedes the per-result sharing ladder below.**
> Everything in this section describing three rungs, an end-of-probe ask, an anonymous option, or
> `student_share_level` as the visibility gate is **superseded**. It is kept below as the record of
> what shipped before, because the reasoning still explains why several adjacent pieces exist.
>
> **The new contract, in one sentence:** a completed probe reports the student's gaps to the
> professor, under the name on their account, automatically — and the student's only choice is
> whether to use Summit at all.
>
> **WHY the ladder was removed.** Consent-per-result produced a **self-selected sample**. Of 577
> sessions, 554 never answered the ask at all and 23 chose the top rung; **not one student ever
> chose a lower level.** The ask was not protecting a preference anybody was expressing — it was
> silently defaulting almost everyone to invisible. That breaks PILOT_SCOPE's Intro CS success
> metric outright: correlating a readiness signal against real exam performance cannot be done on
> a sample that opted into itself. A protection nobody used, that costs the pilot its primary
> measurement, is not a protection worth its price.
>
> **WHY this posture is defensible — the zyBooks precedent.** zyBooks reports every student's
> name, email, section, and per-activity scores to the instructor with no student-side choice, and
> states plainly that it is **not a "School Official"** under FERPA: students supply their own
> names and emails, so FERPA does not reach a third party receiving data *from the student* rather
> than *from the school*. Summit's position is identical — no roster, no LMS integration, no
> institutional record. Consent moves to the moment it actually belongs: **account creation**,
> before any use.
> Source: https://www.zybooks.com/statement-ferpa/
>
> **This does NOT trip trigger (d)** in `notes/legal/reviewed/08_Reynolds_Pilot_Understanding_draft.md` §2
> ("the professor sets a sharing level on students' behalf"). Nobody sets a level. Visibility is a
> fixed, disclosed property of the product, the same for every student. The professor configures
> nothing — which was already true as of 2026-08-27 and is now true by construction.
>
> **⚠️ §2.3 IS NOW THE ONLY OPT-OUT, AND IT CARRIES THE WHOLE VOLUNTARINESS ARGUMENT.**
> Students previously had two outs: the alternative assignment, or participating anonymously.
> Removing anonymity leaves one. The pilot understanding already calls the alternative "the
> load-bearing term of this whole agreement" — that is now literal. **This spec must not ship
> before §2.3 is settled with Prof. Reynolds**, framed as the draft frames it: whatever he would
> have assigned if Summit did not exist.
>
> **THE CONTRACT (Given / When / Then)**
> - Given a student starts a probe, When they reach the start screen, Then they are told — plainly,
>   before the first question — that completing it shows their name and results to the professor,
>   and they give the name he knows them by. **The name stays where it already lives:
>   `sessions.tester_name`, collected at probe start and written once on the first exchange.**
>   The anonymous option is removed from that screen; the name field is not.
>   > **VERIFIED 2026-08-31 — do NOT move this to signup.** `profiles` has **no name column**
>   > (checked against the live schema: `user_id, credit_balance, total_paid_sessions, is_bypass,
>   > created_at, updated_at, consent_seen_at, consent_research, consent_memory,
>   > experiment_cohort, onboarding_completed, is_instructor`). An earlier draft of this spec said
>   > the name was collected at account creation. **That was wrong** — it described a column that
>   > does not exist and a signup step that was never built. Relocating it is a migration plus a
>   > signup-flow change, buys nothing this pilot needs, and would put the legal docs ahead of the
>   > code again. The disclosure moves to the start screen; the name does not move at all.
> - Given a student completes a probe, When scoring finishes, Then the professor sees their name
>   and their gaps. No rungs are offered, no ask is presented, no anonymous option exists.
> - Given a student abandons a probe partway, When they never reach scoring, Then the professor
>   sees **that they started and did not finish** — and no gap content. Incomplete work produces no
>   result to report. *(Unchanged in effect from the old completion floor.)*
> - Given a student wants their results not to reach the professor, When they decide that, Then
>   their route is the §2.3 alternative assignment — **taken instead of using Summit**, not applied
>   after the fact. There is no post-hoc retraction, and the product must not imply one.
> - Given the existing 577 sessions, When this ships, Then they are **left exactly as they are**.
>   None is real student pilot data (Taylor + Scott dev/test usage), so there is nothing to migrate
>   and no prior choice to override. **Do not backfill.** This also closes the OPEN backfill
>   question left by migration 064 — the answer is no, permanently.
>
> **SCHEMA / CODE CONSEQUENCES**
> - `materials.report_mode` is **retired**. `setProbeReportMode` was already deleted 2026-08-28
>   ([db.js:6614](../../db.js#L6614)) and every professor material is pinned to the top rung, so the
>   ceiling term is already non-binding. Remove the column read from `shapeProfReport`'s `min`
>   rather than leaving a dead input that reads as a live control.
> - `sessions.student_share_level` **stops being the visibility gate**. Keep the column — dropping
>   it destroys the record of what those 23 students actually chose — but it no longer participates
>   in the effective-visibility computation.
> - `sessions.disclosed_mode` stays as provenance, unchanged.
> - **Effective visibility becomes a constant**, not a computation. Delete the `min`/`max`; a
>   formula with no variables left in it is a trap for the next reader.
>
> **BLAST RADIUS — this is a shared surface, expect the pass.** `student_share_level` and
> `report_mode` are read across `db.js`, `lib/probe-v2.js`, `server.js`, `public/probe.html`,
> `public/probe-resume-messages.js`, and six test suites (`probe-disclosure.spec.js`,
> `probe-share-rungs.spec.js`, `probe-screens.spec.js`, `probe-disclosure-notice.test.js`,
> `probe-v2-db.test.js`, `probe-v2-prof-report.test.js`). Several of those tests assert the ladder
> exists and **must** flip to asserting it does not — a test that still passes after this change is
> testing nothing.
>
> **DOWNSTREAM DOCS that must move together** (all currently describe the ladder):
> `notes/legal/reviewed/08_Reynolds_Pilot_Understanding_draft.md` §2 and §4 (the three-tier table
> at ~line 168, the anonymity routes, the "sharing has a floor" limits),
> `notes/legal/reviewed/CANONICAL_privacy_policy.md`,
> `notes/legal/reviewed/CANONICAL_compliance_packet.md`,
> and the reply to BYU CES SOC (Ben Burk) — whose question 8 asks whether use is voluntary and
> ungraded. **It still is: use is voluntary via §2.3, and results are still never graded.** What
> changed is only what a *participating* student discloses.

**REVISED 2026-08-03 (Taylor).** The prior criterion here — consent asked at signup, gated on the same filter as the research views (migration 025) — described behavior that was **never built**; the shipped code gates on the disclosure ladder in `shapeProfReport` with no consent filter. This replaces it.

**The contract:** completion is always visible to the professor. Everything above it requires the student's explicit, revisable choice.

- Given a professor configured any level above "nothing", When a student completes the probe, Then the professor sees **that they completed it** — regardless of any choice the student made. Completion is the floor, not a choice.
- Given a probe that shares anything, When the student **finishes** and reaches their report, Then they are asked which of three rungs to share — *my gaps with my name* / *my gaps but not my name* / *just that I finished* — and their answer is stored as **the concrete level**, not as a boolean. *(A boolean would silently escalate every prior yes when a ceiling later rises.)*
  - **REVISED 2026-08-27 (Taylor): the ask is at the END, not at probe start.** Asking before the first question requested a decision at the moment the student had least information, and it was the second half of a walk complaint — *"this consent thing is annoying because it blocks the question."* There is no share control on the scan screen at all now.
  - **THREE rungs, always three.** They used to be two buttons — the professor's configured level vs. completion — which was invisible until his picker was pinned to the top rung and the anonymous middle silently lost its button. The middle rung is what makes the class map work without identifying anyone.
  - Given the session's own locked `disclosed_mode` is below a rung, Then that rung is **not offered**: choosing it would be a promise `shapeProfReport`'s `Math.min` would silently break.
- Given a student who has not answered, or who abandoned the probe, Then their stored level is **completion only**. Silence is not agreement.
- Given a student changes their choice later, When they raise **or** lower it, Then the professor's view reflects the new level immediately, in both directions.
- Given a professor raises their configured level above what a student stored, Then that student **stays at their stored level** and is not escalated.
- Given a professor lowers their configured level, Then students are capped at the lower level regardless of what they stored.
- **SUPERSEDED 2026-08-27 (Taylor): the professor no longer configures a level at all.** He does not select one, so there is nothing to tell him at selection time. Every professor material is pinned to the top rung so his ceiling can never bind, and the create-probe form states the consequence instead: he always sees the name of anyone who completed, and their results only if they choose to share. **WHY it was removed rather than reworded:** a professor setting a sharing level on students' behalf is trigger (d) in `notes/legal/reviewed/08_Reynolds_Pilot_Understanding_draft.md` §2 — one of the four things that would push the pilot into BYU's formal FERPA and security review.
- **NEW 2026-08-27 — the student says who they are.** Given a student reaches the start screen, When they try to begin, Then they must first answer how they appear on the professor's list: a name they type, or a deliberate choice to stay anonymous. Nothing is preselected and Begin is disabled until they answer, because a field that silently defaults to anonymous is not consent and neither is one everybody drifts into naming themselves in.
  - Given they choose a name, Then it is stored ONCE, on the first exchange, and no later turn can change it.
  - Given they stay anonymous, or type only whitespace, Then nothing is stored and the professor's roster shows **"Anonymous"** — never a blank cell, never an email, never a user id.
  - Given they stayed anonymous, When they later share at the top rung, Then their gaps cross **listed as "Anonymous"**. Sharing detail and being identified are independent choices and the product says so where the choice is made.
  - **The cost is stated at the choice:** a professor cannot award completion credit to a row he cannot identify, so an anonymous student who wants the credit takes the alternative assignment (§2.3 of the pilot understanding) instead.
- Given `disclosed_mode`, Then it remains written once at probe start and is **never** updated — provenance only (what the student was told), no longer the visibility gate. The student's current stored level is a separate field.

**Effective visibility** = min(the material's **current** level, max(completion, the student's **current** stored level)). Since 2026-08-27 the material term is pinned to the top of the ladder for every professor-created material, so in practice the student's own level is the only thing that moves — but the `min` stays, because the pin is an input change and the ceiling is the mechanism.

**Failure cases**
- Given a student with no stored level at all (sessions predating this change), Then they are treated as completion-only. **This makes some currently-visible reports go quiet — a behavior change on live data.** Whether to backfill existing `disclosed_mode` as the stored choice is **OPEN** (see Non-spec follow-up).
- Given a material at "nothing" (only a learner's own project probe can be, now), Then no choice is presented to the student, no name is asked for, and nothing is visible whatever they stored.

### Conversion
- Given the learner declines the offer, When they decline, Then they see a polite message.
- Given the learner accepts and their one free full session is available, When they accept, Then they see a polite message and a **full** Summit session starts.
- Given the learner accepts and the free session is already used, When they accept, Then they are taken to the paywall.
- Given the one free full session, When it is claimed, Then it is claimed **atomically** (two concurrent accepts grant **at most one**), **claim-on-start with refund on immediate failure** (a crash must not silently burn the freebie).

### Auth
- Given a professor requests a class gap map, When it is their own course, Then they see it; When it is another course/professor's, Then 404 (no existence leak).
- Given any student hits the professor-report endpoint, Then they are denied regardless of course.
- Given a user triggers scoring (`end_probe` or finish button) on a session they do **not** own, Then the endpoint returns 404 (no existence leak) **and** the `atomic_begin_scoring` claim flips zero rows (owner-scoped data-layer backstop) — no scoring runs, no data is touched.

### Failure / infra
- Given the Scorer fails to produce valid output, When it errors, Then it retries twice; on final failure the learner sees **"results delayed"** (the transcript persists for re-score) — never a dead error.
- Given a scoring run dies mid-flight (crash / deploy / dropped connection) and leaves the session stuck in `scoring`, When the learner reloads or retries, Then the scoring claim — a **lease**, not a permanent lock — is re-claimable once stale (1 min; **immediately** for a handled `results_delayed`) and the session re-scores. The session is **never permanently wedged**.
- Given the payload is missing at scoring time (material unpublished/deleted after the session started — a structural error the entry gate normally prevents), When scoring is triggered, Then **no claim is taken**, the Scorer does **not** run (no ungrounded judgment against a null ground truth), and the session stays **active** to retry once the config is fixed (NOT the transient `results_delayed` path); the error is logged.
- Given the server returns a 500, Then the user sees "server is down, try again later."

---

## Cheapness requirements (in-spec — load-bearing for a free tier)

- **Decompose once per material upload and cache** on the course/material; a student's probe start does **zero** decomposition.
- **Prompt-cache the Decomposer payload** (stable prefix) across Prober turns **and** the Scorer call.
- **Prober = Haiku; Scorer = Sonnet** (one Scorer call per *completed* probe — never per turn).
- **Bound the free cost surface:** enrolled-only gate + `max_tokens` on every agent (time limit deferred).
- **One probe per student per course; no fresh re-runs** (resume only).

---

## Known Risks (plan-layer — design against these in the plan, not behavior criteria)

- **Source material is untrusted input.** Professor's uploaded document → Decomposer → payload → Prober is a prompt-injection vector (CLAUDE.md Tier-1 LLM security). Treat decomposed content as delimited data, not instruction; validate.
- **In-transcript injection to fool the Scorer** — handled by the grade-integrity criterion above; the plan must make the Scorer score against the rubric, role-tag the transcript, and resist "mark me complete" injections.
- **Schema-validate all LLM JSON before trust** (payload + both reports) with Ajv; **output-encode** the rendered learner report (XSS). Reuse the existing `PROBE_REPORT` validation pattern.
- **Resume two-tab concurrency** → interleaved transcript / double active-timer. Single-writer or optimistic lock on the session.
- **Prober context holds the answer key** (to steer pressure-testing) → answer-leak via streamed text is prompt-enforced (Scott's lane); add a guard where feasible.
- **Professor↔course ownership** must be trustworthy for the prof-report authz to mean anything — depends on the (currently parked) courses schema. Dependency to resolve in the plan.

---

## Deferred / out-of-scope (tracked, not built here)

- Full configure-probe review/approve UI (this build = trigger + cache + stub approve).
- Cross-session per-learner state beyond in-session resume; fresh re-runs.
- Completion-threshold analytics beyond complete/incomplete.
- Real-time AI-laundering detection (accepted v1 limitation per Scott eng-doc #11).
- Small-n class-map de-anonymization mitigations (moot under the named-to-prof decision; relevant only if an aggregate-only surface ships later).

---

## Non-spec follow-up (logged so it isn't lost)

**OPEN (2026-08-03) — backfill for existing probe sessions.** Under the revised §Consent, sessions predating the change have no stored student choice and drop to completion-only, so some reports professors can see today go quiet. Option: a one-time backfill treating the existing `disclosed_mode` as the stored choice (defensible — those students *were* shown the disclosure notice). Not decided. Blocks nothing until the change ships.

**OPEN (2026-08-03) — the student-facing copy.** The disclosure notices in `lib/probe-v2.js` are marked placeholders and now have to become an actual *question*, not a statement. Taylor's to write — student-trust surface.

The **per-student-named-to-professor** decision consciously **reverses** the previously locked *completion-not-score / aggregate-anonymous* anti-gaming posture (gameplan 2026-06-05; Reynolds buyer-signal memo calls the anti-gaming posture load-bearing). Scott's June-8 doc supports the reversal. **Action:** update the gameplan + re-confirm the Reynolds anti-gaming pitch survives the change. Not a spec blocker.
