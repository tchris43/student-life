# Value Proposition Canvas — Prof-Dashboard Mode (Canvas A′) v1

**Date:** 2026-06-05. **Origin:** Vision session 2026-06-05, prompted by the "Dr. Jones" prof-to-prof testimonial email ([You'veGotToTrySummit.md](../You'veGotToTrySummit.md)).

**Relationship to v0.3:** This is a **fork of Canvas A**, not a replacement. [vpc_probe_mode_v0.3.md](../vpc_probe_mode_v0.3.md) models the **student as primary user** and the prof as a *recommender*; revenue comes from student conversion to Full Summit (Canvas B). This canvas models the **prof as primary user** of an aggregate class dashboard, with the student-facing Probe as the data-generating layer underneath. Both can be true at once — the question this doc forces is *which one is the wedge and where the money comes from.*

**Status:** Two load-bearing decisions are left OPEN inside this doc (monetization fork, nudge-anonymity boundary). Do not treat this as locked strategy until those gates close.

---

## The keystone: grade completion, not score

The single design choice that makes this whole canvas hold together:

> **The prof sees WHO completed Probe (identified, for the mandate). The prof never sees individual SCORES. The class-level concept-gap map is aggregate and anonymous.**

This one decision resolves four problems simultaneously:

1. **Fair to mandate.** Completion is a binary the prof can require for participation credit — the same as "do the reading." No grade hangs on how well a student does, so requiring it isn't punitive.
2. **Kills the gaming incentive.** A student who performs *for* a score they can game produces a dishonest signal. If no one grades the score, there's nothing to perform for — so the honest-diagnostic dynamic Probe depends on survives the mandate. (This is the anti-gaming posture Reynolds called load-bearing, preserved.)
3. **FERPA-clean.** No individual learning scores leave the student's possession to the instructor. Only completion (already visible to instructors for any assignment) and de-identified aggregates.
4. **Keeps Probe's integrity posture intact.** Probe still "never explains, never gives answers" — completion-not-score doesn't touch the student-facing contract from Canvas B (v0.3 G2/G3).

**LOAD-BEARING K1 [high impact, this is the linchpin]:** Completion-not-score genuinely preserves honest engagement under a participation mandate. Counter-risk: even a completion mandate creates *some* perform-pressure (a student who knows participation is logged may still try to "look done well"). Test in pilot: does honest-engagement rate hold when Probe is required vs. opt-in?

---

## What changed from Canvas A (the three relocations, now resolved)

| Dimension | Canvas A (v0.3) | Canvas A′ (this doc) | Resolution |
|---|---|---|---|
| **Primary user** | Student | **Prof** (dashboard) — student is the data layer | Accepted: prof is the buyer-user |
| **Participation** | Student opt-in (G1) | **Mandatory** — but free-for-students makes mandating frictionless | Free-for-students is what makes "mandatory" fair; no cost/equity/bursar barrier |
| **Headline feature** | Per-student Probe report | **Aggregate class concept-gap dashboard** (was G8, "planned") | Dashboard becomes the product — **must be built**, it's no longer optional |
| **Privacy/FERPA** | Per-student private map | **Completion visible + scores anonymous** | The keystone above |

---

## CANVAS A′ — BYU prof as PRIMARY USER (dashboard as product)

### Customer profile

**Customer jobs (ranked by activation):**

- **J1.** [acute] *Know where the WHOLE CLASS is weak* so I can allocate scarce teaching time — what to emphasize, what to re-teach, what to skip. ← **the headline; this replaces "sit 1-on-1 with everyone."**
- **J2.** [acute] Know which students actually engaged with the material vs. submitted plausible AI work (now answered by completion + an assignment-independent diagnostic).
- **J3.** [chronic] Surface struggling students early enough to intervene — without manually testing each one.
- **J4.** [functional] Adopt/mandate a tool with no procurement, equity, IT, or bursar friction.
- **J5.** [social] Be seen as credibly, data-drivenly addressing AI in the classroom — not just complaining about it.
- **J6.** [functional] Stay inside FERPA / academic-integrity / consent policy.
- **J7.** [emotional] Avoid the "what am I for if AI does the assignments" despair — reclaim a teaching role that's about diagnosis and targeting, not just grading.

**LOAD-BEARING A′1 [med-high confidence]:** J1 (class-level gap map) is the activating job and it's *more* universal than v0.3's per-student J1 — every prof who runs a review session needs to know what to review. Carries forward A1's caveat (vpc v0.3 line 31): a fraction of profs may not *want* the data because it forces action. **The aggregate framing sharpens this** — see P7.

### Customer pains

- **P1.** Can't sit 1-on-1 with every student to see where they're at. *(The literal pain in the Dr. Jones email.)*
- **P2.** Teaching to the imagined average misses the real gaps — review time gets spent on the wrong concepts.
- **P3.** Written submissions are untrustworthy as a learning signal (AI).
- **P4.** Mandating any tool that costs students money or needs accounts is an equity + IT + bursar fight → **free-for-students removes this entirely.**
- **P5.** FERPA / surveillance exposure if individual scores are visible to the instructor → **anonymity-by-design removes this.**
- **P6.** Won't adopt anything requiring course redesign or LMS integration.
- **P7.** **The mirror problem (sharpened P8 from v0.3).** A per-student report blames the *student*; a class-wide "your class doesn't understand X" is implicitly a referendum on the prof's *teaching*. Some profs will not want that mirror held up.

**LOAD-BEARING A′2 [high impact, NEW]:** P7 is the cost of the aggregate framing. Mitigation: frame the dashboard as *"here's where to spend your next review session"* (forward-looking, actionable, prof-empowering) rather than *"here's how well you taught"* (backward-looking, evaluative). Same data, opposite emotional valence. The pitch and the UI copy both have to land on the empowering side.

### Customer gains

**Required:**
- **G1.** Free / near-free to mandate — no procurement, no equity battle, no student cost.
- **G2.** FERPA-safe — completion visible, individual scores anonymous (the keystone).
- **G3.** A class gap map that's *actionable at the concept level* — "the class is weak on recursion base-cases," not "review chapter 4."

**Expected:**
- **G4.** Review-session targeting — "spend Tuesday on X, the class is weakest there."
- **G5.** Struggling-student intervention — lower-quartile students get nudged toward help (see **anonymity design** below for how this stays FERPA-safe).
- **G6.** Pedagogically credible architecture (Scott's spec — encoding/retrieval/transfer) — **the moat; must stay visible in the pitch or this commoditizes.**

**Desired:**
- **G7.** First-mover credit + prof-to-prof referral — *the Dr. Jones email is this gain happening.*
- **G8.** Cross-semester / longitudinal class trends — "this cohort is weaker on X than last year's."

**Unexpected:**
- **G9.** Students arrive at office hours already diagnosed, asking sharper questions.

### Value map

**Products & services:**
- **Probe Mode** (free for students): Agent 1 intake + triage across uploaded material → per-student *private* gap map.
- **Prof dashboard** (the new product): completion roster (identified) + aggregate concept-level gap map (anonymous) + review-session targeting view.
- **Student-facing nudge layer:** lower-quartile students privately encouraged to seek help; prof sees the aggregate, not the identity.
- **Optional paid Full Summit** (Canvas B, now secondary): students who want to *close* a gap convert to paid resolution (Push Back / Summarize / Close).

**Pain relievers:**

| Pain | Reliever | Mechanism |
|---|---|---|
| P1 (no time for 1-on-1) | Aggregate gap map does the diagnosing at class scale | Probe runs on every student; dashboard rolls up |
| P2 (review the wrong thing) | Concept-level gap ranking | Dashboard surfaces the weakest concepts first |
| P3 (untrustworthy submissions) | Assignment-independent diagnostic | Probe signal doesn't depend on submission authenticity |
| P4 (mandate friction) | Free-for-students + opt-in-by-link, no accounts/cost | Removes equity + bursar + IT-procurement barriers |
| P5 (FERPA/surveillance) | Completion visible, scores anonymous | The keystone |
| P6 (course-redesign cost) | Link in syllabus, zero integration | Same low-deployment as v0.3 |
| P7 (teaching mirror) | Forward-looking "what to review next" framing | UI + pitch valence (A′2) |

**Gain creators:**

| Gain | Creator |
|---|---|
| G3 (actionable map) | Concept-level aggregation, ranked by class-wide weakness |
| G4 (review targeting) | Dashboard view designed for "plan the review session" |
| G5 (struggling-student help) | Student-facing nudge (preserves anonymity) |
| G6 (pedagogically credible) | Scott's pedagogy spec as visible IP — *the* differentiation vs ISYS / generic "AI assessment" tools |
| G7 (referral) | Free + frictionless + prof-evangelist motion (the email) |

---

## The anonymity design (how completion + aggregate + nudge coexist)

Three data flows, three different visibility rules:

| Data | Who sees it | Why it's safe |
|---|---|---|
| **Completion** (did student X finish Probe) | Prof, identified | Same visibility profs already have for any assignment; no learning score attached |
| **Aggregate concept gaps** (class is weak on Y) | Prof, de-identified | No individual scores; min-cohort threshold prevents re-identification |
| **Individual gap map + quartile** | **Student only** | Stays in the student's possession; never surfaced to the prof |

**The nudge resolution (resolves the contradiction):** "Encourage lower-quartile students to talk to the prof" must be **student-facing** — Summit privately tells the *student* *"you're below where most of the class landed on this material; office hours could help,"* and the student self-selects. The prof never receives a list of who's struggling.

⚠ **DECISION GATE 1 [nudge boundary].** The alternative — prof sees identities of struggling students so *they* can reach out — is pedagogically stronger (proactive prof outreach beats hoping the student self-refers) but **breaks anonymity and re-opens P5/FERPA + the gaming/trust-flip.** Default in this canvas = student-facing nudge. Override only with an explicit student-consent step ("share my status with my instructor so they can reach out"), which makes it opt-in per-student and FERPA-defensible. **Taylor decides.**

---

## DECISION GATE 2 — Monetization fork (OPEN)

Three models on the table (from the 2026-06-05 session). Each implies a different roadmap. **Pick one before this canvas locks.**

| Model | Who pays | Pro | Con |
|---|---|---|---|
| **(a) B2B dashboard** | Prof / dept pays for dashboard; students free; students *optionally* pay for Full Summit | Revenue independent of the untested B3 student-conversion; more defensible institutional ARR | **Charging the prof fights G1/P4 — the frictionless-mandate wedge.** Adds a procurement step the whole pitch was designed to avoid |
| **(b) Free-for-profs, student-conversion** *(Taylor's stated lean)* | Dashboard free; revenue from students converting to paid Full Summit | Maximally easy to sell/mandate; preserves the wedge; dashboard is a free hook that drives adoption | **All revenue still rests on B3** (v0.3 line 175) — the untested "do students actually pay to close gaps" assumption. Dashboard becomes a cost center with no direct revenue |
| **(c) Hybrid / freemium dashboard** | Basic dashboard free (review-targeting); advanced free (longitudinal, cross-course, integrations) paid by dept | Keeps the free wedge AND opens B2B upside on the features depts will actually budget for | More to build; have to find the free/paid line that doesn't gut the wedge |

**The core tension:** the thing that makes this canvas a *better wedge than v0.3* (free + frictionless to mandate) is in direct tension with the thing that makes it *better revenue than v0.3* (B2B dashboard money). You can have one cleanly or thread the needle with (c). Taylor leaned (b) "to keep it easy to sell" — that's the wedge-maximizing choice and it's defensible, **but it does not solve B3; it inherits it.** If (b), the validation priority is unchanged from v0.3: *prove students convert.*

**LOAD-BEARING A′3 [high impact, the fork]:** Whichever model, revenue closes. Under (b), this is identical to v0.3's B3 and stays the #1 untested assumption. Under (a)/(c), the new untested assumption is *will a dept/prof put budget against a dashboard* — a different and possibly slower sale.

---

## Load-bearing assumptions (this canvas, ranked)

1. **[K1, high impact]** Completion-not-score preserves honest engagement under a mandate. *The linchpin — if this fails, the dashboard data is garbage and the mandate manufactures dishonesty.*
2. **[A′3 / B3, high impact]** Revenue closes under the chosen monetization model (Gate 2).
3. **[A′1, med-high]** Class-level gap map is the activating prof job and clears adoption.
4. **[A′2, high impact]** The "what to review next" framing defuses the teaching-mirror pain (P7) enough that data-averse profs still adopt.
5. **[Dashboard-actionability, untested]** Profs actually *change teaching* in response to the aggregate map (reschedule a review, re-emphasize a concept). If they glance and don't act, G3/G4 are vanity.
6. **[A4 carried from v0.3, low confidence/high impact]** BYU IT approves Claude before fall — OR OpenAI fork OR student-self-recommended. Unchanged.

---

## What this does NOT change from v0.3

- **The architecture-correction note still holds** (v0.3 line 15): Probe = triage/scope across material to find the gaps; Upward Build = drilling into ONE gap during the taste session. The dashboard rolls up Probe's triage output across students; it does not change what Probe does per student.
- **Canvas B (student) survives** — but demoted from primary revenue to optional conversion. The encoding-trace continuity moat (v0.3 B2) still matters for the students who *do* convert under model (a)/(b).
- **The moat is still the pedagogy** (G6). The dashboard is commoditizable; "we measure class understanding" is a sentence a dozen competitors can say. Scott's spec is what makes Summit's measurement *mean* something. Keep it visible or this becomes a generic analytics tool.

---

## Open items before lock

- [ ] **Gate 1** — nudge boundary: student-facing (default) vs. prof-sees-identity-with-consent.
- [ ] **Gate 2** — monetization model (a) / (b) / (c). Taylor leans (b). *(Reassessed 2026-06-05: locked to (b) for the validation window — see `../../probe_experiments_plan.md` Strategic open items + gameplan CURRENT STATE 2026-06-05. Revisit (a)/(c) only post-validation if conversion is weak.)*
- [ ] Validate **K1** (honest engagement under mandate) — top pilot priority; it's upstream of everything.
- [ ] Confirm dashboard-actionability assumption (#5) in a prof interview before building the dashboard. *(Slotted into probe_experiments_plan step 15 — the mocked-gap-map demand probe.)*
- [ ] Build cost: the aggregate dashboard is the one net-new build vs. v0.3 (was "planned, not shipped"). *(Reassessed 2026-06-05: concierge it for the fall pilot — manual Supabase query over `consenting_sessions` → hand-built report for 2-3 profs. NOT a pre-Aug-15 build. The real net-new critical-path build is Req A, the post-conversion seeded session.)*
