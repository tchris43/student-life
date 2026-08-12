# Licensure Sprint — August 2026

**Beachhead: licensure / insurance-financial.** Ruled by Taylor 2026-08-06.
**Frame: build the shared core while nobody can block you, then fire both paths async.**

> Supersedes the July discovery sprint's "don't decide until Day 10" posture — Day 10 happened late, and this is the decision. Discovery continues *inside* the chosen segment, not across seven tracks.

---

## The ruling

**Taylor's stated reasoning (2026-08-06):** easier to get conversations, good product fit, and **the employer is often the payer — especially in finance/insurance.**

**Evidence behind it:**
- **3 independent doors** into insurance licensure (Andrew, Janson, Carson), each surfaced unprompted from separate networks.
- **A shared root cause that is exactly Summit's mechanism** — see the encode→perform table below.
- **A named, weak incumbent:** WebCE — *"felt like it was built in the 90s."*
- **Employer-pays confirmed 2 of 3:** Carson's company paid for study material **and the first attempt** (via WebCE); Ethan's company covers his exam fee.

**What was killed to get here:** the bar track (four consecutive legacy exams, zero failures, a channel that structurally cannot produce a NextGen sitter before July 2027). Sales/D2D stays **logged, not chased** — real buyer signal, but passive listening shows sales does not share the licensure wound, and Dad's interview found cert prep there already solved.

---

## The finding the whole sprint rests on

**Encode→perform mis-sequencing — n=6, two segments, six different vocabularies:**

| Person | Segment | How they said it |
|---|---|---|
| Janson | insurance | learned it, **didn't stick** (retention) |
| Carson | insurance P&C | exam asked it **backwards** (transfer) |
| Bar #1 | bar | **graded before encoded** (sequencing) |
| Bar #2 | bar | passive lectures — **self-built** the encoding (construction) |
| Bar #3 | bar | incomplete coverage, **told nothing was missing** (completeness) |
| Bar #4 | bar | **no encoding time in the plan** + rehearsed the wrong conditions |

Plus every passive-listening track independently: *"I memorized it but never actually understood it."* NCLEX, bar, Series 7, MCAT.

**Six users who have never heard of Scott stated his thesis.**

### The corollary nobody had connected: construction beats consumption

All four bar respondents independently bought a retrieval tool the course didn't provide. But what actually *worked*:

- Bar #4 paid **$250 for premade flashcards and never opened them** — credits **outlines he wrote himself**.
- Andrew bought the **middle tier to get flashcards, never used them**.
- Carson bought nothing beyond employer-provided WebCE, ground the quiz bank for answer-recognition, and **failed his first attempt**.

**Buying someone else's artifact failed. Making your own worked.**

That lines up with Summit's strongest product evidence — the 2026-07-28 maze run, where Summit emitted **one** code block in 214 messages and the learner wrote every line.

**The positioning line:** not "an AI tutor" — *the learner produces the material instead of receiving it.*

⚠️ **Honest floor:** n=1 negative against n=4 positive, correlational, bar results not back, and Carson had zero domain background which alone explains a lot. Carry as a hypothesis into the next interviews, not a finding.

> 🔻 **WEAKENED 2026-08-07 by Bar #5** (`interviews/2026-08-07_creighton_bar_taker_questionnaire_5.md`). She bought $230 premade flashcards, **used them, and evangelizes them.** That makes it **4 of 5 bar respondents who used the retrieval tool they bought** — the "purchase intent is weakly connected to usage" caution was over-fit to Bar #4 + Andrew. The durable finding is the original one: **100% independently bought a retrieval tool the course didn't provide.** Construction-beats-consumption drops to a weak hypothesis (n=2 vs n=4).

---

## 🏢 Amendment 2026-08-10 — an employer walked in

Taylor's mother-in-law sent her company's **new-employee training handbook** plus **real new hires to test on**. She is not a buyer and will not be asked to pay — she's helping.

**Why it changed the schedule anyway.** The stated reason for choosing this beachhead was *the employer is often the payer* — and **no employer had ever been interviewed** (see "Getting closer to revenue" below; all three insurance conversations were with learners). This is that conversation, for free, with no scheduling on the critical path.

**Three firsts it produces:**
1. **First employer-side interview.** Ask it Aug 14, *before* she sees any results, so the answer isn't politeness.
2. **First multi-person cohort on material Summit didn't write.** Makes the funnel (sent → started → finished) measurable for the first time.
3. **First real large source document.** Decompose-split has been live since 2026-07-29 and never run on one. Her handbook is now that test, moved up from Aug 15 to Aug 11 because it *blocks* the cohort.

**The competitive signal:** she tried **ChatGPT-generated questions and they were "way too obvious."** Same wound as WebCE — off-the-shelf output nobody has to encode anything to answer. Her question set is kept as a **side-by-side baseline** against Summit's on the identical handbook; it's the cleanest before/after artifact in the file.

⚠️ **Two honest limits.**
- **Free is not demand.** This proves the product works on real people and real documents. It says nothing about willingness to pay, and it must not be allowed to substitute for the Aug 20 first charge.
- **n=1 employer, and she's family.** Her answers are warm-biased in a way the four employer-intro asks (Ethan, Carson, Janson, Andrew) are not. Treat it as the interview that teaches you *what to ask*, not the one that settles the question.

**Scope guard:** same product, different upload. If a task serves only her and not a paying licensure learner, it gets logged, not built. The one exception worth watching is **enrollment** — "enroll 30 students without doing it by hand" and "enroll 6 new hires without doing it by hand" are the same feature, so the Reynolds-branch Step 6 may stop being Reynolds-only.

---

## Why the plan is shaped this way

Two things were making progress synchronous — both fixable:

1. **Reynolds had to answer an open question.** Asking "what do you want from the probe?" of someone on parental leave is the highest-effort thing you can send. **Fix:** send a working probe run + *"would this work for your class?"* — a yes/no answerable one-handed. His own stated delivery model is forwarding links anyway.
2. **Ethan had to schedule a screen-share.** **Fix:** build the engagement instrumentation (pilot Step 7a) *early* — it's what lets you watch anyone use it without being in the room. Live test becomes: send a link, read the transcript, 15-min debrief.

**And ~70% of the work is shared** between the two paths — pacing, report, decompose. Only the forks are exclusive.

**Probe pacing goes first.** If the probe never ends, nobody reaches the report. Documented four times (over-drill, condescending questions, fishing for vocabulary the learner already produced, the 30-min ask ignored across 8 principles). And Ethan: *"half an hour of that and my brain is fried."*

> ⚠️ **The move-on fix needs a CODE-side gate, not just a prompt ask.** Precedent: the session-length target was designed, built, shipped, live — and A2 ignored it in prod (verified uncorrelated). Prompts do not reliably honor budgets. Scott tunes the judgment; your gate is the floor.

---

# 📅 The plan

## Shared core — nobody has to reply (Aug 7–13)

**Fri Aug 7 · Drive ~3 hr — per-principle move-on gate**
Code-side turn budget per principle that forces the advance + honors the stated time budget.
→ *Goal: people finish the probe. Nothing else matters if they quit halfway.*

Same day, Tier 5:
- 📤 Send Scott the prompt half — **#219** (over-drill / condescension) + **#201** (pacing, depth).
- 📞 **Employer-intro ask** to all four insurance contacts: *"Who at your company decides what training you use?"*
- 📧 Push the tech-transfer process to close.

**Sat Aug 8 · buffer** — take the Ethan session if he's free. **Sun Aug 9 · OFF.**

**Mon Aug 10 · Drive ~3 hr — Scorer four-slot schema**
Split `emit_reports` into per-concept fields: *where you're at · what you didn't surface · close it yourself · close it with Summit.* Add a real `band` field in the same pass.
→ *Goal: the report stops changing shape run to run.*

> ⚠️ **Coupling trap:** the probe currently scrapes its band out of the `Overall lecture score: NN` heading (`parseStudentReport`). Remove the heading later without the new field and the band silently disappears. Ship the field now.
> **Lane split:** the tool schema is engineering (Taylor). The wording inside the fields is pedagogy (Scott, #207). Ship the fields; let him tune the language after.

**Tue Aug 11 · Watch ~2 hr — wire `renderGapView` to the new slots**
The collapsible structure already shipped 2026-07-29; this fills the three slots that have no data.
→ *Goal: the report reads as a map, not "you failed everything."*

**Wed Aug 12 · Review ~1–2 hr — engagement instrumentation (pilot Step 7a) — MOVED UP**
Probe-completion + engagement. No FERPA, no consent build (that's the 7b arm, deliberately not in scope).
→ *Goal: the async unlock — watch anyone use it without scheduling anything.*

**Thu Aug 13 · decompose-split on a real large source**
Live since 2026-07-29, **never run on a real large source.**
→ *Goal: big documents survive — the untested path both Ethan and a real course will hit.*

## Fire both, async (Aug 14)

**Fri Aug 14**
- 📧 **Reynolds:** recorded probe run + *"would this work for your class?"*
  → *Converts a question he has to think about into one he can answer in five words.*
- 🔗 **Ethan:** `grant_bypass` his email, send the link, run it whenever.
  → *His exam is imminent; this takes the calendar off the critical path.*

**Sat Aug 15 · eval the move-on gate on real transcripts**
Per CLAUDE.md rule 7 — a load-bearing LLM judgment needs a real-data eval as its ship gate; unit tests prove the wiring, not the judgment.
→ *Goal: prove the pacing fix works before a class sees it. A wrong judgment here is silent.*

**Sun Aug 16 · OFF.**

## Forks — whoever answers first (Aug 17+)

**Ethan branch** — read his transcript, 15-min debrief, fix what he hit.
→ *Goal: turn one real user into a product that works for the next twenty.*
**Likely candidate:** *show the test blueprint and where he stands on it.* Andrew's #1 want (*"it's hard to know exactly what's going to be on a test"*) and Ethan's (*"I don't have a bank of knowledge I know I should know"*). Summit does not emit this today.

**Reynolds branch** — faculty auth + enrollment gate (pilot Step 6); class view **only if he says that's the job.**
→ *Goal: 30 students get in without you doing it by hand — the difference between a pilot and a demo.*

**Neither answers** — go straight to Phase 3. It does not depend on them.

## Phase 3 — more people like him (Aug 20+)

**Licensure front door** — copy + routing, no backend. Query-param landing, not a subdomain (per the July sprint doc's ruling).
→ *Goal: one link that explains itself to a stranger, so discovery stops depending on you being in the room.*
**The headline is already written, by users:** *"the test was backwards from the material"* · *"I learned it but it didn't stick."*

**Cohort broadcasts** — Janson, Carson, and Andrew each offered to forward a request to people prepping right now.
→ *Goal: 3 people becomes 30.*

---

## 💰 Getting closer to revenue

**The gap is NOT product maturity.** Paywall, per-usage credits, and Stripe are already built. Tech transfer is nearly closed and **the LLC exists** (corrected by Taylor 2026-08-06). What remains on the money path is the lawyer/liability review and flipping Stripe to LIVE.

**So the real gap is this: the segment was chosen because employers pay, and no employer has ever been interviewed.** All three insurance conversations were with *learners*.

**Three standing practices from here:**

1. **Get one employer conversation early.** Four warm doors already exist — each contact is an intro to whoever signs for their training (Ethan's firm is even named in his interview). The pitch to test: *Carson failing his first attempt cost his employer real money.* Nobody who feels that has heard it.
2. **Ask the money question. It has never been asked.** Thirteen interviews, zero asked what they'd pay or who approves it. One line, every conversation from here.
3. **Take the roofing CEO's buyer conversation.** Sales is not the beachhead, but he is the only person in the file with budget, authority, and two standing offers (his training doc + a login to the tool he pays for). One hour, as a *buyer interview*, not a track revival.

⚠️ **The caution from our own data:** three people paid for retrieval tools they never opened. **Purchase intent in this market is weakly connected to usage.** When money does change hands, chase *usage* as the proof, not the sale.

---

## Open questions

| Question | Why it matters | Cost to close |
|---|---|---|
| **Who paid Carson's RETAKE?** | Employer bought one shot. If attempt two was his own money, failure is personally expensive — a much stronger pull than a covered course. | One text (thread is live) |
| What does Reynolds actually want from the probe? | Phase 1's report days assume a per-student read. If he wants "where is my class weak before I teach," Mon–Tue shift to the class view. | The Aug 14 send |
| Who is the buyer — agency, carrier, or the individual? | Decides the entire go-to-market. | The employer-intro asks |
| What would anyone pay? | Never asked, 13 interviews. | One line per conversation |

## Doors open and unconverted (as of 2026-08-06)

Bar #4 (offered a **phone call**) · Bar #3 (follow-up) · Roofing CEO (**training doc + competitor login**) · Jeff Hill (*"I'll spend the work with you, man"*) · Andrew (*text me, I know lots of people*) · Carson (cohort + a dated life exam) · Janson (cohort + recruit intros) · Ethan (a **named BYU Business School intro**, never collected)

**Eight.** As of the ruling, zero walked through. This — not market silence — was the actual bottleneck.

## Honest floor

- Six of thirteen interviews are **paraphrase from Taylor's recall**, not verbatim.
- The **five** bar respondents are one school, one cohort, one vendor, and **zero failures** — the informative half of that cohort never showed up. All are pre-results; **September is when that changes**, if the track is ever revisited.
- **Bar #5 (2026-08-07) was the first respondent to LIKE the incumbent** — "pleasantly surprised," ~$650 net, good summer. Reinforces the kill: Barbri is not a weak incumbent the way WebCE is.
- **Nobody in any track has been asked what they'd pay.**
- Phase 1 builds against an *inference* about Reynolds until the Aug 14 send comes back.
