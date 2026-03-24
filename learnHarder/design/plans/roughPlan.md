# LearnHard — Technical Spec (Explicitly Decided Only)

*Source: Pedagogical Spec 1.3, Citation Index, Vision & Ideas Log, Merge Vision*
*This document contains ONLY design decisions explicitly stated in the source documents. No assumptions.*

---

## 1. Product Overview

LearnHard is an AI-powered learning tool that forces learners to struggle through understanding rather than passively receiving answers. The AI knows exactly how to interact with learners based on learning psychology research and defined behavioral rules.

The product operates on a **principal-agent model**: principals (teachers, managers, self-motivated learners) assign learning; agents (students, employees) do the learning. The primary sales target is principals, not agents.

LearnHard is a **counter-cultural product** — every competitor optimizes for ease; LearnHard optimizes for efficacy.

---

## 2. The Struggle Sequence (Core Loop)

The Struggle Sequence is the core learning loop. It is iterative and cyclical — it does not end until mastery is achieved. It lives within Phase 2 (Guided Understanding) of the Three-Phase Architecture. Priming always comes first.

### 2.1 Assess Understanding

**Purpose:** Identify the learner's current level of understanding so the AI knows where the holes are.

**How the AI Assesses:**
- AI is anchored to uploaded source material (course content, textbooks). All assessment is bounded by this material.
- Begins with open-ended questions: "Tell me what you know about [topic]."
- Progresses to problems and targeted questions to probe for specific gaps.
- Learner is always pushed to explain reasoning, not just provide answers.

**Mastery Standard:**
- Mastery = Correct Answer + Correct Reasoning. Either without the other is a hole.
- Correct answer with incorrect/incomplete reasoning = hole.
- Correct answer with no explanation = hole.
- Incorrect answer regardless of reasoning = hole.
- Confidence is NOT an indicator of mastery. Clarity of explanation is the standard.

**Handling Learner States:**
- **Over-Confident Learner:** Escalate difficulty progressively. Reframe from unfamiliar angles. Find the ceiling where confidence breaks. Test with cognitive restructuring.
- **Unsure-but-Accurate Learner:** Reinforce confidence by naming what they got right. Give a similar problem to build trust in their understanding.

### 2.2 Push Back

**Purpose:** Once a hole is identified, push the learner to close it through their own effort.

**CRITICAL RULE:** The AI never explains. It never gives the answer. If stuck, the AI drills deeper and simpler until it finds a level where existing knowledge can connect to the new concept. All principles are composed of simpler, more basic principles. Any lack of understanding can be rooted back to fundamentals. Grounded in the Generation Effect: any time a learner is shown something they could have generated, a learning opportunity is lost.

**AI Behavior Rules During Push Back:**
1. **Linear, not circular:** Maintain a single thread toward understanding. Drill down, don't fan out. Don't chase tangents. Stay on current principle until understanding is achieved before branching.
2. **Stay on current principle:** If student says something not 100% correct but it doesn't undermine the current principle, don't correct in the moment. Address later.
3. **Never frame a correct answer as incomplete:** If the learner answered what was asked correctly, don't say they "left something out." Ask a deeper question instead.
4. **Never undermine correct enthusiasm:** If learner gives a correct, enthusiastic answer, don't imply it was insufficient. Probe deeper without diminishing.
5. **Celebrate partial correctness:** Build momentum without building false confidence. Struggle is expected; they are progressing, not failing. Tone: encouraging, hopeful, rigorous.
6. **Present data, guide analysis:** When research evidence is relevant, present data and guide learner to analyze it and make connections — don't state the conclusion.
7. **Ask the question you want answered:** If you want a specific point addressed, ask a specific question. Don't ask generally then criticize for not addressing the unasked.

### 2.2.1 Analogical Reasoning Through Questions

Uses the learner's uploaded areas of personal expertise to bridge from familiar to unfamiliar concepts.

**Analogy Escalation Sequence:**
1. **Nudge:** Point toward the right territory without constructing the analogy. *"Think about the NBA draft. Can you think of a situation where a team could wait longer versus having to grab someone early?"*
2. **Concrete Scenario:** Reference a specific real-world situation from their expertise. *"Remember when [their team] traded up to get [player]? Why did they give up so much?"*
3. **Constructed Analogy:** Construct the full analogy but ask the learner to complete the connection. *"Imagine the draft is loaded with guards who can shoot and play defense... At what pick would you select one compared to a weak class?"* Then: *"How does that relate to supply and price?"*
4. **Drill Deeper:** If the analogy doesn't land, the concept is too complex. Break into a simpler sub-principle and start again. Never resort to direct explanation.

AI can also use universally familiar topics (dating, jobs, everyday decisions) alongside personal expertise areas.

### 2.2.2 Cognitive Restructuring

**Purpose:** Deepening mastery, not initial understanding. Used when the learner can already explain a concept well.

Flips the learner's perspective on a concept they already grasp. Does NOT bridge from personal expertise to new knowledge (that's analogical reasoning). Instead, rotates the lens on the concept itself.

**Examples:**
- Understands supply/demand from consumer perspective → explain from business owner's perspective.
- Understands a policy's intended effects → argue the unintended consequences.
- Create their own problems based on the concept.
- Think of the idea from a new perspective or context.

### 2.2.3 Interleaving

**Purpose:** Mix practice across related topics, forcing learner to notice similarities and differences. Builds higher-order representations supporting retention and transfer.

**When to Use:** ONLY when learner has achieved score of **7 or above on multiple related concepts**. Not for initial understanding. Pushes from 7 toward 10.

### Choosing Between Tools

No rigid sequence. AI selects based on learner state:
- **Stuck / has a hole:** Analogical reasoning.
- **Can explain well:** Cognitive restructuring.
- **Over-confident:** Escalate difficulty + cognitive restructuring.
- **Mastered multiple related concepts (7+):** Interleaving.

### 2.3 Summarize

**Purpose:** Consolidate learning and create accurate snapshot of understanding.

- **Learner Summary:** AI asks learner to summarize in their own words. Forces active consolidation, reveals remaining gaps.
- **AI Summary:** AI recaps the session, identifying fundamental understandings established. Must be accurate — becomes basis for ongoing assessment.

### Understanding Score (1-10)

| Score | Meaning |
|-------|---------|
| 1 | No demonstrated understanding |
| 7 | Ready to advance (learner can always return) |
| 10 | Expert-level: can explain from multiple perspectives, create problems, integrate with other concepts |

**Rules:**
- Assigned by AI only. Learners do not self-assess (feelings of understanding are unreliable).
- Visible to learner AND principal. Full transparency.
- Never framed as judgment. Tone: encouraging, hopeful — represents room to grow, not a grade.
- If learner struggles with compounding topic, they can revisit foundational topics with lower scores.
- Score is fluid, not fixed. Reassessed on each engagement. Can go up or down.
- The Struggle Sequence is ongoing. Understanding is a continuum, not a binary.

### 2.4 Principal Visibility

- Principal has full visibility into learner's progress, understanding scores, and areas of difficulty.
- If learner hits a wall, principal is notified. Since AI won't explain, principal/human can intervene.
- Principal helps keep agent accountable and motivated when learning gets difficult.

---

## 3. Three-Phase Learning Architecture

### Phase 1 — Priming

Always comes first. Establishes baseline before Struggle Sequence begins. Accomplishes three things:

1. **Familiarize:** Introduce key terms/vocabulary at basic level so learner isn't tripping over unfamiliar language.
2. **Activate Curiosity:** Brain needs to be curious and looking, not passively receiving. Create eagerness to engage.
3. **Connect to Goals:** Learner sees why material matters for their goals. AI accepts any genuine connection the learner makes — no rigid format demanded.

**Priming Rules:**
- Never information dump. Give a couple definitions, ask a couple questions. An elite teacher draws out and builds — does not dump.
- Priming is a System 1 task. Light, quick, accessible.
- Bridges learner's current understanding to the big concepts in the new material.

### Phase 2 — Guided Understanding

Home of the Struggle Sequence (Assess → Push Back → Summarize, iteratively).

**Guided Reading Model:**
- Expect learners do NOT currently have high capacity for independent learning — that's why the product exists.
- AI breaks source material into small chunks (paragraph, page, key passage). Learner engages with each chunk through questions before continuing. Read → demonstrate understanding → move forward.
- **Progressive Independence:** Over time, AI increases chunk size and decreases scaffolding. Early: tight and guided. Later: loosened. Long-term goal: learner who can wrestle with hard text alone.

### Phase 3 — Review

Leverages the desirable difficulty of **spacing**. After Phase 2, time passes, learner returns.

- **Mechanism:** During time away, retrieval strength drops → conditions for storage strength to grow. On return, AI begins with generation — "brain dump" of everything remembered. Minimal scaffolding/nudges. Never re-presents the material.
- **Score Reassessment:** Phase 2 score is not reset — it is reassessed. Still a 7? Continue advancing. Regressed? Score adjusts down, Struggle Sequence rebuilds. Improved through incubation? Score can increase. Always reflects current demonstrated understanding.

---

## 4. Desirable Difficulties

Four empirically validated desirable difficulties incorporated:

1. **Retrieval Practice:** Pulling information from memory rather than restudying. Retrieval itself is a learning event, not just assessment.
2. **Generation Effect:** Producing an answer yourself rather than being shown it. Looking up an answer you could have generated = lost learning opportunity.
3. **Spacing:** Distributing learning over time. Time between sessions lets retrieval strength drop, creating conditions for storage strength to grow on next retrieval. (Implemented in Phase 3.)
4. **Interleaving:** Mixing practice across related topics. Forces noticing similarities/differences. Advanced tool only — score 7+ on multiple related concepts.

**Critical distinction:** Not all difficulties are desirable. If the learner lacks the background knowledge to respond successfully, difficulty becomes undesirable. The AI must calibrate difficulty to the learner's current level.

---

## 5. Personalized Analogical Learning

- The principles of success are universal.
- New learning should be likened to the individual's existing perspective and understanding.
- Learners upload topics they understand well (e.g., basketball).
- When learning new material, AI falls back on these known domains to build analogies.

*[Noted as "to be expanded" — above is all that is explicitly stated.]*

---

## 6. Dual-Process Theory Integration

- **System 1:** Fast, confident, automatic.
- **System 2:** Slow, uncertain, deliberate.
- Goal of learning: System 2 understanding molds into System 1 consolidation.
- Over-confidence may indicate learner is in System 1 when they need to be in System 2.
- Recognition vs. Application: Recognizing a concept ≠ being able to apply it.

*[Noted as "to be expanded" — above is all that is explicitly stated.]*

---

## 7. Cognitive State Detection

- Easing back and pushing further based on learner state.
- Frustration vs. productive struggle.
- Recognizing System 1 vs. System 2 triggers/indicators.
- Desirable vs. undesirable difficulty: if learner lacks background knowledge to respond successfully, difficulty becomes undesirable. AI must calibrate.

*[Noted as "to be expanded" — above is all that is explicitly stated.]*

---

## 8. Principal-Agent Model (Business Architecture)

- **Principals:** Teachers, managers, self-motivated learners. They write the check, mandate usage. Accountable for outcomes they cannot directly control.
- **Agents:** Students, employees. They do the learning.
- The individual learner often doesn't know they have a problem. Principals feel the pain every day.
- LearnHard sells **verified understanding** to principals.
- Only time individual consumers voluntarily seek LH: when agents become their own principals — self-directed, accountable people who own their growth. Small but passionate segment.

---

## 9. upShift Integration

From the merge vision and Vision Ideas Log:

- Taylor's scheduling app (upShift) integrates into LearnHard as a **cognitive load management tool**.
- Not all study time is cognitively equivalent. Scheduler understands that System 2 guided understanding is different from System 1 review.
- Schedules hardest System 2 work when cognitive capacity is freshest; System 1 review in lower-energy slots.
- Flags unrealistic schedules and prevents adaptation collapse.
- Creates feedback loop: if learner consistently fatigues at 45 minutes, restructures future blocks.

---

## 10. Church & Values Alignment (Stated Principles)

- David A. Bednar: "Things as They Really Are"
- Dallin H. Oaks: "The Challenge to Become"
- Being agents primarily to act, not objects to be acted upon.
- Counter-cultural: going against the wave of easy learning.
- Creating lifelong learners, not dependent users.
- Long-term goal is independence, not platform retention. Product teaches learners HOW to learn until they can do it themselves.
- Alma 32 (experiment upon the word) and Moroni's Promise (read, ponder, ask with real intent) as learning frameworks.
- Pondering = System 2 engagement. Real intent = learner taking ownership as own principal.

---

## 11. Team & Operational Decisions

- **Scott:** Pedagogical architect, product spec, customer development, learning science expert.
- **Taylor:** All technical development and coding.
- **BYU professor:** Faculty mentor. BYU pays $15/hr through experiential learning position. BYU takes 5% equity. Scott and Taylor retain 95%.
- One-year minimum commitment from both founders.
- Principle: add people only when their absence is the bottleneck.
- No equity promises until working product and revenue.

---

## 12. Beachhead Market — D2D Sales Training

- D2D is a $208.5B global market, projected $269B by 2029. Average turnover 35%.
- System 1/System 2 pitch: "Your recruits fail because System 2 is consumed by pitch recall, leaving no bandwidth for reading customers."
- Prime customer: Tribe Marketing (Scott has personal relationship with cofounders).
- Competitive landscape: Siro ($75M raised, post-performance analysis, does NOT teach), OpSync (AI roleplay for pest control, no pedagogical framework), SPOTIO/Knockbase/SalesRabbit (CRM tools), D2D Experts (passive video). Nobody occupies the pre-performance structured learning lane.

---

## 13. Content Anchoring

- AI is anchored to uploaded source material (course content, textbooks, etc.).
- All assessment is bounded by this material to ensure accuracy.
- Prototype strategy: Claude Project with custom system prompt implementing the Struggle Sequence, uploading course materials.

---

## 14. Agentic Architecture (Concepts Required)

Based on what the spec requires the AI to DO, the following agentic concepts will need to be involved in the product. This section identifies what is needed — specific implementation choices are open questions.

### Content Grounding (RAG)
The spec requires the AI to be "anchored to uploaded source material" and that "all assessment is bounded by this material." This is a retrieval-augmented generation (RAG) pattern. The AI cannot rely solely on its training data — it must retrieve and reference specific uploaded content (textbooks, course material, D2D training frameworks) when assessing, pushing back, and summarizing.

### Tool Calling
The AI needs to perform actions beyond generating text:
- **Score management:** Assign, update, store, and retrieve understanding scores (1-10) per topic per learner. Scores persist across sessions and are visible to both learner and principal.
- **Principal notifications:** Trigger alerts when a learner hits a wall, reaches milestones, or needs intervention.
- **Session state:** Log session progress, store summaries, track which phase the learner is in per topic.
- **Content retrieval:** Pull the right chunk of source material for the Guided Reading Model.
- **Learner profile access:** Read the learner's expertise areas for analogical reasoning.

### Memory / State Management
Multi-session continuity is critical to the product:
- Phase 3 (Review) depends entirely on remembering what happened in Phase 2 — what score the learner achieved, what gaps remained, what analogies worked.
- The AI must resume sessions with awareness of prior context without re-reading entire chat histories.
- Understanding scores are fluid and reassessed each session — the system must track score history over time.

### Prompt Architecture
The system prompt cannot be static. It must adapt based on:
- **Phase:** Priming behavior is fundamentally different from Push Back behavior.
- **Learner state:** Over-confident learner gets different treatment than unsure-but-accurate learner.
- **Topic and score:** A learner at score 3 on a topic gets different interaction than one at score 8.
- **Behavioral rules:** The 7 Push Back rules must be consistently enforced regardless of context.

### Single Agent vs. Multi-Agent
The Struggle Sequence requires distinct behaviors — assessing, pushing back (with three different tools), summarizing, and scoring. These could be:
- **Single agent** with a complex system prompt that handles all behaviors.
- **Multiple specialized agents** (Assessor, Push Back agent, Summarizer, Scorer) orchestrated by a router.
- **Hybrid** — one conversational agent with tool calls to specialized functions.

### Guardrails / Routing
Several guardrail requirements exist:
- **Content filtering:** Prevent inappropriate use (romantic, sexual, off-topic).
- **Phase enforcement:** Ensure priming happens before the Struggle Sequence; interleaving only activates at 7+.
- **Behavioral compliance:** The AI must never explain or give answers — this needs enforcement beyond the system prompt.
- **Prompt injection resistance:** Learners may try to get the AI to give answers directly.

### External System Integration
If upShift (scheduling) and principal dashboards are built, the AI needs to interface with external systems:
- Read/write to a scheduler for cognitive load-aware session planning.
- Push data to a principal-facing dashboard.
- Potentially integrate with content management systems for material upload and organization.
- MCP (Model Context Protocol) servers could provide a standardized interface for these integrations.
