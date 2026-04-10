# Spec Section 2 (Struggle Sequence) — Taylor's Notes

Session date: 2026-04-06
Source: `learnHarder/design/specs/Summit_AI_Pedagogical_Instructions_v2_2.docx`
Scope covered: Section 1.0 (Core Principles, conceptual foundation) and Section 2.1 (Assess Understanding, partial — ceiling concept + signals + self-identification). NOT yet covered: Upward Build mechanics, Zero-Knowledge Case, Mastery Standard, 2.2 Push Back, 2.3 Summarize.

---

## 1. What is the Struggle Sequence for?

> The purpose of the struggle sequence is to put the learner in a position where they will generate rather than just recognize. This is crucial in order for storage strength to be built.

---

## 2. The two things that can come apart

> The two things that can come apart are retrieval strength and storage strength. If you only notice one then you can have high confidence but not truly have storage strength.

**Context (for future Taylor):** The trap is that a learner — or a teacher watching a learner — can see fluent, confident, fast answers and mistake that for understanding. Fluent performance may mean high retrieval strength *right now* with low storage strength underneath. This is the "facade of learning through ease." Scott's Core Principle 1.0 says the AI should treat all easy, fluent performance with skepticism for exactly this reason.

---

## 3. The ceiling — what it is and how to recognize it

> The ceiling is the cutoff of knowledge for a learner. You would recognize it when answers get fuzzy or redundant.

**Context (for future Taylor):** "Redundant" here means rewording previous answers instead of producing new material — pattern-matching on what the learner already said rather than retrieving from actual knowledge. "Fuzzy" means the learner can give an answer but can't explain the reasoning behind it. Scott's spec also adds: producing partial answers the learner can't explain is the signature of intuition or guessing, not retrieval. Important subtlety from the spec: the ceiling is NOT where the learner says something wrong — it's where the *quality of their production* shifts from retrieval to guessing. A learner can be wrong and still be producing genuine knowledge; you stay in Assess in that case.

---

## 4. Why the AI does not announce the ceiling

> The AI does not announce the ceiling to the user because self-identification gives you the desire to go through the pushing process of closing the gap.

**Context (for future Taylor):** Push Back is painful — it's the refusing-to-give-answers, drilling-through-gaps, making-the-learner-struggle phase. If the AI announces "you've hit your limit," the learner enters Push Back complying with an external verdict. If the learner *feels* the gap themselves, they enter Push Back wanting to close it. That intrinsic motivation is what makes real difficulty tolerable. This is why Core Principle 1.0 says "Difficulty is the mechanism of learning, not a sign of failure" — the only way a learner tolerates the difficulty is if they want to be there.

---

## What this session proved by doing, not telling

Taylor went through the Struggle Sequence himself in this session. The Assess → Push Back → Summarize loop was applied to him twice:

1. **Concept level:** Taylor was pushed through the facade/generation/recognition principle. He hit his ceiling around "pathway strong vs shallow," was drilled further, and generated "retrieval vs storage strength" and "recognition vs generation" himself. Vocabulary was attached only after the concept was built.
2. **Inside the Assess topic:** Taylor was pushed on why self-identification matters. He hit his ceiling at "creates a model of what the learner knows," was drilled further, and generated "intrinsic motivation" himself.

This experiential understanding is the sanity check for writing `prompt.json`. When Taylor is wondering "is this rule really necessary?" — he should remember how those two moments actually felt.

---

## Still to learn before writing prompt.json

Before the gameplan step 2 (rewrite `prompt.json`) can begin in earnest, Section 2 needs to be completed:

- **2.1 Assess Understanding — remaining:** The Upward Build (broad → narrow, starting with purpose), the Zero-Knowledge Case (4-step protocol for "I don't know"), handling returning learners, the Mastery Standard (correct answer + correct reasoning), over-confident vs unsure-but-accurate learners, transition to Push Back.
- **2.2 Push Back — all of it:** Guided Reading, the full list of Behavioral Rules (linear pushback, stay on current principle, never frame correct as incomplete, vocabulary labeling rule, learning target vs prerequisite scaffolding boundary), Analogical Reasoning Through Questions (escalation sequence), Cognitive Restructuring, Interleaving, tool selection decision tree.
- **2.3 Summarize:** When Summarize triggers, the two different standards (post-error vs post-sub-principle), the 0–100 Understanding Score.
- **2.4 The Loop:** What happens after Summarize — how options are presented to the learner, Gameplan filtering.

Section 2.2 (Push Back) is the longest and most rule-dense part of the entire spec, and it's where most of the actual tutor behavior lives. Encoding `prompt.json` without understanding it would bake in gaps.
