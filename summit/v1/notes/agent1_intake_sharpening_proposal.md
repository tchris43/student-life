# Agent 1 intake-sharpening — proposal to send Scott

> Drafted by Claude from the 2026-05-13 conversations + the Chrome-extension session feedback. Standalone file so Taylor can forward to Scott easily. Subject to Scott's pedagogy review before any prompt change ships.

---

## The change being proposed

In `agent1.md` Rule 3 (Probe Mode), the **generative opening** currently reads:

> "Before we go anywhere, walk me through what [topic] means to you — wherever you are with it."

Proposal: keep the same purpose (broad observed-production, no pressure testing), but reframe the opening as a **concrete scenario** rather than an abstract "what does it mean to you" prompt. Same single turn, same scope-finding posture, same hands-off "note and move forward."

**Template shape:**

> "You're [doing X concrete thing] — [specific situation that grounds it]. Walk me through how you'd think about it. Wherever you are with this, just tell me what you'd consider."

**Worked examples:**

| Topic | Current opening | Proposed sharper opening |
|---|---|---|
| Build a Chrome extension | *Walk me through what building a Chrome extension means to you* | *You're building a Chrome extension that scrapes Canvas assignment due dates. Walk me through how you'd think about doing that — whatever steps or pieces come to mind, wherever you are with it.* |
| Bayes' theorem | *Walk me through what Bayes' theorem means to you* | *Imagine a friend just got a positive COVID test. Walk me through how you'd think about whether they're actually positive.* |
| Leadership | *Walk me through what leadership means to you* | *You're put in charge of a team that just missed a big deadline and morale is low. Walk me through what you'd think about doing first.* |

## What stays the same

- **One turn**, then move on. Don't loop on this. Agent 1 is not Agent 3.
- **No pressure testing.** If the learner gives a thin answer, the agent notes it and hands forward. The "follow-up if background surfaces" rule (current Rule 3 lines 112-114) still applies — if real depth surfaces, take 2-3 turns of genuine exchange, but never as drilling.
- **Posture stays missionary-first-contact.** Warm, curious, hands-off. *"I'll keep that in mind"* — never *"that's wrong, think again."* Scott's framing from the 2026-05-13 conversation: *"we're an idiot but I'm not going to tell you right now."*
- **Same six handoff fields populated.** Topic, motivation, background landscape (with verified item), observed relationship, huge vein, what didn't surface.

## Why the change

### Pedagogy: research-backed

- **Concrete > abstract for novices.** Sweller's cognitive load theory: novices benefit from concrete material with low extraneous cognitive load. An abstract "what does X mean to you" prompt forces the learner to generate both *the scenario context* AND *their thinking* simultaneously. A concrete scenario hands them the context for free, freeing working memory to produce real reasoning.
- **Worked-example framing (Sweller, Renkl, Atkinson).** Studying or working through a concrete example outperforms abstract problem-solving from scratch for novice learners. The sharpened opening isn't a *worked* example (Summit doesn't solve it for them), but it's a *grounded* example — the learner reasons about an actual situation, not a definition.
- **Familiarity reduces extraneous load.** Scott's framing 2026-05-13: *"making as familiar as possible to the user is beneficial."* A specific scenario tied to something tangible (Canvas, a friend's test result, a team you're leading) lands in the learner's existing schema. An abstract "what does it mean" prompt has no schema to attach to.

### UX / engagement

- **The abstract version invites skipping.** Scott's quote: *"if it says 'what does it mean to you to do this' I might just be tempted to like not even tell everything I know because I just want to get past that question."* Real failure mode — observed by Scott when he ran sessions where he had more depth than the agent gave him credit for.
- **The sharper version invites engagement.** Scott: *"if it gives you more something that's more concrete like what would you do to accomplish this goal like this scenario then I would be a little bit more motivated to actually think through that cuz it's just more engaging."*
- **It surfaces real thinking faster.** A concrete scenario produces real reasoning in 1-2 turns; abstract prompts often need several follow-ups against vague answers before the agent has data to hand forward.

### Failure mode the change addresses

Observed in Scott's 2026-05-11 Isaiah session (per `summit/v1/notes/session_feedback_2026-05-06.md` and Scott's 2026-05-13 reference): *"I know a lot more about Isaiah than it was getting kind of give me credit for."* Same root cause — broad opening produces broad answer, agent reads it as thin, posture defaults to "they have no idea." The sharper opening gives the learner something specific to engage with, reducing this misread.

## What this change does NOT do

- **Does not pressure-test.** The agent still doesn't probe correctness. It listens.
- **Does not replace background surfacing.** Rule 4 (broad landscape pass + depth verification) is unchanged. The generative opening sits between Priming and Background Surfacing — Operation 2, same as today.
- **Does not require auto-generated scenarios for arbitrary topics.** For Demo 1 Path A's curated topic, the scenario is hand-authored. Production version (any topic) would either auto-generate the scenario from intake context or fall back to the current broad opening.
- **Does not change Agent 1's six handoff fields.** Same contract with Agent 2.
- **Does not absorb Scott's "Bridge-In" idea into Agent 1.** Bridge-In (Agent 3 opens with a scenario built on the learner's analogical domain) stays in Agent 3 — that's where the analogical domain has been verified and the gameplan exists to ground the scenario. Agent 1's change is upstream: a sharper generative opening that surfaces the analogical domain *faster* so Agent 2 has more to work with.

## Where Scott's read is needed

1. **Does this still fit the "missionary first contact" frame?** A concrete scenario can feel more pointed than an open invitation. Where's the line between "concrete + warm" and "starting to feel like an assessment"?
2. **What happens if the learner can't engage with the scenario?** (E.g. Bayes example: "I have no idea what COVID testing has to do with probability.") Does the agent fall back to the broad version, name the gap, or just note it and continue? Probably "note and continue per current Rule 3" — but worth confirming.
3. **For arbitrary topics in Path B (bring-your-own), the scenario has to be auto-generated.** Does Agent 1 have the context to generate a good scenario from one user message naming the topic? Or does this stay Demo-1-curated for v1 and we live with the broad opening for arbitrary topics?
4. **Sequencing question Scott raised:** should the analogical domain be surfaced *before* the generative opening (so the scenario can reference it), or kept where it is (after, so it doesn't bias the opening)? Currently Operation 1 of Rule 4 (broad landscape pass) runs before Priming, and verification runs after the generative opening. Scott's instinct in the 2026-05-13 conversation was that surfacing the analogical domain early gives the agent more to tether to. Worth a separate decision.

## Proposed implementation order

1. Scott reviews this proposal and confirms direction (this file).
2. For Path A's curated topic only (whichever topic gets locked), hand-craft the sharpened opening. Ship for Demo 1.
3. After Demo 1 validation, decide whether to generalize: auto-generated scenarios, fallback rules for thin learner engagement, and whether the analogical-domain-first sequencing change is worth making.
