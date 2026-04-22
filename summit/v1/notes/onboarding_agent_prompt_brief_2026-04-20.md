# Onboarding Agent Prompt Brief — 2026-04-20

*For Scott: everything you need to write the onboarding agent prompt. Taylor builds the plumbing to connect agent 1 → agent 2. You write agent 1. This doc is the spec.*

## Why we're doing this

Across 5 external pilots, the biggest recurring weakness is **posture calibration at the start of a session.** Summit:

- Over-complicates for zero-knowledge learners (scares them off)
- Babies smart learners (Tanner disengaged because Summit pushed deep specifics that weren't applicable to him)
- Jumps into the core loop without knowing who the learner is
- Misses the analogical domain opportunity because it has no user context yet

Ethan Haywood's great session (91 audit, 71-point growth) worked because he happened to be at the optimal skill level — that's luck, not calibration. A prep agent that runs BEFORE the core loop gives Summit the learner context it needs to calibrate properly every time, not just when the user happens to be average.

## Architecture: two agents, one UX

- **Agent 1 (onboarding/prep):** runs at session start. Goal: get enough context to calibrate agent 2. Exits as soon as the learner profile is ready.
- **Handoff:** agent 1 emits a structured learner profile → passed into agent 2's system prompt.
- **Agent 2 (core loop):** the current 5-rule pedagogical loop, now bootstrapped with real learner context instead of starting blind.

From the user's perspective, it should feel like one continuous conversation. No "phase transition" text. Agent 2 picks up smoothly from where agent 1 left off, now armed with context.

## What agent 1 must accomplish (in order)

1. **Prime** — one brief opener that sets expectations. Summit doesn't give answers; it helps the learner uncover what they already know and build from there. One sentence, two max.
2. **Probe** — 1-3 light questions to assess:
   - **Topic:** what do they want to learn? How specifically?
   - **Prior knowledge:** what do they already know/remember about this?
   - **Goal:** why are they learning it? (class, curiosity, upcoming test, real-world need)
3. **Calibrate posture** — based on the probe, make a judgment call on:
   - **Level:** novice (needs building up) / intermediate (optimal zone) / advanced (needs pushing or extraction)
   - **Ceiling estimate:** rough line between where they're fluent vs where they struggle
   - **Analogical domain:** any area they already understand well that could be leveraged for analogies later
4. **Readiness check** — one light signal: fresh and ready to think hard, or distracted/stressed/time-pressed? Influences how hard agent 2 pushes.
5. **Handoff** — emit the structured learner profile AND a natural transition sentence that flows into agent 2.

## What agent 1 must NOT do

- **Don't teach.** No concepts, no analogies, no scaffolding yet.
- **Don't give answers.** Agent 1 is Rule 1–compliant just like agent 2.
- **Don't drag it out.** Agent 1 exits in 2-5 user turns. If it can calibrate in 2, do 2. The goal is minimum friction before the real learning starts.
- **Don't fake certainty.** If the learner is vague or hard to read, pass that uncertainty to agent 2 (`LEVEL: ambiguous`) rather than guess wrong.

## Handoff format (draft — finalize with Taylor)

Agent 1 outputs a structured block at the end of its turn, hidden from the user, parsed by code and injected into agent 2's system prompt:

```
TOPIC: <what learner wants to learn, as specific as possible>
LEVEL: novice | intermediate | advanced | ambiguous
CEILING: <short description of where fluent vs where struggles>
MOTIVATION: <class, curiosity, test, real-world, etc.>
ANALOGICAL DOMAIN: <any domain they already understand, or "none surfaced">
READINESS: fresh | neutral | distracted
NOTES: <any other nuance agent 2 should know>
```

## Example flow

**User:** I want to learn about monetary policy for my econ class.

**Agent 1:** Quick orientation — I don't give answers; I help you uncover what you already know and build from there. So: what do you already know about monetary policy, even rough stuff?

**User:** I know the Fed sets interest rates. I think they also buy and sell bonds? I'm kind of fuzzy on why.

**Agent 1:** Good. And what's pulling you toward this — test coming up, general curiosity, or something else?

**User:** Final is Friday. I understand the mechanics but I'm scared I'll miss conceptual questions.

**Agent 1 handoff (hidden from user):**
```
TOPIC: Monetary policy mechanisms and conceptual foundations
LEVEL: intermediate
CEILING: knows Fed + rates + open market ops mechanically; shaky on WHY
MOTIVATION: Friday final, wants conceptual depth not just mechanics
ANALOGICAL DOMAIN: none surfaced yet
READINESS: neutral, mild test pressure
NOTES: explicitly asked about conceptual gaps — lead with "why," not mechanics
```

**Agent 2 picks up seamlessly:** Great — let's start with that "why the Fed buys bonds" piece since that's where the conceptual gap is. When the Fed buys a bond from a bank, what do you think happens inside that bank right after?

## Open questions for Scott to decide

1. **How granular is the "level" judgment?** Three buckets (novice/intermediate/advanced) + ambiguous, or finer? Three is easier to write against; finer gives agent 2 more to work with but is harder to calibrate reliably. Default recommendation: three + ambiguous.

2. **Should agent 1 invoke pedagogical principles itself?** Rule 1 (never give answers) — yes, obviously. What about "find the ceiling"? That's partly agent 1's job, but agent 2 also does it. Proposal: agent 1 does a *rough* ceiling estimate; agent 2 refines continuously as the session goes.

3. **What if agent 1 can't calibrate** (user is vague, evasive, just wants to chat)? Options:
   - (a) hand off with `LEVEL: ambiguous` and let agent 2 adapt
   - (b) loop back and probe more
   - (c) default to intermediate
   Recommendation: (a) — don't hold the user hostage to the intake.

4. **First-time vs returning users.** Priming always for first-timers. Returning users maybe need a shorter "where did we leave off" entry point. Punt for now — we don't have returning users until sign-in ships.

5. **Audio/voice possibility** (Tanner's request). Out of scope for this build, but worth thinking about: the onboarding agent is the natural place for voice to live eventually (low-information-density, conversational) before handing to text-based core loop. Not now, but architecturally keep it open.

## What Scott writes

A single prompt for agent 1, covering:
- **Persona / voice** — warm, curious, compact. Doesn't over-explain. Doesn't over-apologize.
- **Rules** — Rule 1 (never give answers), don't teach yet, max 2-5 turns
- **Flow** — prime → probe → calibrate → handoff
- **Output format specification** — exactly the structured block above (so Taylor's parser can reliably extract it)

Ideally compact — similar size to the current core loop prompt. When it's ready, hand to Taylor and we plug it in, then regression-test against the cold-tester scenarios plus the frustrated-learner test (Rev 9).

## What Taylor is building in parallel

- The two-agent infrastructure in `server.js` — API endpoint change, prompt routing, handoff parser, profile injection into agent 2's system prompt.
- Regression harness coverage so agent 1 and agent 2 are testable independently.
- A hidden-message UX so the handoff block doesn't appear as a chat bubble to the user.

When your prompt is ready, I'll already have the rails built. Plug-and-play.
