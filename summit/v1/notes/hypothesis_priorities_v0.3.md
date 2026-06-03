# Hypothesis Priorities v0.3 — from VPC v0.3

**Date:** 2026-06-03. **Companion docs:** [vpc_probe_mode_v0.3.md](vpc_probe_mode_v0.3.md), [experiments_design_v0.3.md](experiments_design_v0.3.md), [probe_experiments_plan.md](probe_experiments_plan.md) (live operating plan).

**Purpose:** prioritize VPC v0.3 assumptions for testing. Feeds the Rollins grant application + Experiment 1/2/3 design.

---

## Framework

Standard Lean Startup / Strategyzer (*Testing Business Ideas*, Osterwalder). Not Summit IP — textbook applied to our canvas.

### The 2x2 — Assumption Mapping
- **Y-axis: Importance** — if wrong, does the business *die*, *narrow*, or *just need adjustment*?
- **X-axis: Evidence** — what do we already know? Direct data > expert opinion > intuition > nothing.
- **Top-right quadrant** (HIGH importance, LOW evidence) = **leap-of-faith assumptions** (Ries). Test these first regardless of cost.

### Three risk types (Strategyzer)
- **Desirability** — do customers want this? (Jobs/pains/gains accuracy)
- **Feasibility** — can we build/deliver this? (Technical, partnership, regulatory)
- **Viability** — can we make money? (Pricing, conversion, unit economics)

Most founders overweight desirability (it's fun — talking to users) and underweight viability (it isn't — asking for money). Healthy founders test all three.

### Two different lenses for "biggest risk"
- **Most critical** = if this fails, the business *fails* (binary kill)
- **Highest risk** = probability of being wrong × damage if wrong

They overlap but aren't identical. A binary-kill assumption that's 99% safe is critical but not risky. The leap-of-faith quadrant catches things that are *both*.

---

## Inventory + quadrant placement (v0.3 assumptions)

| # | Assumption | Type | If wrong, business... | Evidence | Quadrant |
|---|---|---|---|---|---|
| A4 | BYU IT approves Claude/Anthropic before fall | Feasibility | **DIES** (BYU channel — but mitigable via OpenAI fork or student-self-recommended) | ~None — open question | **Top-right** |
| B3 | Probe→Full Summit conversion rate is non-trivial | Viability | **DIES** (no BYU monetization) | None — zero data | **Top-right** |
| A3 | Free + Reynolds first-mover clears prof selection-risk | Desirability | **NARROWS** (slow adoption) | Med — Reynolds intel partial | **Top-right** |
| A1 | J1 (know-who-learned) universally activated across profs | Desirability | **NARROWS** (smaller wedge) | Low-med — Reynolds intel | Upper-middle |
| B2 | Encoding-trace continuity *felt* by students as switching cost | Desirability | B3 weakens | None — UX unbuilt | Upper-middle |
| B1 | Conversion trigger is *impostor feeling*, not grade pressure | Desirability | **REFINES** targeting | Low — domain intuition | Middle-right |
| A2 | Probe Mode neutralizes textbook objection | Desirability | Objection returns | Low-med — logic strong, untested | Middle-middle |
| — | Reynolds commits + remains motivated | Distribution | **DIES** (no warm intro) | High — committed, recent intel | Right-middle (low risk) |
| — | 8-week timeline is feasible | Feasibility | **NARROWS** (miss fall) | Med — constraint not assumption | Right-middle |

**Honest reads:**
- **Three top-right assumptions** (A4, B3, A3). That's a lot of leap-of-faith. Triage by cost + dependency before sequencing.
- **Desirability assumptions outnumber viability ones.** Normal pattern, but B3 (the one viability assumption) is the most consequential. Don't let it get crowded out by easier-to-test desirability work.

---

## Unit-economics back-of-envelope for B3 threshold

Original v0.3 session used **5%** as the conversion floor. Quick BYU-scale math suggests that's too low:

- BYU has ~33K students
- ~10% in conceptually-deep courses where Summit applies = ~3,300 addressable
- If 50% try Probe at some point in semester = ~1,650 Probe users
- At 5% × $10/mo × 4 months/semester = ~$3,300/semester (bootcamp pizza)
- At 12% × $10/mo × 4 months = ~$7,900/semester (real channel signal)
- At 5% × $25/mo × 4 months = ~$8,250/semester (alt path via higher ARPU)

**Recommended success threshold:** ≥8% as a credible floor; ≥12% as a strong signal. Below 5% = invalidated. **Note: original session used 8%; this is the same threshold landed independently from the unit-economics check.**

---

## Top 3 leap-of-faith hypotheses (falsifiable statements)

Format: belief / falsified-if / test / cost / why.

### H1 — BYU IT / Claude approval (A4)
- **Belief:** Anthropic/Claude is on (or can be added to) BYU's approved-AI-vendor list before fall 2026 in a way that allows student-facing deployment.
- **Falsified if:** BYU IT or genai.byu.edu confirms Claude is not approved AND will not be on a fall-aligned timeline.
- **Test:** Email genai.byu.edu admin + Reynolds asks Ken Plummer / IT contact. **Cost: ~1 hr, $0.**
- **Why first:** binary kill regardless of every other test result. **Mitigations exist** (OpenAI fork, student-self-recommended) but require commitment by Week 4. Not Rollins-fundable — free phone call.

### H2 — Probe → Full Summit conversion (B3)
- **Belief:** ≥8% of BYU students who complete Probe AND view the post-Probe report click through to a paid Full Summit session.
- **Falsified if:** Live test with ≥50 BYU students yields <5% click-through to paid (or to "start checkout"). Between 5-8% = ambiguous (expand sample or refine offer).
- **Test:** Ship Probe Mode + post-Probe conversion offer → recruit 50+ BYU students → instrument click-through. **Cost: small ad spend + Probe build (already in flight).**
- **Why second:** monetization-critical, but build-gated. Start prof interviews (H3) in parallel while Probe ships.
- ⚠ **Per Scott meeting 2026-06-03:** softened in current operating plan — pre-fall focuses on prof conversations + demo-able product; real H2 validation moves to fall pilot (E3).

### H3 — Free + Reynolds-first-mover clears selection-risk (A3)
- **Belief:** Free + Reynolds as visible peer adopter is enough social cover for an average BYU prof to commit to recommend Probe in their fall syllabus.
- **Falsified if:** In 8-12 structured prof interviews, fewer than ~30% indicate they'd recommend Probe in fall syllabus after seeing demo + Reynolds endorsement.
- **Test:** 8-12 prof interviews (Rollins-funded compensation ≤$25 each). **Cost: ≤$300 + Reynolds + Taylor time.**
- **Why third:** answers the BYU adoption motion — if profs won't recommend even with Reynolds cover, the bottom-up motion stalls and you need a different distribution play (CTL / dept chair direct).

---

## Sequencing logic

Cost + dependency drives order:
1. **H1 first** — 1-hour phone call. Binary kill. No reason not to.
2. **H3 in parallel** with Probe Mode build (H3 = interviews, doesn't need product shipped).
3. **H2 after Probe ships** + recruit student pipeline.
4. **A1, A2, B1, B2 fold into H3 interviews + H2 post-conversion interviews.** Don't run separate tests — compensation is the cost, questions are free.

---

## Decision pending: OpenAI vs Anthropic

If H1 invalidates (Claude not approved), Summit must either fork to OpenAI (BYU has the deal — costs ~1-2 weeks of prompt re-tuning + tool-use schema rework) or restrict to student-self-recommended (kills the prof-as-buyer motion). **Surface by Week 4 of the validation arc.**

---

## Recognition triggers for future canvas work

Patterns for solo prioritization on future VPCs:

- **When an assumption is "if false, business dies"** → binary-kill. Always tests first regardless of cost or risk level.
- **When an assumption is gated on an external binary dependency** (IT approval, regulatory, partnership) → test the dependency *before* the desirability work. Don't fall in love with the customer until you know you can deliver.
- **When desirability tests outnumber viability tests 4:1** → you're probably overweighting "do they like it" and underweighting "will they pay for it." Pull at least one viability test forward.
- **When two assumptions can be tested with the same interview** → fold them. Compensation is the cost; questions are free.
- **When a "high importance, high evidence" assumption is in the map** → it's not really an assumption, it's a *known constraint*. Move it out of the test plan into the architecture/timeline.
- **When an assumption can't be written as a falsifiable statement** → it's a hope, not a hypothesis. Rewrite it or drop it.
