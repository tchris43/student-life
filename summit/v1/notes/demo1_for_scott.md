# Demo 1 — current state and open questions for Scott

> Updated 2026-05-13 by Claude. Synthesizes the 2026-05-12 brainstorm with Taylor and the two 2026-05-13 voice conversations with Scott (design + post-session feedback). Presentational voice — Taylor can forward as-is or rework. Subject to change.

> **Precedence rule (explicit per Taylor 2026-05-13):** anything discussed and aligned with Scott on 2026-05-13 supersedes Taylor's prior solo thinking. **Taylor's earlier Path A / B / C structure is SUPERSEDED** by the integrated single-experience onboarding Scott proposed (see "What changed" below). The earlier brainstorm doc (`demo1.md`) is kept as a record of the thinking that led here but is no longer the operative plan.

## Provenance tags used in this doc

- **🔧 [Scott — IMPROVEMENT]** — a specific change Scott proposed during the 2026-05-13 conversations and Taylor agreed with. **These supersede any earlier Taylor-only thinking on the same topic.** Bolded and visually distinct because these are the decisions to implement.
- **[Scott]** — discussed and aligned with Scott in one of the 2026-05-13 conversations (without being a new improvement — could be confirmation of an existing decision, framing he provided, or a question he raised).
- **[Taylor]** — Taylor's solo or Taylor+Claude brainstorm thinking, **NOT yet discussed with Scott**. Pending Scott's read.
- **[Reynolds]** — input from Reynolds (2026-05-04 and 2026-05-12 follow-ups). Already integrated; Scott has seen this.
- **[Claude analysis]** — Claude's analysis layered on top, not from any participant.

## 🔧 Scott's recommended improvements — at-a-glance summary

These are the seven concrete improvements Scott proposed on 2026-05-13 that Taylor agreed with. **All seven supersede earlier solo Taylor thinking on the same topics.** Each is expanded with reasoning further down in this doc.

1. **🔧 [Scott — IMPROVEMENT]** Collapse the three-path (A/B/C) demo structure into **one integrated single experience**. Why-Summit gets woven INTO the flow, not offered as a separate Path C explainer. The learner builds their own schema for "Summit is different" by experiencing it.
2. **🔧 [Scott — IMPROVEMENT]** Replace topic-library curation with a **question + drop-down + freeform** flow. Question: *"What is something you always wanted to master at a deep level?"* Drop-down: listening, leadership, supply/demand (Scott's picks).
3. **🔧 [Scott — IMPROVEMENT]** **Soften Rule 1 to permit scaffolding and source-material analysis.** Worked examples (a code snippet to analyze, source material to read) are now in scope. Still NOT "give the answer to the learning target."
4. **🔧 [Scott — IMPROVEMENT]** **Sharpen Agent 1's generative opening** from broad ("walk me through what X means to you") to concrete-scenario-grounded ("you're building X that does Y — walk me through how you'd think about it"). Same one-turn observed-production posture; standalone proposal in `agent1_intake_sharpening_proposal.md` pending Scott's pedagogy review.
5. **🔧 [Scott — IMPROVEMENT]** **Pricing: first session free, then ~$5/session.** Supersedes the prior $X/semester/student plan. Forces engagement signal, matches ad-hoc use.
6. **🔧 [Scott — IMPROVEMENT]** **Account creation BEFORE the experience** (landing → student/teacher question → account → flow). Reynolds will forward links to many users; manual provisioning won't scale. Moves account/Stripe infrastructure onto the Demo 1 critical path.
7. **🔧 [Scott — IMPROVEMENT — from feedback session]** **Add expectations-setting copy at the start** of the experience. Addresses the builder's-bias gap Scott surfaced after his Chrome-extension session: cold-forwarded profs don't know Summit builds foundation first and may bounce thinking "when do I actually start learning?" by minute 3.

---

## Source artifacts

- `summit/v1/notes/scott_demo1_conversation_2026-05-13.md` — first 2026-05-13 conversation (Demo 1 design)
- `summit/v1/notes/scott_feedback_chrome_extension_2026-05-13.md` — second 2026-05-13 conversation (feedback after Scott's session)
- `summit/v1/notes/scott_chrome_extension_session_supabase.md` — the actual Chrome-extension session pulled from Supabase
- `summit/v1/notes/agent1_intake_sharpening_proposal.md` — proposed prompt change for Scott's review
- `summit/v1/notes/demo1.md` — Taylor + Claude brainstorm working doc (2026-05-12; **superseded** by 2026-05-13 conversations but kept as history)

## What changed since the prior draft of this file

The 2026-05-12 draft proposed three paths from one landing page (curated Path A demo, Path B bring-your-own, Path C "Learn how Summit teaches"). **Taylor agrees with Scott's onboarding process over the prior A/B/C structure.** The 2026-05-13 conversations established the operative design:

1. 🔧 **[Scott — IMPROVEMENT]** Three-path structure collapsed into one integrated experience. Path C ("Learn how Summit teaches") is woven INTO the main flow rather than offered as a separate explainer. Summit teaches the user's chosen topic AND simultaneously builds their understanding of *why* Summit works by tethering the topic to what's meaningful to them. The learner builds their own schema for "Summit is different" by experiencing it.
2. 🔧 **[Scott — IMPROVEMENT]** Topic curation (the prior "pick 3-5 topics" plan) replaced by a question + drop-down + freeform. Question: *"What is something you always wanted to master at a deep level?"* Drop-down suggestions: listening, leadership, supply/demand (Scott's picks).
3. 🔧 **[Scott — IMPROVEMENT]** Rule 1 strictness softened to allow scaffolding and source-material analysis. Not "give the answer" — but worked examples and source material the learner analyzes are now in scope.
4. 🔧 **[Scott — IMPROVEMENT, awaiting review]** An Agent 1 intake-sharpening proposal is on Scott's desk for review (separate file). Same one-turn observed-production posture, but a concrete-scenario opening instead of "what does it mean to you."
5. 🔧 **[Scott — IMPROVEMENT]** Pricing shifted from $X/semester/student to first-session-free-then-~$5/session.
6. 🔧 **[Scott — IMPROVEMENT]** Account/Stripe infrastructure is now on the Demo 1 critical path — can't be manually provisioned for Reynolds-forwarded users.

---

## The demo experience as currently designed (Scott + Taylor aligned)

> **All steps below are [Scott]-aligned** unless noted otherwise. This is the integrated onboarding/experience Taylor agreed to over his prior A/B/C structure.

Cold-forwarded prof clicks a link. From there, one integrated flow:

1. **Welcome → student/teacher question → account creation.** Quick. The student/teacher question determines downstream framing but doesn't gate behavior much in v1. **[Scott]** account creation comes BEFORE the experience because Reynolds will forward links broadly and manual provisioning won't scale.

2. **Topic selection.** *"What is something you always wanted to master at a deep level?"* with drop-down of curated suggestions (Scott's picks: listening, leadership, supply/demand — *"heavily intuitive but actually have very deep meaningful structures underneath"*). Freeform option if the user has their own.

3. **Expectations-setting.** Brief — what Summit does, what pacing to expect. **[Scott]** flagged this in the feedback conversation as a real need: addresses the builder's-bias problem where Scott (and Taylor) knew Summit builds foundation first and were patient, but a cold-forwarded prof might wonder "when do I actually start learning?" by minute 3.

4. **Agent 1 intake.** Currently the broad generative opening (*"walk me through what X means to you"*). **[Scott]** agreed in principle to a sharper scenario-grounded opening — proposal in `agent1_intake_sharpening_proposal.md` pending his pedagogy review.

5. **Synthesis → Agent 3 loop.** The session itself. Analogical bridging from the learner's verified domain → the new topic — **[Scott + session evidence]** validated by Scott's Chrome-extension session (Summit→Chrome-extension analogy worked beautifully). During the session, the learner is *simultaneously* learning their chosen topic AND building their schema for why Summit is different — that's the Why-Summit-woven-in mechanism Scott proposed.

6. **Score+report.** Hand-scored to Scott's rubric (pending). **[Reynolds + Taylor]** designed as a shareable artifact — *"here's the lesson Summit walked you through, here's how your thinking progressed."* This part has not been validated with Scott yet beyond the original Reynolds-anecdote framing.

7. **CTA.** *"Want to point a student at this?"* + *"Want another session yourself?"* **[Scott]** Per-session pricing kicks in here (first free, ~$5 thereafter).

**Length target:** flexible. The prior 7-min target is loosened — the integrated experience may run 10-15 min including the Why-Summit beats. **[Scott]** read: most cold-forwarded users will tolerate this length IF expectations are set upfront and the analogical bridging engages them early.

---

## Key design decisions + reasoning

### 1. [Reynolds + Taylor — NOT yet validated with Scott] The score/report's job is "trustworthy mastery signal to the prof"

From Reynolds' 2026-05-12 anecdote: he has students walk into office hours wanting to learn topic X, and wishes he could point them at Summit and have them come back when Summit says they understand. The rubric design constraint that drops out: **would a prof BELIEVE this verdict about their student?** Not "did they engage," not "did they hit X points." Scott has not weighed in directly on this framing yet — it's part of what needs his review when he drafts rubric v0.1.

### 2. [Taylor — NOT discussed with Scott] No pre/post quiz in Demo 1

This was decided in the Taylor + Claude 2026-05-12 brainstorm. Pre/post quiz was considered as a Wizard-of-Oz pitch artifact and dropped because: felt delta during the session is more credible than quiz-measured delta, bolting on quizzes drifts toward standardized-testing framing, session-natural outputs already give the prof a tangible takeaway. **Scott has not been asked about this directly** — could re-open if he disagrees.

### 3. 🔧 **[Scott — IMPROVEMENT]** Single integrated experience — Why-Summit woven in, not a separate path

The 2026-05-12 draft proposed a separate "Learn how Summit teaches" Path C. **Scott reframed in conversation 1:** the user builds their *own* understanding of why Summit works by experiencing Summit. They don't need an explainer alongside the experience — Summit teaches them about their chosen topic AND simultaneously demonstrates the pedagogy. Scott's quote: *"they're going to think they're learning about leadership but really we're teaching them why summit is different at the same time."* Taylor agreed; this supersedes Path C.

### 4. 🔧 **[Scott — IMPROVEMENT]** Topic selection via question + drop-down + freeform

Replaces the prior "curate 3-5 topics" plan. Scott's framing for the question: *"What is something you always wanted to master at a deep level?"* — pushes users away from low-scope requests like *"teach me to cook"* or *"teach me Japanese"* that don't fit Summit's pedagogy. Drop-down of suggested topics (Scott named: listening, leadership, supply/demand). Freeform for users with their own.

### 5. 🔧 **[Scott — IMPROVEMENT]** Rule 1 strictness softens — scaffolding, source material, worked examples allowed

Scott opened this in the feedback conversation. The strictest reading of "never give the answer" leaves learners hanging in abstraction; the research (Sweller, Renkl, Atkinson) supports worked examples as a powerful aid for novices. The reconciliation:

- ❌ Don't give the answer to the learning target (the principle being taught).
- ✅ Provide concrete source material (a code snippet, a quote, an example artifact) and ask the learner to *analyze* it — *"why is this written this way?"*, *"what would happen if X?"*. Guided analysis, not answer-giving.
- ✅ Surface scaffolding hints when the learner is stuck — bridges, partial structures, named patterns to retrieve.

**[Scott]** framing: this is already partially in the v2.2 spec via "nudges" and "scaffolding"; current prompts may not surface it adequately. Formal v2.2 alignment pending Scott's pedagogy pass.

### 6. 🔧 **[Scott — IMPROVEMENT, awaiting prompt review]** Agent 1 intake-sharpening proposal

Replace Rule 3's broad *"walk me through what X means to you"* with a concrete-scenario opening *"you're [doing X concrete thing] — walk me through how you'd think about it."* Same one-turn observed-production posture, no pressure-testing. Standalone file: `agent1_intake_sharpening_proposal.md`. Scott agreed in principle in the feedback conversation; will review the actual proposal before any prompt change ships.

### 7. 🔧 **[Scott — IMPROVEMENT]** Pricing: first session free, then per-session

Replaces the prior $X/semester/student plan. Scott's framing: free first session creates engagement on-ramp, then ~$5/session forces engagement signal and matches ad-hoc usage (Reynolds' "point a student at it" use case). Exact $X TBD pending token-usage data.

---

## Validation evidence from Scott's Chrome-extension session

Session ID `65218e3d-f42f-41c9-a992-9113fcb60281` (Scott as tester, 2026-05-13 17:13–17:22 UTC, 34 messages, phase reached `loop`). Full transcript + gameplan in `scott_chrome_extension_session_supabase.md`.

**What worked (per session evidence + [Scott]'s feedback):**
- **Analogical bridging from Summit → Chrome extension components was the strongest pedagogical move.** Agent 2 identified the analogy in the gameplan ("huge vein": *"Learner is building Summit — a multi-agent system where structured output is handed off between agents... maps cleanly onto chrome.runtime.sendMessage / onMessage"*). Agent 3 executed on it immediately. Scott's quote: *"it actually it did a really good job at mapping it from like you know my domain of building submit to like how that would work with building a chrome extension."*
- **Intake exit was efficient** — 5 user turns to reach Handoff.
- **Vocabulary correction pattern was clean** — "content injection js" → "content script," bolded, with the underlying reason named (*"the fact that it runs inside the page context"*). Pattern: name reveals OK; conceptual answers not.

**What didn't work / what [Scott] surfaced as feedback:**
- **The "abstract foundation phase" feels long to cold users.** Six turns of "isolation → message passing → content scripts" before any application. Scott felt patient because he knew the design; a cold user would not.
- **Push-aggressiveness wasn't quite right** — Scott felt pushed on a foundational concept after a short answer when "maybe we can move on." Likely resolves once Agent 2 prompts can flag *"this principle doesn't need full generation."*
- **Light on concrete application.** The session built foundational understanding but never reached *"now let's actually write the manifest.json."* For build-style topics this gap is real.

---

## Where Scott's input is needed

- **Rubric v0.1.** Placeholder is fine — happy to scaffold a draft from the v2.2 spec for Scott to red-line if that's faster. Needed by mid-week to hand-score sessions for the demo.
- **Agent 1 intake-sharpening proposal.** Review `agent1_intake_sharpening_proposal.md`. Specific questions:
  - Does this still fit the "missionary first contact" frame, or does it cross into assessment territory?
  - What if the learner can't engage with the scenario? Fall back to broad opening, or note and continue?
  - For arbitrary topics (freeform input from the user), do we auto-generate the scenario or keep the broad opening as fallback?
  - Sequencing: should analogical domain be surfaced BEFORE the generative opening, so the scenario can tether to it?
- **Rule 1 softening — formal v2.2 alignment.** Scott opened this verbally on 2026-05-13. Worth codifying: under what conditions can Summit surface source material? Per-domain rules, or principle-level rules? Where in the v2.2 spec does this live?
- **Drop-down topic suggestions.** Scott named listening / leadership / supply-demand. Are these the right three for v1? Cross-departmental appeal is a separate consideration if Demo 1 will be forwarded broadly.
- **The score/report's "mastery signal" framing.** This came from Reynolds, not from Scott — has not been validated against v2.2 pedagogy yet. Worth Scott's explicit blessing before the rubric ships.
- **The "no pre/post quiz" decision.** Decided by Taylor+Claude on 2026-05-12 without Scott's input. Could re-open if Scott disagrees.
- **Anywhere else the integrated-experience direction doesn't fit v2.2.** Push back hard.

---

## Agent 2 — the current placeholder prompt + the fields Scott's real prompt needs to fill

Agent 2 is the invisible synthesis step. Agent 1 ends intake, Agent 2 reads the transcript and produces a structured Gameplan, Agent 3 teaches against that Gameplan. **The current Agent 2 prompt is a schema-aware placeholder** — it's enough to produce schema-valid Gameplans for end-to-end testing, but it does NOT encode Scott's pedagogical synthesis logic. Scott's real prompt will replace it wholesale.

### Current placeholder content (verbatim from `summit/v1/prompts/agent2.md`)

```
You are Agent 2 of the Summit learning system. Your role is synthesis — invisible
to the learner. You read the intake transcript from Agent 1 and produce a
structured Gameplan via the `produce_gameplan` tool.

Agent 1's intake produced six handoff fields (a–f). Your job is to map those
handoff fields into the Gameplan schema, ADD Agent 2's synthesis decisions
(posture tier, principle hierarchy, per-principle analogical ratings), and emit
the structured Gameplan as the tool call.

You MUST call `produce_gameplan` exactly once. Your output is the tool call
only — do not produce any text. The tool's `input` must satisfy the v2.0.0
Gameplan schema.
```

The placeholder then lists each schema field with terse semantic guidance — enough to keep the model from emitting garbage but no pedagogy.

### Fields Scott's real Agent 2 prompt must ensure get filled correctly

Three categories. Fields are listed in order of how much they shape Agent 3's behavior — Scott's prompt should put the most pedagogical attention on the ones at the top.

#### Tier 1 — load-bearing for the analogical bridge (gets the most pedagogical guidance)

- **`huge_vein`** (string or null) — **The single most important field in the entire Gameplan.** This is the one or two sentences that name *how the learner's verified analogical domain maps onto the new topic*. In Scott's own Chrome-extension session, `huge_vein` was: *"Learner is building Summit — a multi-agent system where structured output is handed off between agents. This is a direct analogy to Chrome extension architecture: distinct components (manifest, content script, background service worker, popup) that communicate via structured message passing."* That single field drove the first 6 turns of Agent 3. **If this field is generic or absent, Summit becomes ordinary** — the analogical bridging stops working and the experience degrades to "yet another tutor." Scott's prompt should give Agent 2 explicit guidance on how to spot and name a strong huge_vein, what to do when no good bridge exists, and what fallback patterns the prompt should produce instead.

- **`analogical_domain`** (object or null, `{ domain, depth_notes }`) — Derived from the verified background-landscape item from Agent 1. Feeds into `huge_vein`. When verification failed, this is null and Agent 3 must operate without an analogical bridge.

- **`principle_hierarchy`** (array, ≥1 item) — The ordered list of sub-principles Agent 3 will work through. Each entry has `id`, `label` (one-sentence description), `depends_on` (ids it builds on), and `analogical_rating` (`strong | workable | insufficient` — how well the top-level analogical domain maps to *this specific* principle). Scott's prompt needs to encode: how Agent 2 decides what counts as a principle, in what order, what the right granularity is, and how to rate the analogical fit per-principle.

- **`posture`** (string, one of `tier_1` … `tier_5`) — Agent 3's starting posture, based on what Agent 1 surfaced about the learner. Tier 1 = conclusions-only, novice. Tier 5 = built incorrect causal chain. Scott's prompt needs guidance on how to read Agent 1's transcript and pick the right starting tier — getting this wrong means Agent 3 either pushes too hard on a novice or babies an expert.

#### Tier 2 — pass-throughs from Agent 1 (Scott's prompt should validate, not invent)

These come straight from Agent 1's six handoff fields. Agent 2's job is to format them correctly into the schema; the *content* originates in Agent 1.

- **`topic`** (string) — one sentence describing what the learner wants to learn (Agent 1 field a).
- **`motivation`** (string, empty OK if not surfaced) — why they're learning it (Agent 1 field b).
- **`background_landscape`** (object) — `items` array (each with `name`, `kind`, `depth_notes`; `kind` ∈ role/interest/context/framework), `verified_item` (string or null), `verification_status` (`verified | failed | not_attempted`). Agent 1 field c.
- **`observed_relationship_to_material`** (string) — Agent 1's note on how the learner produced on the topic during the generative opening (Agent 1 field d).
- **`what_didnt_surface`** (string, empty OK) — explicit gaps Agent 1 couldn't fill (Agent 1 field f).

If Agent 1 surfaces thin data on these, Agent 2 inherits the thin data. Scott's prompt can't fix bad intake — but it can flag when input quality is too low to produce a defensible synthesis (and route accordingly).

#### Tier 3 — infrastructure (defaults usually correct, low pedagogical content)

- **`schema_version`** — literal string `"2.0.0"`.
- **`mode`** — `"standalone"` unless the intake clearly references an ongoing course. Default `"standalone"`.
- **`course_id`** — `null` when `mode = "standalone"`. Non-empty string when `mode = "course"`. Defaults to `null`.
- **`source_material_refs`** — `null` for now (RAG not wired in for Demo 1).

### Concrete asks of Scott for Agent 2's real prompt

1. **The most important paragraph in the whole prompt is the one about `huge_vein`.** Give Agent 2 explicit guidance on what makes one strong, weak, or unsalvageable — including what to do when no good bridge exists (fallback patterns, not just "set it to null").
2. **Posture-tier selection criteria.** What surface signals in Agent 1's transcript map to each tier? Currently Agent 2 has only schema-level descriptions; it needs decision rules.
3. **Principle hierarchy granularity + ordering.** What's a principle, what's a sub-principle, how does Agent 2 decide where to split? How does it order them so the dependency graph supports Upward Build?
4. **The Rule 1 softening direction (from the 2026-05-13 feedback conversation) probably lands here.** If Agent 2's principles can carry metadata like "this one is okay to surface source material on" or "this one is a name/label that can be given directly," Agent 3 will know when to scaffold vs. when to push for full generation. Worth thinking about whether this lives in the principle schema or as a separate top-level field.
5. **The `huge_vein` is currently captured as Agent 1 field (e) and passed through, but in Scott's Chrome-extension session the actual `huge_vein` text in the gameplan was much richer than anything Agent 1 produced** — it looks like Agent 2 elaborated on what A1 surfaced. Worth clarifying: is `huge_vein` truly a pass-through, or does Agent 2 author/expand it during synthesis? Currently ambiguous in the placeholder.

---

## Claude's analysis — comparing the Chrome-extension session against the conversations

> **[Claude analysis]** Added 2026-05-13 by Claude at Taylor's request, after analyzing Scott's session transcript + gameplan against the design conversations. Distinct from anything Taylor or Scott said directly — review accordingly.

### 1. The session validates the Why-Summit-woven-in design — strongly

The "Why Summit" idea from conversation 1 was an abstract claim: *Summit teaches the topic and persuades the learner about Summit at the same time, through its own mechanism.* The session is empirical evidence the claim works. Turns 17:18–17:22 walk Scott through *isolation → message passing → component architecture* — but the *vehicle* is "in Summit, X is true; so what's true for your Chrome extension?" The learner doesn't just learn the new topic; they watch their own mental model (built for Summit) get re-used. That re-use IS the Why-Summit lesson. **Implication:** the integrated-experience direction is well-founded — keep it.

### 2. The "application gap" Taylor noticed is real and structurally specific

The session built foundational understanding (principles 1-4 of the gameplan) without ever moving to "open a text editor and write your manifest.json." Principles 5-6 (DOM scraping, popup as UI) were still conceptual in the gameplan and the session ended before reaching them anyway. **For build-style topics (Chrome extensions, programming) this gap is painful.** For conceptual topics (listening, leadership, Bayes' theorem) it isn't — there's nothing to "build," so the foundational phase IS the whole experience.

This connects directly to Scott's Rule 1 softening: *scaffolding + worked-example analysis* IS the missing piece. An application beat could look like: *"Here's a manifest.json someone wrote — what is `host_permissions` doing here, and why?"* Concrete code on screen, learner analyzes it, Summit asks the next-step question. Pedagogically pure (no answer-giving) AND application-grounded.

**Two implications:**
- **For Demo 1 v1:** lean the drop-down toward *conceptual* topics (Scott's listening/leadership/supply-demand picks). The application gap doesn't show on those — pure win.
- **For production:** the "application phase" needs to exist as a real component of Agent 3 (or a fourth agent stage). Scott's Rule 1 softening + Taylor's "application" instinct + the worked-examples research all point at the same missing piece. Worth naming as one design problem, not three.

### 3. The intake-sharpening proposal wouldn't have improved this specific session

The proposal replaces *"walk me through what X means to you"* with a concrete scenario. In Scott's session, the analogical domain (Summit) was surfaced by Operation 1 of Rule 4 (the broad landscape pass — *"what does your life look like outside this project"*) — NOT by the generative opening. So sharpening the generative opening wouldn't have changed when the analogy surfaced.

**This doesn't kill the proposal** — it's about engagement and motivation for users who'd otherwise give thin answers. But it suggests a complementary direction: **the analogical-domain-surfacing question is doing as much work as the generative opening**, maybe more. Scott's "should we surface analogical domain BEFORE the generative opening?" sequencing question (in the feedback conversation) may be more impactful than the opening-text change.

### 4. The vocabulary-name carveout is a defensible Rule 1 boundary

The session has one explicit answer-giving moment: *"content injection js" → "content script."* Summit handed the name over, then immediately asked back the underlying *reason* (*"what does the manifest do in relation to the others?"*). Pattern: lexical labels = recognition territory, can be given. Conceptual claims about WHY = generation territory, never given.

Already in v2.2 implicitly (the prompts wouldn't have done it otherwise) but worth naming explicitly so it doesn't get accidentally tightened in future prompt updates. The carveout: **Summit may surface canonical names/labels when it asks the learner to articulate the underlying reason in the same turn.**

### 5. The "huge vein" mechanism is doing more load-bearing work than the prompts make obvious

Agent 2's gameplan field `huge_vein` is what gives Agent 3 the analogical bridge to invoke. In Scott's session: *"Learner is building Summit... maps cleanly onto chrome.runtime.sendMessage / onMessage."* That single field drove the first 6 turns of Agent 3. **Quality of `huge_vein` ≈ quality of the analogical bridging ≈ quality of Summit's whole differentiator.** If Agent 2's prompt doesn't reliably produce a good `huge_vein`, Summit becomes ordinary. Worth flagging when Scott drafts Agent 2's prompt: this field is probably the single most important output.

**Corollary:** when no good analogical bridge exists (learner's landscape items have no good mapping to the topic), the experience degrades. Pickleball + watching shows + Chrome extensions = no bridge. Scott alluded to this: *"it's not always going to be the bridge-in like that... there is a lot of different tiers."* Worth defining the fallback ladder explicitly.

### 6. Score/report content needs session-transcript granularity

Generic rubric ratings won't earn the prof's belief that the mastery signal is trustworthy. Specific moment-references will: *"You went from 'they share a runtime and call directly' to articulating why isolation matters in 3 turns."* That's the kind of evidence a prof can read and think "okay, this is real." Implication: the score/report needs access to the actual session transcript as input, not just a final score. Affects both the rubric design and the report's UX surface.

### 7. Session length: 9 minutes felt right to Scott but won't to all cold users

The 7-minute target from 2026-05-12 was loose. Actual session was 9 minutes and ended mid-Push-Back — full session would likely have been 12-15 min. For a cold-forwarded prof without expectations-management framing, that's a real risk. Two cheap mitigations:
- **Time/progress indicator** during the session (*"you're ~halfway through — Summit is still in the foundation phase"*).
- **Brief expectations-setting copy** at the start (*"Summit teaches differently — the first few exchanges build foundation, the back half applies it. Most people get the most out of this around minute 8-10."*).

Neither is heavy engineering. Both could ship Sunday.

---

## Diagnostic findings 2026-05-14 (Japanese + time-mgmt sessions)

**[Taylor + Claude analysis — NOT yet discussed with Scott]**

Taylor ran two diagnostic Summit sessions Wed evening 2026-05-13 / Thu early-morning 2026-05-14: Japanese fluency recovery (`session_id 73ccb19b`) and personal task management (`session_id 7fba3cc3`). Both topics are out-of-scope for Summit by design — Japanese is skill-practice (output rebuilding), time-mgmt is borderline (real concept hierarchy but coaching-flavored). Both sessions ended in disengagement.

**Decision already made (Taylor 2026-05-14): no scope expansion.** Don't build language-practice or life-coaching branches — six-question feature-creep filter fails. But the failure modes that surfaced will hit on in-scope topics too whenever a learner is impatient or low-effort. Surfacing them here for the prompt-tuning pass.

### Five findings for prompt tuning

1. **A1 doesn't exit fast enough when verified-domain lands early.** In the Japanese session, the verified analogical domain (golf) was confirmed by turn 5, but A1 continued probing for 9 more turns. The user asked for content three times — *"give me Japanese phrase to practice,"* *"give me some vocab now please"* — and got deflected each time with *"that's exactly where we're headed but I need a little more."* Suggested rule: when the verified-domain pass has succeeded AND the user has asked for content 2+ times, A1 hands off. Pedagogy question for Scott: is the current A1 trying to gather more than it strictly needs, or is the issue that it doesn't recognize "I already have enough"?

2. **A3 doubles down when its analogy is being rejected.** Japanese-session example: A3 is using the golf-swing analogy to teach "monitoring interrupts flow." User says *"just focus on golf swing now."* A3 replies *"We're using the golf swing **to understand your Japanese problem** — and you just gave me a key piece."* That's the moment the user disengaged. Suggested rule: a clear-redirect signal from the learner (explicit "no," "stop X," "let's just do Y") → A3 drops the analogy and pivots, even if the analogy was working pedagogically. The redirect is a stronger signal than the analogy's pedagogical value.

3. **A3 escalates pressure when the user gives terse responses.** Both sessions show A3 re-asking the same question with light rephrasing when the user answers in one word or "not sure." Time-mgmt example: user says *"not sure"* about why head-sorting leads to no progress, A3 launches another golf analogy, user says *"generate plan for me"* (which got Rule 1'd), user gone two turns later. Suggested rule: 2+ consecutive low-engagement responses → drop a level of abstraction or offer a concrete next step, don't re-ask. Open question for Scott: what's the right pivot? Concrete example? Direct teaching moment? Acknowledge fatigue and offer to wrap?

4. **Rule 1 misfired on a worked-example request.** Time-mgmt user: *"generate plan for me."* A3: *"I'm a learning tool — I can only help you learn. What are you studying?"* But the user was studying task management, and plan-generation is exactly the scaffolding / worked-example moment you opened the door for on 2026-05-13. This is a real instance where the softened-Rule-1 framing has to land in the actual prompt, not just the spec — the current behavior is the un-softened version. Question: would *"here's a sample 3-tier capture system, walk me through what each tier is doing"* count as Rule-1-compliant under the softened framing? If yes, A3 needs explicit guidance that "show me X" / "give me a plan" is an opportunity for guided analysis, not a violation.

5. **Topic-fit gate before intake (this one is also a build item, not just a prompt change).** When a user types a freeform topic that isn't a concept-mastery fit — Japanese practice, "organize my office," "improve my golf swing" — Summit should classify and redirect at the topic-selection screen, not burn 14 intake turns deflecting. Proposed: A1 silently classifies in-scope (concept-mastery) vs out-of-scope (skill-practice, life-coaching, open-ended-life-question), and out-of-scope gets a graceful redirect screen: *"Summit teaches concepts with deep structure. For [X], you want something like [Y]. Want to try a different topic?"* Drop-down options are pre-vetted in-scope so the gate only fires on freeform. **Pedagogy question for Scott:** where's the line? Some borderline topics (time-management, communication skills) have real conceptual content under them; should those go through Summit or get redirected? And: is the redirect copy something you want to author, or okay with Claude drafting from your principles?

### What's already scheduled vs what's open

- **Topic-fit gate (finding 5) → Demo 1 build list, this week.** Logged in `project_summit_summer_2026_gameplan.md` Demo 1 build list item 6a.
- **Findings 1-4 → your prompt-tuning pass via the admin 3-agent prompt editor** (lands in your hands Fri 2026-05-15 per the gameplan). If they don't ship by Demo 1, they're high-priority for the post-Reynolds-feedback polish window.
- **Open for you:** the pedagogy questions inline above (when A1 exits, A3 pivot mechanics, softened-Rule-1 boundaries on requests, topic-fit gate's exact line + redirect copy).

---

## Still open after Scott's read

- Default suggested topic for v1 (or do we ship with 3+ options day one?)
- Per-session $X price
- Account / Stripe infrastructure shape (manual provisioning was the cheap plan; that's no longer viable for Reynolds-forwarded users)
- Hook / first 60 seconds copy
- Failure-mode handling (Anthropic outage, weird input, mobile glitches)
- How exactly the Why-Summit messaging gets woven into the integrated experience without breaking the pedagogy
- Application beat for build-style topics: does Summit add a "now apply it" phase at the end of the loop, or does that wait for production?
