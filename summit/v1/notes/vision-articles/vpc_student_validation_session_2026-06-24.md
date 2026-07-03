# Vision Session — Student-Focused VPC + Validation Plan

**Session dates:** 2026-06-23 → 2026-06-24. **Saved:** 2026-06-25.
**This is the "most recent vision conversation" capture.** Self-contained so the source chat can be deleted.

**Context docs this builds on:** [summit_current_angle_2026-06.md](summit_current_angle_2026-06.md) (most current strategy), [vpc_probe_mode_v0.3.md](vpc_probe_mode_v0.3.md) (Canvas A/B), [v1/vpc_prof_dashboard_canvas_v1.md](v1/vpc_prof_dashboard_canvas_v1.md) (Canvas A′).

---

## The strategic shift this session

**Pivot the active Value Proposition Canvas to STUDENT-as-primary.** Rationale: professors are "waiting" right now, and the student is the actual paying customer under the locked monetization model (b) — revenue = student conversion to paid Full Summit. So Taylor is building a fresh student-focused VPC (he refined the generation prompt himself; not Claude-drafted).

**Nuance to hold:** the most-current doc ([summit_current_angle_2026-06.md:127](summit_current_angle_2026-06.md#L127)) still defines near-term *success* as the **institutional wedge, conversion as upside** — "don't stake viability on an unproven conversion rate." So this student VPC's job is to **sharpen the conversion mechanism**, not to BE the validation plan.

### Taylor's handwritten VPC sketch (student side)
- **Jobs:** good grades, balance school/work/life, prep for career, make friends.
- **Pains:** little resources for hard topics; little time; hard to get a tutor; AI tools either cheat or fake learning; don't know where to spend study time; don't know WHEN to close the gap; don't know WHERE/HOW to close the gap; just forget later; forget for the final.
- **Pain relievers:** Summit (cheap, fits any topic; never gives the answer — you generate); Probe (gaps identified, comprehension gaps identified); builds durable understanding.
- **Claude's gap-find (Taylor authors the canvas):** entire GAINS + GAIN-CREATORS half was missing; "make friends" Summit doesn't serve; missing the core activating job (*understand / perform unaided on the exam*, not just grades); missing sharpest pains from his own docs (understanding-vs-familiarity illusion, assignment–exam gap, impostor feeling = the conversion trigger). Dedupe the two "gaps identified" relievers. **Highest-value canvas move: split free-Probe-satisfied pains from PAID pains** (the B3 crux).

---

## The two key hypotheses

- **H1 (engagement/belief):** Students will take time on Summit believing it builds understanding and saves time later.
- **H2 (conversion):** Once gaps are revealed, students will choose to close them with Summit over traditional methods (textbook / office hours / ChatGPT).

### Risk ranking (Claude's pressure-test)
- **Most critical to the business = H2 (conversion).** It's the revenue, it's the already-named #1 untested assumption (B3, ~10%-or-lose-money), and per-usage pricing makes it *worse* — every repurchase is an active choice at peak exam-stress temptation toward cheap substitutes.
- **Highest-risk mechanism = the struggle-endurance link inside H1**, and it's UPSTREAM of H2: if students won't endure the effort, the conviction that drives H2 never forms. The illusion of learning works against you (students can't *feel* recognition vs. understanding, so why prefer the harder tool). Whether ONE free Summit run produces durable conviction is the crux ([summit_current_angle_2026-06.md:117](summit_current_angle_2026-06.md#L117)).
- **Hidden assumption (H0): acquisition.** Both H1/H2 start *after* the student is already on Summit. The trial engine was the prof mandate — but profs are waiting, so "how does a student try Probe at all, unmandated" is unowned. Decide if it's in scope for the student phase.
- **Weakest claim: "saves time later."** Summit is *slower in the moment*; payoff is delayed; students are present-biased. Possibly reposition the value prop as **durability / exam-performance**, not time.
- Both hypotheses are *bundled* — write the riskiest atomic link (struggle-endurance for H1; pay-over-free for H2) as the actual testable statement.

---

## Validation structure (agreed)

**Two phases, formative → summative:**
1. **Build validation (pre-validation) — NOW.** Moderated, Taylor present, qualitative. "Am I even building it right?" Output = product fixes.
2. **Buy validation — later.** Unobserved, behavioral. "Will they start / feel urgency / choose Summit / pay?" Only after kinks are worked out (don't test payment on a broken product → false negatives).

**Key correction Claude made to Taylor's Phase-1 plan:**
- **Struggle-*endurance* cannot be tested in Phase 1** — Taylor's presence inflates it (social pressure not to quit). Phase 1 measures **what KILLS endurance** (the friction map); endurance *rate* waits for Phase 2 (unobserved).
- **"Believe it pays off" (cognitive, contaminated by Taylor selling) vs. "feel it pays off" (experiential aha — the real one).** Phase-1 discipline: **bite your tongue**, don't explain why Summit works — let the product produce the conviction, observe whether it lands unaided.
- In-session "feels like it works" is the **aha proxy**, NOT proven payoff (real payoff = exam-correlation, much later / institutional-wedge validation).
- Guardrails: recruit strangers (politeness bias on friends/family); define "confirmed" via **saturation** (2–3 consecutive sessions, no new product-killing friction); don't let "loved in the room" leak into "there's demand."

### Taylor's behavioral instrument (his idea, Claude endorsed)
- **Don't offer a code unless they ASK** → asking unprompted = revealed-preference proxy for perceived value (beats "did you like it?").
- If they ask → give a code → **track how much they come back** (early H2 leading indicator sneaking into Phase 1).
- **Attribution:** when handing a code, ask them to **use their real name + consent to research** so return sessions are tied to a person. (Light flag: Summit consent is collected loosely / barely enforced — see [[project_summit_consent_data_integrity]].)
- Make "come back" concrete *before* running: logged in again? completed another full session? how many times, over what window?

---

## The three experiments (designed)

Progression: **(1) what's broken → (2) does conviction land without you → (3) is the value real + durable.** Run in order, then async (Exp 3 naturally trails Exp 1 by 3–7 days). **Taylor is focusing on Exp 1 first.**

**Exp 1 — Moderated think-aloud (friction map).** Tester picks a real-stakes topic; think-aloud; Taylor silent, logs confusion/surprise/frustration timestamped + friction-tagged; mix normal + Probe.
- Success: broken-friction themes *saturate*; sessions reach a real generation moment without a UX wall.
- Fail: every session hits a *different* fundamental confusion (core flow unclear).
- Cost: ~10–15 hrs + ~$20–40 API. Risk: observer effect (fine here), politeness bias, over-generalizing small N.

**Exp 2 — Unaided-conviction A/B (does the aha land WITHOUT your salesmanship).** Group A gets Taylor's "why Summit" framing; Group B gets product only, Taylor silent. Measure conviction the same way in both via **behavioral proxies** (ask to continue / in-room referral / would return), NOT verbal praise.
- Success: B ≈ A (product carries the conviction).
- Fail: B ≪ A (conviction is Taylor's pitch → in-the-wild conversion craters; "why-Summit" must be built into the product).
- Cost: ~8–12 hrs + ~$30–50, ~12 people. Risk: small-N noise (directional only), confounds.

**Exp 3 — Delayed durability check (is payoff real, not a sugar high).** 3–7 days after Exp 1 run: (a) retrieval task — can they reproduce/apply what they generated, unaided? (b) persistence — did they reference/reuse/refer unprompted?
- Success: durability holds days later; some unprompted persistence.
- Fail: forgotten ≈ as fast as cramming (encoding is hollow) / zero persistence (aha was a sugar high → repurchase model dies before pricing).
- Cost: ~5–8 hrs, ~$0 API; main cost = attrition. Risk: ghosting, retrieval-test contamination (don't re-teach).

---

## Friction taxonomy (THREE categories — load-bearing for Exp 1)

1. **`D-OK` designed struggle, well-framed** → LEAVE IT. The pedagogy working; difficulty IS the product.
2. **`D-MIS` designed struggle, mis-framed** (Taylor's insight) → struggle is correct but UX makes it read as broken/dead-end. Fix = **signal intent / signpost**, NOT remove the struggle. **Danger line:** signposting must change their *interpretation* of the difficulty, not *what they have to generate* — else you've softened the pedagogy.
3. **`BROKEN`** → real UX/clarity bug, unrelated to learning → fix/remove.

> The core methodological warning: if Taylor "fixes" everything that frustrates testers, he sands off the desirable difficulty that is the moat. Tag before fixing.

---

## Artifacts created this session
- [../build_validation_exp1_observation_sheet.md](../build_validation_exp1_observation_sheet.md) — full Exp-1 protocol + observation sheet (reference).
- [../build_validation_exp1_fillout.md](../build_validation_exp1_fillout.md) — iPad-friendly plain-text fill-out version (no tables, short reaction/tag codes, one copy-block per tester, email field for attribution).

## Open / next items
- [ ] **Verify `bypass_codes` infra** (Claude started: relevant files are `summit/v1/db.js`, migrations `001_paywall_and_bypass.sql` + `006_redeem_code_function.sql`; verification was interrupted). A code-ask could land in the FIRST Exp-1 session, so have one ready.
- [ ] **Write Exp-1 + Exp-2 code INSERTs** (incl. the two A/B cohort codes for Exp 2).
- [ ] **Demo button decision** — for in-person Exp 1 you can use your own account + per-tester tag; the button's real value is the "log in on their own + come back" flow (Exp 2/3). Sub-decision: do testers go through real intake (Agent 1) or skip to a session? Claude leaned KEEP intake (it's real product + where Probe's gap-tension lives).
- [ ] **Attribution decision** — per-tester tag (Exp 1) vs. own-login via code (real name + consent, Taylor's plan).
- [ ] **Build retrieval-test mode** for Exp 3 (net-new, defer until Exp 1 produces data).
- [ ] **Author the student VPC itself** — Taylor owns it; add the missing GAINS/GAIN-CREATORS half + the paid-vs-free-pain split.
