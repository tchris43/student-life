# Scott meeting — 2026-05-19

**Format:** voice call, Taylor + Scott. Captured from Taylor's voice-to-text transcript.
**Status of Scott blockers entering meeting:** 6 pending (Tier B scoring, payment 4 sub-items, welcome copy, topic-fit gate borderlines, A1 intake-sharpening, Rule 1 softening).
**Status exiting meeting:** 4 of 6 resolved. Remaining 3 (topic-fit borderline, A1 intake-sharpening, Rule 1 softening) untouched — Scott can iterate async via the per-agent draft editor.

---

## Part 1 — Scoring

### Why scoring is the next bottleneck

- Reliable scoring is what shows increased understanding session-over-session. Without it, "Summit improves people's learning" is unverifiable to ourselves OR to BYU.
- BYU explicitly asked for it. Scott's read: not a persuasive task — just a build task.
- Keep the rubric **stable** so year-over-year comparisons mean something. Keeps us in experimental-design posture.
- Two audiences for the score: (a) learner — see own progress, (b) prof — see learners' progress. Both BYU-loadbearing.

### Agent 4 — confirmed architecture

- **Separate agent** (Agent 4), NOT extension of audit endpoint. Supersedes the gameplan's 2026-05-13 "default = extend audit endpoint" lean.
- **Inputs:** session transcript. Probably also application-problem responses if that pedagogy beat lands.
- **Outputs:** understanding score + reasoning + identified gaps.
- **Reasoning must be research-grounded.** Every score has a defensible explanation Taylor can back-link to research. Scott owns the prompt; Taylor reviews.
- **Split of work:** Scott writes/iterates the Agent 4 prompt in the per-agent draft editor (the "coding domain" shipped 2026-05-13). Taylor builds wiring + `prompts/agent4.md` scaffold + DB schema for score storage + score endpoint.

### Curve

- Intentionally harsher than university curves (grade inflation, AC for "barely understood but going to be applied"). Summit doesn't have the same incentives so we can score honestly.
- **70+ = good handle on the material** (can move on to other topics).
- **90-92 = expert-of-the-field level.**
- Taylor's own recent session: 68. Not idiot-level — just intentionally harsh.
- **Open question Taylor floated, Scott pushed back, Taylor agreed for now:** can a learner who deeply understands a foundational sub-piece get 90 without being expert across the whole topic? Scott's read: no — at 90 you should have multiple perspectives + deep coverage. 75-80 is what "really understands this concept" looks like; 90-95 requires the topic-wide depth. **Decided for now: expert-only-gets-90.** If we change this later, profs need to be informed of cut-offs.

### New pedagogy lever — application / transfer-domain problems

- Beyond causal chain: ask the learner to **solve a problem** that uses the principle.
- Examples Scott gave:
  - Accounting: "look at this transaction — tell me where the debit and credit are and where it lives on the balance sheet."
  - Isaiah 10: "you're a mission president, you have a missionary that's prideful — how would you use Isaiah 10 to teach him?"
- Full understanding = right answer + right step-by-step reasoning. Both required.
- **Solves the cut-off problem** Taylor raised in Part 2 (Agent 3 doesn't currently cut off — application-problem completion gives the session a natural arc + payoff).

### Score-weighting + quality-vs-quantity

- **Weighting: mix** of conversation + application problem. Not just one or the other.
- Quality-vs-quantity concern (someone dumps a lot of vague text, scores high) — Scott's read: already handled by A3 pushback. If answers are vague, A3 asks for precision. Worth making explicit if it slips, but not blocking.

### Score posture — separate from Summit pedagogy

- Score the learning, not Summit's effectiveness. Don't tune Agent 4 to favor Summit's pedagogical approach.
- Mentally detach scoring from Summit-the-product. Built on research; same standard regardless of how learning happened.

### Feedback to learner — gap identification

- Score reasoning naturally surfaces gaps. ("You understand 3 of the 4 load-bearing sub-principles but not the 4th, which is why the umbrella principle didn't land.")
- AI is good at this already; not a hard build.
- **Anti-homework rule:** Summit doesn't tell the learner to leave Summit ("go read this chapter, do these drills"). Gaps surface IN-Summit as future-session content. Long-term vision: learner-generated multi-session gameplan from the probe.
- Taylor's personal user experience: doesn't like when Summit tells him to leave Summit. Engagement is better when everything stays in Summit.

### Freemium connection — NEW INSIGHT from Scott

- BYU's specific ask = probing + gap identification. That's what they want a chatbot to do.
- Maps cleanly to Summit's freemium shape: **probing (free)** → identifies gaps + gives score → **close gaps (paid)**.
- Same insight Taylor had been thinking about for paywall design — Scott independently arrived from BYU's framing. Strong cross-validation.
- **Not Demo 1 shape.** Demo 1 = full-session-then-Agent-4 (helps internal data tracking by capturing complete sessions). Freemium-shaped flow comes later for paywall copy / Phase 4.
- Useful for Phase 4 paywall value-prop copy: "free probe = your score + gaps; paid = close them."

### Demo 1 plan for scoring

- Agent 4 takes full session transcript, returns score + reasoning + gaps.
- Taylor scaffolds wiring tomorrow (Wed 2026-05-20) while Scott writes the prompt.
- Open: exact output schema (Taylor needs this before he can scaffold meaningfully).
- Open: application-problem mechanics (who generates it, where in flow it lands).

---

## Part 2 — Session length + use cases (mid-meeting tangent)

### Session length / cut-off problem

- Taylor raised: long sessions risk feeling like a "reading assignment." Even great sessions risk students opting out if they can't predict completion.
- Currently Agent 3 doesn't really cut off — goes until user disengages.
- **Solution direction (Scott):** sessions need a **clear arc** with a predictable psychological payoff at the end. Runner's-high feeling — "I just did a problem I couldn't do before." Application-problem completion delivers this.
- The gameplan already builds an internal session plan; learner just can't see it. Surfacing an arc-shape to the learner (without revealing the gameplan) closes the gap.
- Concrete UI/pedagogy ideas: progress indicator, expectations-setting copy in onboarding, A1 sub-question "how much time do you have?" → set realistic scope for THIS session.
- **Concern Taylor flagged:** A3 currently gives "option A or option B, where do you want to go" — that's not arc-shaped, that's optionality. Should be: "here's the path, we're going through it."
- Scott's payload-game-mode analogy: learner stays close to the gameplan vehicle to escort it from point A (where A1 met them) to point B (understanding the source material). Whole session is one escort.

### Use case framing — pitch sharpening

- Summit's mission ("improve understanding") is too broad — same surface as ChatGPT/Quizlet to the eye.
- Need a recognizable use-case wedge so a prof immediately knows "oh, that's what Summit is for."
- Candidates Scott + Taylor discussed:
  - **Class prep** (instead of doing the assigned reading, summit it). Recurring usage, lectures often badly suited to the material Summit handles well.
  - **Test prep / gap identification before exams.** Highest student-incentive wedge. Students will pay for grades when they won't pay for learning. Veggies-in-muffins (real learning lands while the wedge is grade-shaped).
  - Future idea: **live-lecture mode** — students use Summit at key stopping points during a live lecture. Not now.
  - Future idea: **fluency mode** — memorization tactics layered on understanding. Would make Summit the best test-prep tool in the world per Scott.
- **Decision:** validate both class-prep and test-prep framings with friends-of-friends profs. Pick whichever lands more interesting interest. No owner / timeline assigned in the meeting — open.

---

## Part 3 — Payment / paywall

### Resolved

1. **Paywall location:** end of first free session. Confirmed.
2. **Pricing model:** **per-usage credits, NOT per-session.** Supersedes 2026-05-12 "per-session ~$5" plan in the gameplan. Reason: simpler, matches the AI norm (Claude/ChatGPT/etc. all credit-shaped). Taylor floated per-session, Scott + Taylor both landed at per-usage as more honest.
3. **Mid-session credit exhaustion:** stop and prompt to pay. Do NOT let them finish for free.
   - Justification: highest buying-intent moment. Cite: Scott's friend put in $20 on Claude when he ran out mid-session because he needed it.
   - Fair-feel concern: addressed by #4 below.
4. **Usage display is REQUIRED.** Claude-style visible balance. Otherwise mid-session paywall feels like a bait-and-switch. With clear display, users know it's coming and can budget.
5. **Validation-phase pricing:** heavily subsidized. ~$1 for a generous credit pack — real charge required (NOT card-on-file with $0). Reason: $1 is a real commitment signal. Card-on-file with $0 = nothing.
6. **Pilot funding:** validation grants ($2 × $500 = ~$5K base, more pending) fund API costs for pilot users. Bypass codes for Scott + Taylor + invited testers.
7. **Sign-in timing:** before first session. Confirmed (current Phase 2A build is correct).

### Onboarding / friction

- Scott: "Pedagogy I have opinions on. Onboarding is computer-science — make it as frictionless as possible. I trust you with all of that."
- **Welcome page value-prop copy: Taylor owns it.** Was a Scott blocker; now isn't.

### Open from this section

- Pricing **magnitude** — "~$1 for a generous credit pack" needs a concrete number. N free credits on signup = ~Y sessions; M paid credits for $1 = ~Z sessions. Need numbers before Stripe checkout link can go live.
- Free-first-session as credits — if it's credits-under-the-hood, what if their first "free" session exhausts allocated credits mid-flow? Same paywall flow as paid users, or special-case the first session?

---

## Gaps identified after meeting (not all addressable by Scott)

### Tier 1 — blocks Wed/Thu work

1. **Agent 4 output schema.** Blocks Taylor's scaffolding tomorrow. Text Scott specifically on this.
2. **Application-problem mechanics.** Who generates the problem (A3 mid-session? A4 separately? pre-baked per topic?). Where in flow it lands. How learner response feeds the score. Foundational for Demo 1.
3. **Pricing magnitude — N free + M paid credits, $X per session typical cost.**
4. **Free-first-session credit allocation behavior.**

### Tier 2 — Scott still pending, async OK

5. **Topic-fit gate borderline cases** — Demo 1 onboarding 6a needs Scott's call on time-mgmt, communication skills, etc.
6. **A1 intake-sharpening proposal** — `agent1_intake_sharpening_proposal.md` on Scott's desk for review.
7. **Rule 1 softening boundaries** — "show me X as scaffolding" vs Rule 1 violation. 2026-05-14 time-mgmt session.
8. **A2 huge_vein prompt content** — A2 still placeholder. The single most important field.
9. **2026-05-14 pedagogy refinements** — A1 doesn't exit fast enough, A3 doubles down on rejected analogies, A3 escalates on terse responses.

### Tier 3 — strategic / timeline

10. **Demo 1 timeline vs new scope.** Demo 1 slipped 2026-05-17 → Wed/Thu 2026-05-20/21. This meeting added Agent 4 build + application-problem mechanics + score storage + score display UX + welcome-page copy. Plus Phase 2B/2C/2D/2E + Stripe + pre-Reynolds validation pass. Wed/Thu is optimistic.
11. **Reynolds re-baseline.** He was expecting Demo 1 by 2026-05-17. Two days late, more scope added. Worth a short text once revised date is credible.
12. **Demo 1 video walkthrough** — build item 5, never scheduled. This is what Reynolds forwards.
13. **Pitch frame validation** — class prep vs test prep. No owner, no timeline.

---

## What changed in the gameplan (write-back list)

- Scoring architecture: extend-audit-endpoint default → Agent 4 separate agent (supersede 2026-05-13 entry).
- Pricing model: per-session ~$5 → per-usage credits, ~$1 commitment for generous pack (supersede 2026-05-12 entry).
- Sign-in timing: confirmed before-first-session (no change, but lock it).
- Welcome page copy: moved from Scott-pending to Taylor-owns.
- Mid-session exhaustion behavior: stop-and-prompt (new decision).
- Usage display: REQUIRED (new requirement).
- New scope items captured for post-Demo-1: session-arc/cut-off, A1 "how much time?", pitch frame validation, fluency mode, live-lecture mode.

---

## Quotes worth preserving (for prompt iteration / pitch)

- *"The gameplan already builds kind of a session plan but the learner can't see it. It needs to have an arc where it's like okay we're wrapping things up... a predictable psychological thing they should experience. It's like a runner's high — they should feel like they accomplish something."*
- *"At 90 you should have multiple perspectives + deep coverage. 75-80 is what 'really understands this concept' looks like."*
- *"Summit doesn't tell the learner to leave Summit. Gaps surface in-Summit as future sessions."*
- *"BYU is asking for probing + gap identification. That's the freemium shape."*
- *"Pedagogy I have opinions on. Onboarding is computer-science — make it as frictionless as possible."*
