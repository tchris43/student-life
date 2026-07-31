# Competitive pass — bar exam / NextGen (2026-07-29)

**Scope:** the Day-8 competitive pass for the **bar** sub-segment of Priority 1 (licensure). Desk research only, ~60–90 min cap per [customer_discovery_sprint_2026-07.md](customer_discovery_sprint_2026-07.md). Triggered by the [grandpa expert interview](interviews/2026-07-29_grandpa_law_prof_bar_lsat.md).

**Status:** ⏸ **PARKED pending user evidence.** Landscape is mapped; the thesis is unfalsified but untested. Do not build. The gate is the grandpa questionnaire (below).

---

## The three sprint questions

**1. What do they pay for today?** A full course ($1,200–$2,900) **plus** supplements. Almost nobody uses one product.
- Big three: **Barbri** $1,700–$2,400 (largest share, sold through law schools from 1L) · **Themis/UWorld** ~$2,900 · **Kaplan** ~$1,900.
- Alt courses: No Bull, **GOAT** (~$100/module, retaker cult following), Quimbee $1,200–1,500, Studicata.
- MBE banks: **AdaptiBar** ~$400 (Barbri-owned, NCBE-licensed) · **UWorld** ~$350 (free w/ Themis, same licensed pool).
- Written/essay specialists: **BarMD** (free YouTube + tutoring), SEPERAC, MTYLT, SmartBarPrep, JD Advising One Sheets, Critical Pass.
- AI newcomer: **Bear the Bar** — $295, free 50-question tier, AI-generated unlimited MBE + adaptive explanations. **MBE-only.**

**2. What does it cost?** $1,700–$3,300 all-in for a first-timer. Retakers pay twice.

**3. Why doesn't it solve the pain?** Three documented failures:
- **Passive.** Outdated lectures, overwhelming volume, "damn tedious." Themis's whole pitch is that 4-hour lectures don't work.
- **Memorize ≠ understand.** *"I had been a victim of Barbri's methods."* / *"The second time I took the bar I studied the exact same way and I got the exact same result."* (see [passive_listening_2026-07-17.md](interviews/passive_listening_2026-07-17.md))
- **Written/applied prep is the thin layer.** Themis explicitly criticized for "incomplete PT prep"; a cottage industry (BarMD: *"took me from failing MPTs to crushing them"*) exists to patch it.

---

## The structural finding

The market splits into three layers with **very different defenses**:

| Layer | State | Verdict |
|---|---|---|
| Content (outlines, lectures) | Commoditized — *"the material is the material"* | Don't compete |
| MBE drilling | Crowded **and moated** — NCBE licenses the real retired questions; unlicensed simulated banks are a known failure mode (Quimbee) | Stay out |
| **Written / applied feedback (PT, essays)** | **Thin, cottage, single-operator, tutor-shaped. No licensing moat — NCBE releases past MPTs free with point sheets, and NextGen sample PTs are free.** | **The seam** |

**NextGen moves ~1/3 of the exam into the third layer.** ([format detail](interviews/2026-07-29_grandpa_law_prof_bar_lsat.md))

**Supporting tell:** Bear the Bar's own 15-provider "complete 2026 market guide" (published March 2026, 4 months pre-launch) **mentions NextGen zero times.** The entire supplement ecosystem is shaped for the old multiple-choice exam.

---

## Entrenched-incumbent kill check → ⚠️ PARTIAL

**Not a vacuum.** Barbri began rebuilding for NextGen in **2023** and shipped NextGen Bar Review in **March 2026**, plus a separate law-school-curriculum product. Themis/UWorld has had a full-time NextGen team for years. Kaplan has a NextGen course. Barbri + Themis still hold **~70%** of the market and Barbri sells *through the law schools*. The "brand-new market, no competitors" story from the grandpa interview is **false as stated.**

**What survives:** nobody has *outcome* data. The first NextGen cohort sat July 28–29, 2026. Whether those new courses actually work on performance tasks is unknown to the incumbents too.

**Named risk:** **Bear the Bar** is the nearest competitor — AI-native, adaptive, $295, already shipping. Today it's MBE-only (the shrinking side), but NextGen PTs are the obvious next move. There is no multi-year window.

---

## Adjacent demand signals

- **Retakers are the proven buyers and they prove the thesis.** Unanimous pattern: abandon passive lectures → active practice. *"I tried three times to learn everything in the Barbri/Themis courses and failed. Lots of licensed practice questions."* 30–46 point score jumps credited to the switch.
- **Generic AI already won the essay-feedback job.** The documented budget stack includes *"AI tools like ChatGPT for essay feedback."* Same shape as Janson's insurance exam (see [2026-07-27_janson](interviews/2026-07-27_janson_d2d_sales_and_insurance_exam.md)) — demand proven, but free AI is the default competitor, so "AI gives feedback" is not a product.
- **Distribution in this market is SEO content marketing** (the Bear the Bar guide is itself the play) and, for Barbri, the law-school channel.

---

## ⚠️ Hands-on competitor test — Bear the Bar, MEE written mode (2026-07-29)

Taylor ran the free tier (50 credits, Civil Procedure only, no card) in ~20 min. **Result: they are far better than the desk research suggested, with one sharp, demonstrated weakness.**

**Product shape:** $295 full bundle · free 50-question tier · mobile web app · "Short Form" written mode with a **rubric score + subscores** (rule statement/framework, analysis/application), **Socratic follow-ups**, an **edit-and-resubmit rescoring loop**, and a **"Discuss with your coach" chat sidebar**.

### What they passed

- **Noticed absence, not just error.** Taylor submitted a deliberately half-right answer that omitted the claim-preclusion half entirely. It scored 4/10 and led with the omission. Catching what *isn't* there is the hard half of grading.
- **No hallucination under pressure.** Planted two false premises (fake case name for the Pioneer factors + a 6-month Rule 60 limit). It corrected both precisely — *Pioneer Inv. Servs. v. Brunswick*, 507 U.S. 380 (1993); one-year outer limit under Rule 60(c)(1) — and flagged six months as a known distractor. **Did not fold to the user's framing.** This is the disqualifying failure mode in high-stakes prep (cf. Ethan: *"AI hallucinates on financial numbers half the time"*) and they don't have it.
- **Real session memory.** Asked "what should I work on next?" it diagnosed a pattern *across* the prior turns — *"you are also mixing up specific deadlines and case names"* — and assigned work. Not per-question dressing.
- **Taught the WHY, not a restatement.** On 55(c) vs 60(b) it explained the competing values (accuracy/merits vs. finality), the ministerial-clerk vs. court's-final-act distinction, and the incentive rationale. Genuine conceptual teaching.

### ⭐ The demonstrated weakness — it cannot tell understanding from transcription

The coach handed Taylor an explicit 3-part outline of what a 10/10 answer contains. Taylor **pasted that outline back as prose, adding nothing of his own.**

**Score: 9/10** (3/3 framework, 6/7 application) + *"You have clearly synthesized the procedural mechanics"* + **"I'd recommend you move on to the next question."**

It **certified mastery on the basis of regurgitating its own hints, and advanced him.** Related tells: a one-tap **"Show me a 10/10 answer"** escape hatch (productive struggle is optional), and pre-generated follow-up questions that name the answer inside the question (*"…especially the 'final judgment on the merits' element"*).

**This is Scott's pedagogy thesis, demonstrated against a live competitor** — generous scaffolding produces answers that look like learning. It is the one durable differentiator found.

**Honest counterweight — do NOT oversell it:** their product is better on every other axis and costs $295. Most users would *prefer* the generous version; it feels more helpful in the moment. Summit's claim is **retention and transfer**, which is unproven and needs measurement, not assertion. A preference test would lose.

### Still open after the test

- **Retention.** Nothing observed makes it stick past the session. Cheap check: log back in ~1 week (2026-08-05) and see whether it revisits Rule 60 or has forgotten. Same gap Janson named on his insurance exam.
- **NextGen performance tasks.** Everything tested was **MEE essay** shape. Whether the rubric generalizes to a PT (closed universe of documents, draft a memo to a client, legal research) is untested — that's the remaining edge, if any.

---

## The narrow thesis (unfalsified, untested)

> Practice + feedback on **NextGen performance tasks** — the lawyering-task third of the exam with no incumbent product, no licensing moat, free official practice material, and a proven population (retakers) that already rejects passive courses.

**⚠️ Weakened by the hands-on test (above).** "No incumbent in written/applied feedback" is **mostly false for MEE essays** — Bear the Bar occupies it competently at $295, live today. What survives is narrower and harder: a **pedagogy** bet (withhold the answer, force construction → better retention) that is **unproven and would lose a preference test**, plus the still-untested question of whether anyone has cracked **NextGen PTs specifically**.

**Verdict: not a kill, but no longer the strongest track.** It should not outrank segments where Taylor has warm doors and demonstrated pain (dental, D2D sales). Keep it alive at zero cost via the grandpa questionnaire; do not spend build hours here.

**Falsification gate — do not build before this returns:** the grandpa questionnaire to the Creighton trial team. Q3 (*"what surprised you on exam day — anything your prep hadn't gotten you ready for?"*) is the whole test. **If the July 2026 cohort says PT prep was adequate, the track dies.**

⚠️ Screening caveat: Creighton is Omaha → **Nebraska is July 2027**, so most of that cohort sat the **legacy** exam. Only **Missouri** sitters took NextGen. Ask which state + format; keep legacy and NextGen answers separate in the notes.

---

## Sources
NCBE ([NextGen format](https://www.ncbex.org/exams/nextgen/about-nextgen) · [July 2026 statement](https://www.ncbex.org/news-resources/statement-july-2026-nextgen-bar-exam-administration) · [free sample questions](https://www.ncbex.org/exams/nextgen/sample-questions) · [study aids](https://www.ncbex.org/study-aids/nextgen-ube)) · [jurisdiction timeline](https://nextgenbargo.com/jurisdictions) · Bear the Bar ([provider guide](https://www.practiceworks.io/bearthebar/research/provider-summary/) — *competitor-authored, read for the quotes not the framing* · [Barbri vs Themis](https://www.practiceworks.io/bearthebar/research/barbri-vs-themis/) · [product](https://www.practiceworks.io/bearthebar/)) · [Barbri NextGen](https://www.barbri.com/bar-review-course/nextgen-bar-prep) · [Themis NextGen](https://www.themisbar.com/nextgen-bar-exam) · [JD Advising NextGen FAQ](https://jdadvising.com/next-gen-bar-exam-overview-faq-updated-in-2026/)
