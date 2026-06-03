# Value Proposition Canvas — Probe Mode v0.3

**Date:** 2026-06-03. **Origin:** Strategy session 2026-06-03 (validation-grant work, Scott unavailable per 2026-05-26 meeting).

**Purpose:** strategic input for (a) Rollins validation-grant application, (b) prof-interview framing, (c) downstream segment / pricing decisions. Companion docs: [hypothesis_priorities_v0.3.md](hypothesis_priorities_v0.3.md), [experiments_design_v0.3.md](experiments_design_v0.3.md), [probe_experiments_plan.md](probe_experiments_plan.md) (live operating plan).

**Versions superseded:** v0.1 (BYU prof anchored on personal-pedagogy concern), v0.2 (BYU prof anchored on assumed top-down admin mandate — INVERTED by Reynolds intel from BYU all-faculty meeting per [probe_experiments_plan.md](probe_experiments_plan.md): no top-down mandate, bottom-up sales motion through dept chairs).

---

## Strategy context (one paragraph)

Summit is bifurcated: **Probe Mode (free, diagnostic-only)** = Agent 1 intake + Agent 3 Upward Build (stops before Push Back), outputs a "map of the learner's understanding" without revealing answers; **Full Summit (paid)** = resolution work via Push Back / Summarize / Close. The freemium split creates a B2B2C structure for BYU: profs adopt Probe (free) → students use it → some fraction converts to paid Full Summit. **Probe Mode is the wedge; Full Summit is the monetization.** Two canvases required because buyer ≠ user.

⚠ **Architecture-correction note (Scott meeting 2026-06-03):** Probe = triage / scope across material (find the gaps), NOT upward-build-only. Upward Build = drilling into ONE gap during the *taste session* (the conversion offer mechanism). See [probe_taste_first_design.md](probe_taste_first_design.md) for the corrected design.

---

## CANVAS A — BYU prof / dept chair adopting Probe Mode (free)

### Customer profile

**Customer jobs (ranked by current-reality activation):**
- **J1.** [acute] *Know which students actually learned* vs which submitted plausible-looking AI work
- **J2.** [acute] Find a defensible response to AI in their classroom — survives chair / dean / parent conversations
- **J3.** [chronic] Lower grading + office-hours load by surfacing student gaps earlier
- **J4.** [social] Be seen as a teacher who's *credibly* addressing AI, not just complaining about it
- **J5.** [emotional] Avoid the despair of "what am I for if AI does the assignments"
- **J6.** [functional] Stay within BYU IT / FERPA / academic-integrity policy when adopting any new tool

**LOAD-BEARING A1 [med confidence]:** J1 is universally activated even for profs with misaligned pedagogical incentives. Probe's wedge bypasses misalignment because even profs who don't care about durable learning still benefit from a free assessment signal. If a meaningful fraction *don't want to know* (data forces action), wedge narrows. Test in interviews.

### Customer pains

- **P1.** Cannot trust written submissions as a learning signal
- **P2.** AI-detection arms race feels punitive, drives them adversarial against students they want to help
- **P3.** **ISYS-style "collaboration style" scoring** is the existing alternative — pedagogically thin, doesn't answer J1
- **P4.** Adopting any new tool requires upward defense; wrong-tool selection is reputationally costly
- **P5.** Time scarcity — won't deploy anything that requires significant course redesign
- **P6.** **Textbook objection (internal):** *"I already assigned the textbook; why would Summit be different?"*
- **P7.** BYU IT approval uncertainty — Claude/Anthropic may not be on the approved-vendor list (RESOLVABLE per 2026-06-03: OpenAI fork, or student-self-recommended bypass)
- **P8.** Misaligned incentives — some profs are graded on throughput / evaluations / research output, not learning depth. Adopting Probe could *create* pain (data forces uncomfortable action)

**LOAD-BEARING A2 [high confidence]:** P6 (textbook objection) is *neutralized by Probe specifically* — Probe doesn't teach, so it doesn't compete with the textbook. The textbook becomes one valid resolution path; Full Summit is another. Pitch implication: lead the prof conversation with "Probe *complements* your textbook," not "Summit replaces the textbook."

### Customer gains

**Required:**
- **G1.** Free or near-free to recommend (no procurement battle)
- **G2.** FERPA / IT-policy compliant
- **G3.** Defensible signal of student learning — survives chair scrutiny

**Expected:**
- **G4.** Students arrive at office hours with sharper questions
- **G5.** Pedagogically-credible architecture (not "we used GPT to score collaboration")
- **G6.** Quick to recommend — link in syllabus, opt-in by student, low deployment cost

**Desired:**
- **G7.** First-mover credit within their dept ("Prof X uses Probe — let's see what it shows")
- **G8.** Aggregate insight into class-wide gaps (not just per-student)
- **G9.** Visible alignment with Ken Plummer / CTL recommended practice

**Unexpected:**
- **G10.** Cross-semester compounding — students who used Probe in 101 enter 201 already mapped

### Value map

**Products & services (Probe Mode):**
- Probe Mode web app: Agent 1 intake + Probe triage (find biggest gaps) + post-Probe report
- Optional "taste session" — close one gap free via Agent 3 single-gap (conversion mechanism)
- Free tier; opt-in by student or required by prof
- Prof-facing aggregate dashboard (planned, not shipped)

**Pain relievers:**

| Pain | Reliever | Mechanism |
|---|---|---|
| P1 (can't trust submissions) | Report card = independent learning signal not dependent on assignment authenticity |
| P3 (ISYS = thin) | Probe is grounded in encoding/retrieval/transfer (Bjork, Roediger & Karpicke) — Scott's pedagogy spec as visible IP |
| P4 (selection risk) | Free + downside bounded + Reynolds + CTL alignment = upward cover |
| P5 (time scarcity) | Zero course-redesign — link in syllabus, students opt in |
| P6 (textbook) | Probe is *complement* to textbook — diagnoses what to read more carefully |
| P8 (misaligned incentives) | Even incentive-misaligned profs get a free assessment tool — incentive-neutral wedge |

**Gain creators:**

| Gain | Creator |
|---|---|
| G3 (defensible signal) | Report card = transparent gap map + ceiling identification |
| G5 (pedagogically credible) | Scott's pedagogy spec as visible IP — *the* differentiation vs ISYS |
| G6 (quick to recommend) | One link, free, opt-in, no setup |
| G7 (first-mover credit) | Reynolds as first prof + visible mention in dept |
| G8 (aggregate insight) | Class-wide gap dashboard (planned, flag as "in flight") |

**LOAD-BEARING A3 [med-low confidence]:** "Free for profs to recommend" is enough adoption-cost reduction to clear P4 (selection-risk). Counter: even free tools require attention + trust + students-actually-use-it. Reynolds as first mover does heavy lifting; the rest follow him.

**LOAD-BEARING A4 [low confidence, high impact]:** BYU IT approves Claude/Anthropic API for student-data use before fall. **Mitigations per Taylor 2026-06-03:** (a) switch to OpenAI (BYU has the deal — costs ~1-2 weeks of prompt re-tuning + tool-use schema rework), (b) student-self-recommended only (sidesteps institutional approval but kills the prof-as-buyer motion). Verify Claude status at genai.byu.edu/resources.

---

## CANVAS B — Student uses Probe → converts to Full Summit (paid)

### Customer profile

**Customer jobs:**
- **J1.** Pass the class with a defensible grade
- **J2.** Actually learn what the prof wants them to learn (variable activation by student type)
- **J3.** Identify gaps in their understanding before the exam / capstone
- **J4.** Minimize time spent on material they already understand
- **J5.** [social] Be seen as a serious student / competitive for grad school / employer
- **J6.** [emotional] Avoid the impostor feeling of "I got an A but I don't actually understand this"

**LOAD-BEARING B1 [med confidence]:** J6 (impostor feeling) is the conversion trigger for paid Full Summit. Grade-optimizing students (J1 dominant) get satisfied by Probe alone (now they know what to study from the textbook) — they don't convert. If only impostor-feeling students convert, market is narrower than total BYU enrollment.

### Customer pains

- **P1.** Don't actually know what they don't know
- **P2.** Cramming → forgetting → re-cramming cycle
- **P3.** AI-generated study answers feel productive but they can't recall under pressure
- **P4.** Other AI tutors give the answer → false confidence on exam day
- **P5.** Time scarcity — can't redo every concept from scratch
- **P6.** Cost — students are price-sensitive; even $10/mo is real
- **P7.** **Textbook objection (student side):** *"If I have a gap, why not just re-read the textbook? Why pay Summit?"*

### Customer gains

**Required:**
- **G1.** Free entry (Probe doesn't ask for credit card)
- **G2.** Honest map of what they know / don't know — not anxiety theater
- **G3.** No content spoilers — report doesn't give answers, doesn't contaminate independent study

**Expected:**
- **G4.** Specific gaps named (not generic "review chapter 4")
- **G5.** Choice of resolution path — textbook, study group, or Full Summit
- **G6.** Time savings — focused study not blanket cramming

**Desired:**
- **G7.** Confidence going into exam — "I know my map"
- **G8.** Durable understanding — can defend reasoning under pressure
- **G9.** Per-session continuity — Full Summit picks up where Probe left off (the moat as commercial UX)

**Unexpected:**
- **G10.** Cross-semester memory — Probe maps build up across courses

### Value map

**Products & services:**
- Free Probe Mode (triage report)
- Free taste session (close one gap via Agent 3 single-gap — conversion mechanism)
- Paid Full Summit (full resolution via Push Back, Summarize, Close)
- Encoding-trace continuity Probe → Full Summit (the moat)
- Cross-session memory (in flight per Scott 2026-05-26)

**Pain relievers:**

| Pain | Reliever |
|---|---|
| P1 (don't know what they don't know) | Probe's report card *is* the map |
| P3 (AI feels productive but doesn't stick) | Full Summit forces effortful generation — anti-illusion |
| P4 (other AI gives false confidence) | Probe refuses to reveal answers — no contamination |
| P7 (textbook objection) | Honest framing: *"if the textbook gets you there, use the textbook"*; Full Summit for gaps the textbook isn't landing |

**Gain creators:**

| Gain | Creator |
|---|---|
| G2 (honest map) | Hard rules: Probe never explains, never gives answers — credibility through restraint |
| G3 (no spoilers) | Same hard rules → integrity advantage |
| G5 (choice of path) | Post-Probe options: take map elsewhere OR continue with Summit context preserved |
| G7 (confidence) | Map-then-close cycle, defensible learning |
| G9 (continuity = moat) | Encoding-trace handoff from Probe → Full Summit. Starting over elsewhere costs the student real effort. |

**LOAD-BEARING B2 [med confidence]:** Encoding-trace continuity (Layer 4 moat) is felt by students as *real* switching cost. If perceived as marketing rather than substantive, conversion mechanism collapses. The post-Probe report card UX is the proof point.

**LOAD-BEARING B3 [high impact, untested]:** Some fraction of students convert from Probe to Full Summit. If 0% convert because they all take the map to the textbook (the honest path Summit explicitly endorses), Probe is great pedagogy but zero revenue. **Threshold check needed — see [hypothesis_priorities_v0.3.md](hypothesis_priorities_v0.3.md) for unit-economics math.**

---

## Cross-canvas LOAD-BEARING assumptions (ranked by /thinkDeep priority)

1. **[A4, low confidence, high impact]** BYU IT approves Claude before fall — OR OpenAI fork OR student-self-recommended sidesteps approval. **Verify status.**
2. **[B3, untested, high impact]** Probe → Full Summit conversion rate is high enough to be a real revenue mechanism, not just a free assessment giveaway.
3. **[A1, med confidence, high impact]** J1 (know-who-learned) is universally activated even for profs with misaligned incentives.
4. **[A3, med-low confidence]** Free + Reynolds-first-mover is enough to overcome selection-risk for the average prof.
5. **[B1, med confidence]** Conversion trigger is *impostor feeling*, not just *grade pressure*.

---

## Alt segments — quick notes given 2026-06-01 mastermind validation

| Segment | What changes given Probe Mode | Action |
|---|---|---|
| **Homeschool parents** | **Mastermind validated as good fit.** Probe Mode less relevant — parents want resolution, not just diagnostic. **Full Summit, not Probe, is the wedge here.** Subscription pricing. Distribution via homeschool networks + influencer parents. | Independent /thinkDeep track; defer build until BYU validates or invalidates |
| **Private school** | Probe Mode might fit IF schools want assessment for parent-facing differentiation. Slower buying motion than BYU prof. | Defer until BYU pull validates |
| **Corporate L&D** | Probe Mode highly applicable — diagnostic for training programs is enterprise-ready. Highest TCV. But coldest, longest sales cycle. | Defer until ≥1 paid pilot proves the model |

**Strategic insight worth holding:** same product (Summit) has *materially different* value props per segment. BYU = "we score understanding"; homeschool = "we teach durably"; corporate = "we measure transfer." Same architecture, three pitches. **This is a real strategic divergence, not a marketing problem** — each pitch implies a different feature roadmap priority. Don't run all three in parallel during the 8-week window. Pick.
