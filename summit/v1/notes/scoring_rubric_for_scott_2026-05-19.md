# Scoring rubric — handoff for Scott

> Distilled from our 2026-05-19 voice call. This is the Scott-facing version — meant to be everything you need to design the Agent 4 prompt without re-reading the meeting notes. Internal capture lives in `scott_meeting_2026-05-19.md`; this doc pulls out only what informs the rubric.
>
> **What you're being asked to design:** the Agent 4 prompt that takes a session transcript (+ application-problem response, if that lands) and produces a score + research-grounded reasoning + identified gaps.
>
> **Where you'll do it:** the per-agent draft editor (the "coding domain" we shipped 2026-05-13).
>
> **What Taylor builds in parallel:** `prompts/agent4.md` scaffold, DB schema for score storage, score endpoint wiring, score-display UX. None of that is pedagogy — it's plumbing waiting on your output schema.

---

## 1. The job to be done

Agent 4 produces a **trustworthy mastery signal**. Two audiences read it:

1. **The learner** — to see their own progress session-over-session.
2. **The prof** — to know whether their student actually understands the material.

Both audiences are BYU-load-bearing. Reynolds' framing: a prof wants to point students at Summit and have them come back when Summit says they're ready. The score is what makes that hand-off credible.

Score the **learning**, not Summit's effectiveness. Mentally detach scoring from Summit-the-product — the score is built on research and applies the same standard regardless of how the learning happened. Don't tune the rubric to favor Summit's pedagogical approach.

---

## 2. The curve (decided)

Stable + intentionally harsher than university curves. Profs are informed of cut-offs; Summit does NOT curve to course grades. Year-over-year comparisons across Summit versions only mean something if the curve doesn't drift, so this is locked unless we explicitly revisit it.

| Score | What it means |
|---|---|
| **90–92** | Expert-of-the-field level — multiple perspectives + deep coverage across the whole topic |
| **75–80** | Really understands this concept |
| **70+** | Good handle on the material — can move on to other topics |

Reference point: Taylor's own recent session scored 68. Not bad — the curve is just deliberately strict.

**Decided (for now): expert-only-gets-90.** Taylor floated whether a learner who deeply understands a foundational sub-piece could get 90 without being expert across the whole topic. You pushed back: at 90 you should have topic-wide depth, not just one sub-principle mastered. Taylor agreed. If we revisit this later, profs need to be told the cut-offs changed.

---

## 3. Inputs to the rubric

**Always:**
- Full session transcript (Agent 1 intake + Agent 2 synthesis + Agent 3 loop). The transcript IS the input — generic rubric ratings won't earn the prof's belief; specific moment-references will (*"learner went from 'they share a runtime' to articulating why isolation matters in 3 turns"*).

**If the application-problem beat lands (see section 5):**
- Learner's response to the application problem, including their step-by-step reasoning.

---

## 4. Outputs (this is one of the two Tier 1 gaps that block Taylor's Wed scaffolding)

We agreed Agent 4 produces three things:

1. **Score** (0–100, per the curve above)
2. **Reasoning** — research-grounded, defensible. Every score has an explanation Taylor can back-link to learning-science research.
3. **Gaps** — what the learner doesn't yet understand, surfaced for in-Summit follow-up (see section 6).

**What we still need from you to unblock scaffolding:** the exact output schema. Some specific things Taylor needs to know:

- Is the score a single 0–100 number, or do you also want sub-scores (per-principle, or per-rubric-dimension)?
- Reasoning structure — one long paragraph, or structured fields (e.g. evidence quotes from transcript + principle-level commentary + overall verdict)?
- Gap list shape — flat array of gaps, or grouped by principle, or ranked by importance?
- Should there be confidence / uncertainty signal anywhere (e.g. "low-confidence score, session was too short to fully assess")?

Once you give a rough shape, Taylor scaffolds the DB schema + endpoint to match.

---

## 5. The application / transfer-domain problem (new pedagogy lever)

This was the most consequential addition from our meeting. The framing:

**Beyond the causal chain (Agent 3's loop), ask the learner to solve a problem that uses the principle.** Your examples:

- **Accounting:** *"Look at this transaction — tell me where the debit and credit are, and where it lives on the balance sheet."*
- **Isaiah 10:** *"You're a mission president. You have a missionary who's prideful — how would you use Isaiah 10 to teach him?"*

**Full understanding = right answer + right step-by-step reasoning.** Both are required — the answer alone doesn't prove understanding, and the reasoning without the answer suggests gaps.

**Why this matters double:** it also solves the Agent 3 cut-off problem Taylor flagged in the meeting. Sessions currently don't cut off cleanly — they just go until the learner disengages. Application-problem completion gives the session a natural arc + a payoff (the "runner's high" framing you used: *"they should feel they accomplished something"*).

**This is the other Tier 1 gap that blocks Taylor's scaffolding.** Specifically:

- **Who generates the application problem?** Agent 3 mid-session as the natural endpoint? Agent 4 separately after the loop? Pre-baked per-topic (problem library curated ahead of time)?
- **Where in the flow does it land?** After Agent 3 finishes? Inside Agent 3's loop as the final beat?
- **How does the learner's response feed the score?** Is it a separate rubric dimension that gets mixed with conversation quality, or is it the primary signal once it exists?

### Score-weighting (decided)

**Mix of conversation + application problem.** Not just one or the other. The conversation surfaces whether the learner can articulate the principle in their own words; the application problem surfaces whether they can use it. Both matter.

Quality-vs-quantity concern (someone dumps a lot of vague text, scores high) — your read: already handled by Agent 3's pushback. If answers are vague, A3 asks for precision. Worth keeping an eye on if it slips, but not blocking.

---

## 6. Gap identification (the freemium connection)

Score reasoning naturally surfaces gaps. Your example shape: *"You understand 3 of the 4 load-bearing sub-principles, but not the 4th — which is why the umbrella principle didn't fully land."* AI is already strong at this; it's not a hard build.

**Anti-homework rule (load-bearing):** Summit does NOT tell the learner to leave Summit. No *"go read this chapter,"* no *"do these drills."* Gaps surface IN-Summit as content for future sessions. Long-term vision: the learner builds a multi-session gameplan from the probing they did in the first session, and each subsequent session closes one identified gap.

Taylor's own user experience confirms this — when Summit tells him to leave Summit, engagement drops. The score's job is to identify what's missing and frame it as the *next session topic*, not as homework.

### The freemium-shape insight (worth surfacing for the rubric design)

You arrived at this independently from BYU's framing: **BYU's specific ask is probing + gap identification.** That maps cleanly onto Summit's freemium shape:

- **Free:** probing → identifies gaps + gives the score
- **Paid:** close the gaps

Taylor was already thinking about this from the paywall-design side. Strong cross-validation. **This is NOT the Demo 1 shape** — Demo 1 runs a full session and THEN Agent 4 scores it (which helps internal data tracking by capturing complete sessions before scoring). The freemium-shaped flow comes later for paywall copy / Phase 4. Mentioning here because it shapes how the rubric should frame gaps: gaps are valuable in their own right (they're the prof signal AND the paid-tier value prop), not just a footnote on the score.

---

## 7. Demo 1 plan for scoring (what runs end-of-week)

- Agent 4 takes the **full session transcript**, returns **score + reasoning + gaps**.
- Application problem may or may not land for Demo 1 depending on how fast we resolve section 5's mechanics. If it slips, Demo 1 ships with conversation-only scoring and the application beat lands for Demo 2.
- Taylor scaffolds wiring + schema this week.
- You write the prompt this week in the per-agent draft editor.
- We dogfood it on Taylor's own recent sessions before showing Reynolds — including comparing the score Agent 4 gives Taylor's session against your gut sense of where it should land.

---

## 8. Where you can write the prompt

The per-agent draft editor that shipped 2026-05-13 — log into the admin, navigate to the "coding domain," and Agent 4 is in the list alongside Agents 1, 2, 3. Drafts save iteratively; you can ship a v0, see real-session scores, iterate.

If the per-agent editor lacks anything you need to write the rubric prompt effectively (variables, transcript-formatting helpers, examples slot), flag it and Taylor adds it.

---

## 9. Things you don't need to design (because they're decided)

So you don't waste cycles on these:

- **Curve and cut-offs** — section 2. Locked.
- **Rubric stability over time** — yes, keep it stable for year-over-year comparison.
- **Mix conversation + application problem in the score** — yes.
- **Score the learning, not Summit's pedagogy** — yes; rubric is research-grounded and standard-agnostic to method.
- **Anti-homework framing for gaps** — gaps stay in-Summit, never sent as homework.

---

## 10. Recap of what's blocking what

| Item | Owner | Status |
|---|---|---|
| Agent 4 output schema (section 4) | **Scott** | Tier 1 blocker for Taylor's wiring + DB schema |
| Application-problem mechanics (section 5) | **Scott** | Tier 1 blocker for Demo 1 scope |
| Agent 4 prompt (rubric content) | **Scott** | Draft in per-agent editor this week |
| `prompts/agent4.md` scaffold | Taylor | Gated on output schema |
| DB schema for score storage | Taylor | Gated on output schema |
| Score endpoint wiring | Taylor | Gated on output schema |
| Score-display UX (learner + prof views) | Taylor | Gated on output schema, can pseudo-design in parallel |

---

## 11. Quotes from our call worth pinning

- *"The gameplan already builds kind of a session plan but the learner can't see it. It needs to have an arc where it's like okay we're wrapping things up... a predictable psychological thing they should experience. It's like a runner's high — they should feel like they accomplished something."*
- *"At 90 you should have multiple perspectives + deep coverage. 75-80 is what 'really understands this concept' looks like."*
- *"Summit doesn't tell the learner to leave Summit. Gaps surface in-Summit as future sessions."*
- *"BYU is asking for probing + gap identification. That's the freemium shape."*

---

## 12. Open in your court (in order of how badly they block Taylor)

1. **Agent 4 output schema shape** — section 4. Text Taylor when you have a rough cut, doesn't need to be final.
2. **Application-problem mechanics** — section 5. Who generates it / where it lands / how it scores.
3. **Agent 4 prompt v0 in the per-agent editor** — once #1 and #2 are settled enough to draft against.

Anything else (curve refinement, sub-score structure, confidence signals) — iterate after v0 ships and we see what real sessions produce.
