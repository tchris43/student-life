# Probe experiments — operating plan

**Created 2026-06-01.** Replaces the Reynolds 2-demo sprint as Summit's operating strategy. Track items as they ship; reissue/reorder when conditions change.

---

## ⚠ STRATEGY UPDATE 2026-06-03 — read this before working through the plan below

Scott meeting 2026-06-03 (`scott_meeting_2026-06-03.md`) shifted the validation strategy: **fall pilot with professors is the real validation gate.** Experiment 1 ("Concierge Probe + Conversion Fake-Door") softens from "25-40 student paid-conversion test" to "concierge sessions with prof-referred students" if it happens at all. Students won't pay without a prof mandating Summit; pre-fall validation focuses on (a) prof conversations, (b) demo-able product, (c) recruitment for fall pilot.

**Immediate operating plan:** see [`demo_sprint_4day.md`](demo_sprint_4day.md) — 4 working days to demo-able product + first prof conversations. That doc supersedes steps 1-21 of the numbered list below for the next 4 days.

**What else changed from Scott meeting:**
- **Probe architecture corrected** — Probe = triage/scope across material (NOT upward-build-only as I'd designed). Upward Build = drilling into ONE gap during the taste session. See `probe_taste_first_design.md` "ARCHITECTURE CORRECTED 2026-06-03" + the rewritten prompt files (`agent_probe_triage.md`, `agent3_single_gap.md` v0.2).
- **Freemium routing locked** — Probe is default for credit-less non-bypass users. Cohort tag is for funnel-event isolation only, not access gating. Set via signup URL `?cohort=` param.
- **A4 → chat mode** (Day 2 of sprint) — score review becomes back-and-forth chat, not static output.
- **Dashboard redesign** (Day 3) — "What do you want to learn?" hero, magic-link → dashboard.
- **Stand-alone going away** (deferred to Week 2) — auto-create project under the hood.
- **No session limit on projects** (Week 2) — score-as-progression.
- **Pitch frame:** "CS research assistants working with Reynolds at BYU, Rollins-funded, building this for YOUR market." Summit is a SYSTEM, not a tool.
- **Scott handoff:** [`scott_handoff_2026-06-03.md`](scott_handoff_2026-06-03.md) — what's on his plate + timeline dependencies.

Steps below remain valid for the broader arc (Experiment 2 + Experiment 3 + post-validation work). Resume after the 4-day sprint with first prof conversations as input.

---

**Origin:** strategic pivot 2026-06-01 after Taylor's mastermind surfaced (a) textbook objection is real, (b) prof-incentive misalignment is real, (c) home-teaching market fits Summit well, and (d) Reynolds's BYU all-faculty meeting intel — university-wide faculty demand for an AI tool that maps student understanding, no competent supply (ISYS built a collaboration-style scorer, pedagogically weak), bottom-up sale through dept chairs, Ken Plummer (Center for Teaching & Learning) as closest institutional buyer, Justin Collings as academic VP, 8-week window for fall adoption.

**Strategy in one paragraph:** Probe Mode = free diagnostic-only product (Agent 1 + Upward Build of Agent 3, stops before Push Back). Never explains gaps, never gives correct answers — student leaves with a map of their own understanding. Conversion to Full Summit ($10/session) is priced on the *resolution* work, not the diagnosis. Layer-4 moat (per-learner encoding trace) does the commercial work — switching to a competitor means starting context over. Validation arc: Experiment 1 (concierge Probe + conversion fake-door, ≥8% paid click-through) → Experiment 2 (convert prof-interview commitments into syllabus-link commitments) → Experiment 3 (Mini Fall Pilot, 2-3 Tier-1 profs link Probe in fall syllabus, measure real adoption + conversion).

**Reference docs (still in chat — capture as standalone notes if strategy holds for a week):**
- Experiment 1 spec — Concierge Probe + Conversion Fake-Door
- Experiment 3 spec — Mini Fall Pilot
- Probe Mode summary — what it is, hard rules, conversion mechanism

**Owner tags:** [Taylor] · [Scott] · [Both] · [Taylor + helper] · [Taylor + profs]

---

## Todo

1. **Probe-shaped session protocol** — operator instructions, exact stop-point at end of Upward Build, session-flow notes for a non-Taylor operator. [Taylor; Scott confirms stop-point pedagogically]
2. **Hand-curate the post-Probe report card template** — consistent format so results measure the offer, not report variance. The "credible map of your gaps" bar is pedagogy. [Taylor drafts; Scott reviews]
3. **Build productized Probe + taste-first flow + conversion screen + Stripe wiring.** ⚠ Scope expanded 2026-06-01 — Taylor chose full automation over concierge, which collapses steps 3 + 24 + 25 into ONE ~12-18 hr build. New design doc: `summit/v1/notes/probe_taste_first_design.md`. Flow: Probe (A1 + Upward Build) → auto-generated Probe report → "Close your first gap with Summit" CTA → A3-single-gap closes one gap → conversion offer screen (auth-gated, two buttons) → Stripe checkout (existing) → auto-grants credits via existing webhook. Cohort tagging via bypass code `PROBE-EXP1-2026` writes `profiles.experiment_cohort='probe_1'`. Build order: migration 019 → cohort routing → placeholder prompts → phase machine → frontend → smoke. [Taylor builds the flow with placeholder prompts; Scott replaces prompts when back]
4. **Instrument the funnel** — started Probe → completed Probe → viewed report → clicked through → paid. [Taylor] — **Mostly DONE (2026-06-05):** funnel events fire across the chain (`viewed_report`, `click_close_first_gap`, `view_offer`, `click_start`, `decline`). Free-taste decline now captured explicitly via a "No, not now" button on the report (`decline` + `metadata.stage='free_taste'`); paid-offer decline tagged `stage='paid_offer'` so the two separate. Probe transcripts now persist (`recordChatExchange` in `lib/probe-chat.js`) with the per-row research-consent flag, so funnel events join to real sessions AND the consent-filtered research views (migration 023, verified fully applied) return probe data. Remaining: convert the 5 logged persistence test specs (`test_debt.md`); the `abandoned` event is defined but not yet emitted.
5. **Confirm live deploy is demo-ready** — codes in `bypass_codes`, `PAYWALL_DISABLED` state, code-reuse story for repeated testing. [Taylor]
6. **Commit + push in-progress work** — migration 018 (consent persistence), migration 016 (courses), returning-session test, edits. [Taylor]
7. **Value-prop canvas — repositioned around Probe Mode.** Feeds grant + interview framing. /thinkDeep candidate. [Taylor]
8. **Validation grant draft** — Probe + Experiment 1 as the application. ≤40% compensation rule → total grant ≥ $1,125. Funds Experiment 1 + Experiment 3 API costs. [Taylor]
9. **LLC kickoff** — simple formation per 2026-05-26, route payments to Scott's account, lawyer for vesting (Dave Brown referral). Long lead, start now. Gates Stripe LIVE. [Both]
10. **Cold-read drift cleanup** — 2026-05-23 security audit batch (past the 7-day line). [Taylor]
11. **Summit session on verifying AI-written code** (Tier 6, in the verify-AI-code project — dogfood + skill prep for #12). [Taylor]
12. **Verification pass on experiment-critical code paths** — conversion screen, Stripe checkout wiring, stop mechanism, funnel instrumentation. Apply skill from #11. [Taylor]
13. **UI polish: session history + mobile rough edges** — visual treatment, 29px tap targets (per `onboarding_walkthrough_followups.md` §8). Students will use phones. [Taylor]
14. **Tier 1 (security/privacy) + Tier 2 (mobile QA) polish sweeps** — CLAUDE.md pre-demo polish pass. [Taylor]
15. **Draft the interview question set** — textbook objection, misaligned incentives, CTL-channel framing, fall-recommendation criteria. [Taylor; Scott input on pedagogy framing] **+ A′ dashboard-demand probe (2026-06-05): show a 1-page MOCKED class gap-map (reuse the report-card UI), ask "would this change how you run a review session?" + "would you require a free 20-min tool to get this each midterm?" — tests prof-dashboard demand at zero build cost. More important now that the prof is the validation gate.**
16. **Identify + book prof interviews** — Reynolds, Ken Plummer (CTL), Justin Collings (academic VP), 2-3 dept chairs from Reynolds's network. Target 3-5. [Taylor]
17. **Verify BYU's Claude approval status** at genai.byu.edu/resources — affects whether profs CAN recommend. [Taylor]
18. **Recruit 25-40 BYU students** — JFSB/TMCB flyers + Instagram + prof shoutouts. Recruitment copy = "20-min study session, $15" — not "AI tool that forces effortful thinking" (sample motivation bias). [Taylor]
19. **Run Experiment 1 Probe sessions concierge** — non-Taylor operator for ≥10 (bias mitigation); 5-10 sessions calibrated against Claude-generated rough reports. [Taylor + helper]
20. **Conduct prof interviews.** [Taylor]
21. **Analyze Experiment 1 + synthesize prof findings together.** ≥8% paid click-through = H1 validated; ≤3% = invalidated; 3-8% = ambiguous (expand or refine). [Taylor]
22. **Pre-commit pivot decision tree — what we do if H1 fails in Experiment 3.** Make the call BEFORE running the pilot; end-of-grant timing leaves no recovery if decided reactively. [Taylor + Scott]
23. **Experiment 2 — convert interview commitments into syllabus-link commitments from Tier-1 profs.** Get specific yes/no on "will you link Probe in your fall syllabus by Aug 15?" [Taylor]
24. **Probe Mode hard-rule prompt design** — productizes the concierge rules: "never explain gaps in content terms," "never give the correct answer even if begged," "report communicates 'gaps in X, Y, Z' without revealing X, Y, Z's answers." ⚠ **Folded into step 3 build** — Taylor wires the flow with placeholder prompts now; Scott replaces with real pedagogy when back. Two queue entries to add to `scott_prompt_audit_queue.md`: `agent_probe_report.md` + `agent3_single_gap.md`. [Scott designs; Taylor wires]
25. **Productize Probe Mode in code** — stop mechanism + auto-generated post-Probe report. ⚠ **Folded into step 3 build (2026-06-01).** Was originally separate ~10-15 hr; now part of step 3's ~12-18 hr expanded scope. Decision flag: Claude vs fork-to-OpenAI still open, gated on A4 decision. [Both — Scott prompts, Taylor code]
26. **Build the prof talking-points 1-pager** — ships with the syllabus link; mitigates "prof links Probe but never mentions it in class" risk. [Taylor + Scott] **A′ framing (2026-06-05): mandate free Probe → you get a (concierge) class gap-map → students get private maps → completion visible / scores anonymous → forward-looking "what to review next" valence (NOT a teaching referendum, per canvas A′2).**
27. **Friendly-user beta of Probe Mode** — 1 week with non-pilot users to catch UX bugs before they leak into pilot data and look like conversion failures. [Taylor]
28. **Live-session pedagogy bugs** — `scott_pedagogy_queue.md` items 1-4 (A3 premature narrowing, over-pushing, depth calibration, intake analogy random). Some affect Probe too (uses A3's Upward Build). [Scott via prompts]
29. **Auto-start project session 1** — pedagogy queue item 6. [Scott decides; Taylor implements] **Refined 2026-06-05:** project session 1 = intake + A2 gameplan + A3-as-probe (find gaps, don't teach the first slice; pass gaps to session 2). Free Probe Mode = the same minus intake/gameplan (skip intake, straight to probe). Seeded paid session (Req A) = intake + A2 + work the carried Probe gaps (learner chooses). Dashboard gets a **"Probe" button**. Detail: `demo_sprint_4day.md` § "Architecture refined 2026-06-05".
30. **A4 memory architecture** — `learner_memories` table + A4 prompt extension per 2026-05-26 meeting. [Scott schema; Taylor implements]
31. **Flip Stripe to LIVE** once LLC lands. Real fall payments need this. [Taylor]
32. **Pilot launch — Tier-1 profs link Probe in syllabus by Aug 15.** Success metric for H2: ≥50% of pilot profs follow through. [Taylor + profs]
33. **Light pilot support** — weekly Slack check-ins with each prof × 4 weeks + week-4 survey to BOTH converting and non-converting students. ~4 hr/week. [Taylor]
34. **Analyze Experiment 3 with non-converter framing** — separate "took the map to textbook / study group" (pedagogy-validating, anti-Anki ethic respected) from "saw offer and bounced" (offer-invalidating). Different signals; collapsing them wastes the data. [Taylor] **A′ note (2026-06-05): under a prof mandate the whole class hits the offer (captive sample), making this the cleanest test of "given a mandated audience who've seen their gap, what % pay $10 to close it." Meaningful ONLY if Req A's paid payoff is genuinely good — protect Req A's design pass.**
35. **Faculty outreach for broader fall adoption** — Ken Plummer at CTL, then dept-chair channel per Reynolds's bottom-up read. Gated on Experiment 3 validating. [Taylor + Scott]
36. **Deferred** — RAG, courses feature finish, Canvas scrape. Only if validation shape demands them. [—]

---

## Timing reality check

Today through Aug 15 ≈ 10 weeks. Critical path:
- Steps 1-21 (Experiment 1 + interviews + admin) — ~3 weeks
- Steps 22-27 (productization + pilot prep) — ~3-4 weeks
- Step 32 deadline — Aug 15

Steps 24 + 30 are Scott-gated AND on the critical path for productization — Scott's return date is a real schedule input. Step 9 (LLC) needs to clear by step 31 to support real fall payments.

## Strategic open items (not in the numbered list — surface periodically)

- **Strategic objections to probe in interviews:** textbook objection (real per mastermind 2026-06-01), prof-incentive misalignment (real). Don't pre-design around the wrong one — let prof interviews tell you which bites harder.
- **Home-teaching market fit** — surfaced 2026-06-01 mastermind as a real adjacency. Not on the fall-pilot path but worth keeping in mind for post-validation pivot scenarios.
- **Claude vs OpenAI fork decision** — tied to step 25 (Probe productization), should resolve by Week 4 of this plan.
- **Monetization LOCKED to model (b) (2026-06-05):** free Probe → $10 Full Summit conversion; ratified by the shipped funnel. Revisit B2B prof-dashboard revenue (Canvas A′ option a/c) only post-validation if conversion is weak. The prof-dashboard model (`vision-articles/v1/vpc_prof_dashboard_canvas_v1.md`) is adopted as **positioning** (prof-primary, mandatory participation, completion-not-score) with the dashboard **concierge'd** for the pilot — it adds nothing to the build critical path. A′ is a crystallization of the 2026-06-03 prof-mandate direction, not a new pivot.
- **Horizon 2 — creator/UGC platform (deferred):** `vision-articles/SummitIsSoRad.md` sketches Summit as a creator marketplace (users author courses, viral "link in bio" distribution, content network effects). Real upside, different product/segment/monetization. **NOT before BYU validates** — do not let it pull build resources pre-Aug-15.
