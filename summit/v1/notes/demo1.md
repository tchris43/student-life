# Demo 1 — brainstorm working doc

**Status:** brainstorm session 2026-05-12 with Claude. Everything below is subject to change. Scott artifact drafted alongside (`demo1_for_scott.md`).

**Deadline:** Sun 2026-05-17 (5 days from this note).

**Sprint framing:** validation-quality, not production. Wizard-of-Oz back-ends OK where they buy speed. Honest with Reynolds about what's manual.

---

## Foundational insight — the score/report is a *trustworthy mastery signal to the prof*

(captured 2026-05-12, also added to `project_reynolds_byu_buyer_signal.md` memory)

Reynolds described a recurring situation: students come to his office wanting to learn a specific topic (e.g. "how do I build a Chrome extension"). He wishes he could point them at Summit, have them learn it, and **come back when Summit says they understand it**.

This anecdote is load-bearing for the demo design. It surfaces a third use case (ad-hoc prof-points-at-topic learning) distinct from Demo 1 (prof evaluates) and Demo 2 (course-configured). More importantly, it names the **load-bearing job of the score/report**: it's a *trustworthy mastery signal to the prof*, not a report card for the student. The design question that drops out is — **would Reynolds believe it when Summit says "this student now understands X"?**

That belief has to be earned inside Demo 1's 7-ish minutes. Scott's rubric (forthcoming) is one legitimacy layer. The *felt delta from the session itself* is the more credible one — see Path A design below.

---

## Demo structure — three paths from one landing page

Forwarded prof lands on a page with three options. Lower-friction options first.

### Path A — curated demo (~7 min, the hook)
Pre-loaded scenario. No intake. Prof goes through a pre-baked gameplan on a topic *outside their domain*. Ends in score+report.

**Spine:**
1. Brief framing (~30 sec) — landing copy gestures at the Reynolds anecdote: "Reynolds described a student walking in wanting to learn X. Here's what would happen if you pointed them at Summit. Try it yourself — 7 minutes."
2. Session loop (~5-6 min) — Summit's normal pedagogical loop on the curated topic. Pre-baked gameplan (Wizard-of-Oz acceptable for the demo). Loop drives toward one sharp "aha" beat.
3. End-of-session articulation (~30-60 sec) — natural part of Summit's loop; prof articulates their now-understanding in their own words. This IS the artifact (no separate quiz).
4. Score+report (~30 sec) — hand-scored to Scott's rubric. Designed as a takeaway artifact (shareable, looks-at-later-able).
5. CTA (~30 sec) — Path B + "point a student at this" + pricing TBD.

**Why this design (the felt-delta lean):** the prof FEELS the shift in understanding during the loop. They don't need a pre/post quiz to verify it happened — they lived it. The score+report and articulation are *artifacts that anchor the memory* of that experience, not proof-of-learning mechanisms. See "Considered and dropped" below.

### Path B — bring-your-own (~15-20 min, the depth)
Real intake. Real gameplan generation. Real Summit experience. The prof picks their own topic; whatever they bring, Summit handles it.

**Build cost:** lower than Path A in some ways (no curation), higher in others (real intake quality, real gameplan generation against arbitrary topics). For Sunday, Path B can stub to "coming soon — sign up to be notified" if needed. Path A is the door.

### Path C — "Learn how Summit teaches" (~3 min, the theory)
Short video or interactive page explaining the pedagogy. For academic profs who want to vet the theory before trying the tool. Addresses the "educational science backing" angle without forcing it on every visitor.

**Content:** the loop (produce → struggle → understand), the v2.2 spec at high level, Scott's pedagogical philosophy, why Summit ≠ ChatGPT, anti-gaming/anti-surveillance positioning.

---

## Considered and dropped: the pre/post quiz mechanic

Earlier in this brainstorm, we considered a pre-quiz / post-quiz mechanic in Demo 1 — Wizard-of-Oz pitch artifact, not a product feature. The idea: make the mastery delta visible by having the prof attempt comprehension/diagnosis questions before and after the session.

**Dropped on 2026-05-12 because:**

1. **The felt delta during the session is more credible than any quiz-measured delta.** If Summit's loop genuinely produces "I understand X now," the prof feels it. Quiz scaffolding is unnecessary.
2. **Summit's core claim is *understanding*, not measured performance.** Bolting quizzes onto Demo 1 drifts product framing toward standardized testing — exactly the anti-positioning we've held (anti-gaming, anti-surveillance).
3. **The session's natural outputs already produce a tangible artifact** — end-of-session articulation + score+report + transcript. No separate quiz infrastructure needed.
4. **The build cost was high** — hand-authoring valid pre/post items per curated topic, designing approachable phrasing, scoring rubric for the items themselves. Time better spent polishing the session itself.

**Risk we're accepting:** if Summit's 7-min curated session does NOT reliably produce a felt "I get it now" moment, the score has nothing to anchor on and the demo falls flat. But that risk is a *Summit-core problem*, not a demo problem — if it's real, a quiz wouldn't fix it.

---

## Open questions — to resolve before Sunday

### What topic does Path A use?

**The hard constraint:** the topic must be one the visiting prof *doesn't already know*. A CS prof who knows Chrome extensions cold won't feel the surprise; they'd have to play student, which kills the demo.

**Candidates worth brainstorming (none committed yet):** Bayes' theorem in medical testing (false-positive paradox), compound-interest nonlinearity, how vaccines train the immune system, why airplanes fly (Bernoulli vs Newton), how LLM prompt caching works.

Criterion: most profs across most departments will find it intellectually interesting AND won't already know it. Need a sharp "aha" beat that fits in 7 min. Worth Scott's input.

### First-60-seconds hook
What does the prof see when they click the forwarded link? The pedagogical surprise (T+1min beat) has to land fast or they close the tab. Open.

### Failure modes section
TBD. To cover: Anthropic outage, weird prof topic, mobile glitches, 1-word responses, session timeout, prof drops mid-session. Each failure mode either has a graceful recovery path or kills the demo.

### Pricing and end-of-demo CTA
The Reynolds anecdote (point a student at Summit, come back when it says they understand) opens pricing options beyond $X/semester/student. Per-topic, per-mastery-cert, prof-pays-flat, freemium are all on the table. Decide once the demo CTA is sharper.

### Intake sharpness — generative opening targeted vs broad
Current Agent 1 design (see `summit/v1/prompts/agent1.md` Rule 3) opens with "Walk me through what [topic] means to you — wherever you are with it." Pedagogically sound (production over self-report — Dunning-Kruger argues against asking learners to rate their own prep level), but the openness can produce thin data when the learner answers vaguely.

Sharper version for Demo 1 Path A specifically: since the topic is curated, the generative opening can be **hand-crafted to be topic-specific and concrete** while staying production-based. Not "tell me what you know about Bayes' theorem" (broad, get one sentence), but "imagine a friend just got a positive COVID test — walk me through how you'd think about whether they're actually positive." Targeted production, sharper diagnostic, no self-report.

For Path B (bring-your-own with arbitrary topics) the current open prompt stays — auto-generating sharp topic-specific openings is its own problem. (Origin: Taylor 2026-05-12 — wondered whether intake should ask more specific prep-level questions; reframed to "sharper observed-production prompts" because pedagogy disfavors self-report.)

---

## UX/output conventions in flight (2026-05-12)

### Reveal the gameplan in the score+report (NOT before the session)

**Decision in flight:** the gameplan Agent 2 builds is currently invisible to the learner end-to-end (per `agent1.md` "the learner does not see this agent"). Proposing to reveal it **at the end**, as part of the score+report — "here's the lesson Summit walked you through, and here's how you progressed through it."

**Why this works:**
- Preserves productive struggle during the session (Rule 1 — no recognition before generation; learner can't intellectually skip ahead if they see "principle hierarchy: 1, 2, 3" upfront).
- Adds a concrete personalization artifact at exactly the legitimacy moment in the emotional arc.
- For Path B (bring-your-own with real intake → real gameplan), this is the highest-leverage moment to show the personalization the prof just experienced.
- For Path A (curated, pre-baked gameplan), framing shifts to "here's the lesson Summit just walked you through" rather than "Summit built for you" — still a concrete artifact, honest about it being pre-built.

**Possible variant for Path B:** a one-line teaser between intake and session — "Summit just built you a 6-step lesson on X, let's go." Anticipation without spoilers.

### Bolding convention in chat outputs — sparingly, only the question

**Decision in flight:** keep Summit's chat outputs visually closer to conversation than to a textbook. Prompts themselves use heavy bolding (structural for the model), but learner-facing outputs should not.

- ✅ Bold **the question** when Summit's turn ends in one — helps the learner's eye land on what they're being asked to produce. Reinforces the right pattern (you generate; I ask).
- ❌ Don't bold concepts, terms, or information. Visual emphasis on content = Summit doing the generation for the learner. ChatGPT looks like a textbook; Summit shouldn't.
- ❌ Don't use headers, bullet lists, or other "I am presenting structured information" formatting in normal teaching outputs. Exceptions: the score+report (which IS a presented artifact) and any explicit summary moments.

(Origin: Taylor 2026-05-12 — noticed the prompts use heavy markdown bolding; wondered if outputs should too. Pedagogy answer: no — bolding information conflicts with Rule 1.)

---

## What's already settled (subject to change)

- **Audience: both live-run AND self-serve.** Design for self-serve (the harder bar); live-run is the upgrade case. Reynolds will forward video links.
- **Emotional arc:** skepticism → "oh this isn't ChatGPT" (T+1min) → engagement → productive struggle → legitimacy (felt understanding + score+report) → CTA.
- **Length:** Path A targets ~7 min. Path B is the longer real experience. Path C is ~3 min theory.
- **Three paths from one landing page** (A/B/C).
- **The score/report's load-bearing job** is "trustworthy mastery signal to the prof," not student report card.
- **No pre/post quiz.** Felt delta + natural session artifacts (articulation, transcript, score+report) carry the legitimacy.
- **Path A topic constraint:** must be one most profs don't already know (cross-disciplinary, satisfying "aha" in 7 min).

---

## For Scott
See `demo1_for_scott.md` (draft — needs Taylor's voice pass before sending).
