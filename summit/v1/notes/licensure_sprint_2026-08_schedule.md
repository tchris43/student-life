# Licensure Sprint — Schedule Only (Aug 10–21, 2026)

Glance here each morning. Reasoning + evidence live in [licensure_sprint_2026-08.md](licensure_sprint_2026-08.md).

> **🔄 REWRITTEN 2026-08-10.** Two changes: (1) Fri Aug 7 slipped, so Week 1 re-baselines to today. (2) A **real employer handed over a real training handbook and a real cohort of new employees** — free, warm, no scheduling required. That is the one thing 13 interviews never produced, and it moves the live test three weeks earlier than the front door could.

**🎯 First-dollar target: still week of Aug 20** — front door live + cohort broadcasts + a real charge.
**The corporate lane does NOT produce a dollar** (she isn't paying, on purpose). It produces the thing money needs: *real people who aren't Taylor finishing a real session on material Summit didn't write.*

**Legend:** 🔧 code/prompt · 📞 interview/outreach · 👁 live test · 💰 revenue path · ⚙️ admin · 🏢 corporate-onboarding lane

---

## 🏢 The new lane — what it is and isn't

**What arrived:** Taylor's mother-in-law sent her company's **new-employee training handbook** and has **actual new hires to try it on**. She's helping, not buying.

**Why it's worth reshaping a week for:**
- **First employer-side conversation, ever.** The beachhead was chosen *because employers pay* — and no employer had been interviewed. She's free, warm, and will answer "what would make you actually use this on a new hire" honestly.
- **First real cohort that isn't a favor from a peer.** Multiple learners, same source doc, same week — the funnel is measurable for the first time.
- **First real large source document.** Decompose-split has been live since 2026-07-29 and has *never run on one*. Her handbook is that test, with a real consequence attached.
- **A named incumbent, already beaten once:** she tried **ChatGPT-generated questions and they were "way too obvious."** That's the same wound as WebCE — off-the-shelf output that doesn't make anyone encode anything. Keep her question set as a **side-by-side baseline**; it's the cleanest before/after artifact in the file.

**What it is NOT:** a revenue path, a pivot off licensure, or a reason to build anything corporate-specific. Same product, different upload. **If a task only serves her and not a paying licensure learner, it doesn't get built.**

**Cost:** free cohort runs on the grant. ≈$0.35/probe + ≈$0.30–0.90 project creation. A 6-person cohort is under $10. Not a constraint — but record the real figure, since it's the first multi-user cost read.

---

## Week 1 — build the core, then hand her the link

### Mon Aug 10 · Drive ~3 hr *(slipped from Fri Aug 7 — still goes first)*
- 🔧 **Per-principle move-on gate** — code-side turn budget that forces the advance + honors the stated time budget.
  → *Now doubly load-bearing: a new hire who quits halfway is a bad first impression in front of the one employer you have.*
- 📤 Send Scott the prompt half: **#219** (over-drill/condescension) + **#201** (pacing/depth).
  → *Unblocks the half you can't write yourself before her cohort sees it.*
- 💰 **Employer-intro ask ×4** — Ethan, Carson, Janson, Andrew: *"Who at your company decides what training you use?"*
  → *You're about to have one employer's answer. Four more makes it a pattern instead of an anecdote.*
- 💰 📞 Text Carson: **who paid for the retake?**
- ⚙️ Push tech transfer to close.

### Tue Aug 11 · 🏢 Drive ~3 hr — **her handbook, end to end**
- 🔧 **Decompose-split on her actual handbook** *(moved up from Aug 15 — it's now blocking, not insurance).*
  → *If her document doesn't survive upload, the cohort never happens. Find out on your machine, not hers.*
- 👁 **Run the probe on it yourself, start to finish.** Time it. Note where you'd quit.
  → *You are the last cheap failure. Every bug you find here is one her new hire doesn't.*
- 🏢 **Side-by-side vs. her ChatGPT questions.** Same handbook, her set next to Summit's.
  → *Her "way too obvious" is the whole pitch. Get it on one page while the comparison is free.*

### Wed Aug 12 · Drive ~3 hr *(slipped from Aug 10)*
- 🔧 **Scorer four-slot schema** — split `emit_reports` into per-concept fields (*where you're at · what you didn't surface · close it yourself · close it with Summit*). **Add a real `band` field in the same pass.**
  → *A manager reading six employee reports needs them to be the same shape. Run-to-run drift reads as broken.*
  > ⚠️ Band is currently scraped from the `Overall lecture score: NN` heading. No field = band silently disappears later.

### Thu Aug 13 · Watch ~2 hr + Review ~1 hr
- 🔧 **Wire `renderGapView` to the new slots** — structure shipped 2026-07-29; this fills the three empty ones.
  → *A new hire should finish feeling mapped, not failed. Same fix a licensure learner needs.*
- 🔧 **Engagement instrumentation (pilot Step 7a)** — probe-completion + engagement. No FERPA/consent build.
  → *Promoted from nice-to-have to required: it's the only way you see her employees use it without standing behind them.*

### Fri Aug 14 · fire everything, async
- 🏢 🔗 **Hand off the cohort** — `grant_bypass` each new hire's email, send the link, no calendar involved.
  → *The first group of strangers to use Summit on material Summit didn't write.*
- 🏢 📞 ⭐ **The employer conversation (~45 min) — with her.** Not a demo. Ask: *who normally decides your training spend · what does onboarding cost you today · what would make you keep using this after the favor runs out · what would you pay if you weren't family.*
  → *The single biggest hole in the sprint — the segment was picked because employers pay, and no employer had ever been asked anything.*
  > Ask it BEFORE she sees results, so the answer isn't politeness about your product.
- 📧 **Reynolds:** recorded probe run + *"would this work for your class?"*
- 🔗 **Ethan:** `grant_bypass` his email, send the link, run it whenever.
- 💰 **Set the validation price** — signal, not margin. $1 clears the probe (~$0.35). Don't price the real product off subsidized cost.

### Sat Aug 15
- 🔧 **Eval the move-on gate on real transcripts** — now including whatever came back from her cohort.
  → *Proves the pacing fix holds on someone else's material before more cohorts see it.*

### Sun Aug 16 · OFF

---

## Week 2 — read what real people did

### Mon Aug 17 · 🏢 👁 the corporate read
- 👁 **Read every employee transcript.** Funnel: sent → started → finished. Name the drop-off point.
  → *First time you can say "N of M finished" about anyone who isn't a friend.*
- 🏢 📞 **Her debrief, as a manager:** *would you have put a new hire through that unsupervised? what would you have wanted to see afterward?*
  → *The employer-side product gap, stated by the only employer you have.*

### Mon Aug 17 — Ethan branch *(runs alongside)*
- 👁 Read his transcript · 15-min debrief call.
- 💰 Ask him the money question + collect the **BYU Business School intro** he offered Jul 16.

### Tue–Wed Aug 18–19 — fix what they hit
- 🔧 Ranked biggest-confusion-per-fix-effort. Not pre-planned on purpose.
  > **Filter:** fix what BOTH a new hire and a licensure learner hit. Corporate-only friction gets logged, not built.
- 🔧 **Likely candidate:** *show the blueprint and where you stand on it* — Andrew's #1 want and Ethan's.
- 💰 ⚙️ **Flip Stripe to LIVE** once the lawyer clears.

### Reynolds branch — whenever he replies
- 🔧 Faculty auth + enrollment gate (pilot Step 6).
  > 🏢 **Note the overlap:** "enroll 30 students without doing it by hand" and "enroll 6 new hires without doing it by hand" are the same feature. If the corporate lane keeps going, this stops being Reynolds-only work.
- 🔧 Class view **only if he says that's the job.**

### If neither answers
- Skip straight to Aug 20. Nothing below depends on them.

---

## Week 3 — distribution + first dollar

### Thu Aug 20
- 🔧 **Licensure front door** — copy + routing, no backend. Query-param landing, not a subdomain.
  > Headline already written by users: *"the test was backwards from the material"* · *"I learned it but it didn't stick."*
- 💰 **Paid pack live** on the front door. Real charge, not card-on-file.
  → *First dollar.*

### Fri Aug 21
- 📞 **Fire the cohort broadcasts** — Janson, Carson, Andrew each forward to people prepping right now.
- 💰 **Ask the warm pipeline to pay** — Carson (dated life exam), Ethan, Janson's cohort.
- 🏢 **Ask her for the intro she can actually give:** whoever she knows that buys training and isn't related to you.
  → *A free pilot converts to revenue through a referral, not through her.*

---

## 💰 Revenue lane — standing rules

- **Ask the money question in every conversation.** *"What would you pay? Who approves it?"* Never asked in 13 interviews — **breaks Aug 14.**
- **Chase usage as the proof, not the sale.** A sale that isn't used is a refund waiting to happen.
- **Consumer traction is the employer pitch** — and now it runs both ways: *"a real company put its new hires through this and N finished"* is the line the front door and the next employer both get.
- **Free ≠ worthless, but free ≠ demand.** Her cohort proves the product works on real people and real documents. It proves **nothing** about willingness to pay. Don't let a good pilot substitute for the first charge on Aug 20.
- **Remaining money gate:** lawyer/liability review → Stripe LIVE. LLC exists; tech transfer nearly closed.

## Burnout rules (non-negotiable)

- No Sunday work · one full off-day/week · <25 hr deep work/week · **Drive-tier capped at 3 hr/day.**
- Tier-5 admin (💰 outreach, ⚙️) lives in warm-up/wrap — **it never eats build or interview hours.**
- ⚠️ **Week 1 is now three consecutive Drive days (Mon–Wed).** That's at the cap, not under it. If Tuesday runs long, Wednesday's scorer schema slips to Thursday — it is not worth breaking the rule for.
