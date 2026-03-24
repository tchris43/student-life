# LearnHard — Open Design Questions

*A living reference document. Not a checklist to complete before building — most of these will answer themselves during prototyping. The priority tiers below indicate what actually needs to be decided upfront vs. what to watch for as we build.*

---

## Priority Tiers

### MUST ANSWER BEFORE BUILDING PROTOTYPE
These block the first build. Can't start without a decision here.

| # | Question | Core decision |
|---|----------|---------------|
| **9** | Prototype Scoping | What's in v1? Which phases, which push-back tools, single-user or principal visibility? |
| **4** | Chatbot vs. Agentic UI | Is the prototype a Claude Project with a system prompt, or something more structured? |
| **16** | Source Material | How does content get in? Manual upload? What's the minimum viable setup? |
| **30** | Learning Goals | Does the tool need to know the learning goal, or does it just react to whatever the learner brings? |
| **19** | Response Effort | What's the minimum bar for learner responses before the AI can do anything useful? |

### ANSWER BEFORE V1 PRODUCT (not needed for prototype)
These matter for scaling from "Scott testing it" to "real students using it with real courses."

| # | Question | Why it matters for v1 |
|---|----------|----------------------|
| **2** | Technical Questions (Data Model, Auth, API) | Need real infrastructure once we leave Claude Projects |
| **3** | Cost & Model Analysis | Which model, what it costs per session, what price point works |
| **11** | Agentic Architecture | Single agent vs. multi-agent, RAG vs. context injection, prompt architecture |
| **15** | Differentiation | Must articulate why this beats a DIY Claude Project before asking anyone to pay |
| **—** | **Canvas/LMS Integration** | Auto-pulling syllabi, assignments, due dates from Canvas. Taylor has existing scraper work here — this is a real differentiator over generic AI tools and eliminates the "upload your own materials" friction. Not needed for prototype (manual upload works), but critical for adoption at scale. |

### WILL ANSWER THEMSELVES DURING PROTOTYPING
Don't try to solve these in advance. Watch for them while building and testing.

Everything else: session pacing (26), priming decisions (20), analogy triggers (27), AI response length (21), assess-first mode (29), guessing calibration (23), learner distractions (24), direct answers (28), upShift integration (22), session timing (17), scope of learning (14), build phases (10), spec gaps (1), edge cases (12), decisions to reconsider (5).

*Concerns and risks are tracked separately in [concerns.md](concerns.md).*

---

## 1. Explicit Gaps from Spec 1.3
These sections are explicitly marked "[To be expanded]":

### 3.0 Personalized Analogical Learning
- How does the learner upload their expertise areas? Free text? Structured categories? Onboarding flow?
- How does the AI verify the learner actually has expertise in claimed areas?
- How many expertise domains should a learner provide? Minimum? Maximum?
- How does the AI select which domain to draw analogies from for a given concept?
- What happens if the learner has no expertise areas that map to the current topic?
- How are analogies evaluated for quality? Can the AI generate bad analogies that mislead?

### 4.0 Dual-Process Theory
- How does the AI detect whether a learner is operating in System 1 vs. System 2?
- What specific indicators signal over-confidence (System 1 masquerading as understanding)?
- How does the product explicitly teach learners about dual-process theory so they can apply it beyond LearnHard?
- What is the mechanism for transitioning knowledge from System 2 to System 1 within the product? Is this just repetition + spacing, or is there a more deliberate design?

### 6.0 Cognitive State Detection
- What are the specific signals of frustration vs. productive struggle in a text-based interaction?
- How does the AI decide when to ease back vs. push further?
- What does "easing back" look like concretely? Simpler questions? Encouragement? Break suggestion?
- What are the System 1/System 2 triggers the AI should watch for?
- How does the AI distinguish between a learner who is undesirably frustrated and one who is productively struggling?
- At what point does the AI escalate to the principal that a learner has hit a genuine wall?

### 7.0 Church & Values Alignment
- How are the referenced talks (Bednar, Oaks) specifically integrated into AI behavior — as tone guidelines, content references, or architectural principles?
- How does the product handle learners who are not members of the Church? Is the product secular-facing with faith-aligned architecture, or explicitly faith-informed?

### 8.0 Dialogues — Student to Teacher
- What format do example dialogues take? Full transcripts? Annotated exchanges?
- Are these for internal design reference, training data, or user-facing examples?

---

## 2. Anticipated Technical Questions
These are not mentioned in the spec but MUST be answered to build the product:

### Data Model
- What is the data model for a learner? Profile, expertise areas, session history, scores?
- What is the data model for a principal? What do they see, configure, control?
- How are understanding scores stored and versioned over time? Is there a history?
- What is the data model for course content? How is it structured, chunked, and indexed?
- How are learning sessions represented? Chat logs? Structured events? Both?

### Session Flow
- What happens when a learner opens the app for the first time on a new topic?
- What happens when they return to a topic they've studied before (Phase 3)?
- How does the AI decide which phase the learner is in?
- Can a learner be in different phases for different topics simultaneously?
- What does a typical 30-minute session look like start to finish?
- How does a session end? Does the learner decide, the AI decide, or is there a natural stopping point?

### Content Ingestion
- How does source material get into the system? File upload? Copy-paste? URL?
- What formats are supported? PDF, DOCX, plain text, slides?
- Who uploads content — the principal, the learner, or both?
- How is uploaded content chunked for the Guided Reading Model? Automatically? Manually?
- How does the AI handle content that is poorly structured, ambiguous, or incorrect?

### Multi-Session State
- How does the AI maintain context across sessions (days, weeks)?
- What is stored between sessions — full chat history, summaries, scores, or something else?
- How much context does the AI need to resume effectively?
- What is the cost implication of maintaining long-running learner state?

### Authentication & Users
- How do principals invite/add learners?
- How do learners authenticate?
- Is there a concept of "courses" or "assignments" that group content and learners?
- What are the permission boundaries between principal and learner data?

### API & Architecture
- Is this a web app, mobile app, browser extension, or something else?
- What is the backend? Database? Hosting?
- How are API calls to the LLM structured? One call per message? Batch?
- How is the system prompt constructed? Static? Dynamic per learner/topic/phase?
- How is RAG implemented? Vector DB? Direct context injection?

### Prompt Engineering
- How do the behavioral rules (never explain, linear pushback, etc.) translate into system prompts?
- How do you prevent the AI from drifting toward being "helpful" in the conventional sense (giving answers)?
- How do you test prompt compliance at scale?
- How do you handle prompt injection from learners trying to get the AI to give answers?

---

## 3. Cost & Model Analysis
### Model Requirements
- The Struggle Sequence requires sophisticated reasoning: detecting understanding gaps, constructing analogies, maintaining conversational thread, scoring understanding. Does this require a frontier model (Claude Opus, GPT-4) or could a mid-tier model (Sonnet, GPT-4o-mini) handle it?
- Priming (Phase 1) is lighter — could a cheaper model handle priming while a more capable model handles Push Back?
- Can different parts of the interaction use different models to optimize cost?

### Cost Estimates
- What is the average token count per learning session? (Estimate: 3,000-8,000 tokens input + output per 30-min session)
- At Opus pricing (~$15/M input, ~$75/M output), a single 30-min session could cost $0.30-$1.50+ depending on depth.
- At Sonnet pricing (~$3/M input, ~$15/M output), the same session would be $0.06-$0.30.
- If a learner uses the product 5x/week, monthly cost per user could range from $1.20 (Sonnet, light) to $30+ (Opus, heavy).
- What price point can D2D companies absorb per rep? (Siro charges $3,000+/year/user — is that a useful benchmark?)
- What price point can students absorb? (StudyFetch benchmark is ~$4/month)

### RAG vs. Full Context
- RAG (retrieval-augmented generation) adds infrastructure complexity but reduces per-call token costs.
- Full context injection is simpler but hits context window limits and costs more per call.
- For a prototype, which approach is faster to build and test?

### Fine-Tuning
- Could a fine-tuned smaller model eventually replace the frontier model for the Struggle Sequence?
- What training data would be needed? (The spec mentions Scott creating example dialogues through roleplay.)
- Is this a v1 concern or a future optimization?

---

## 4. Chatbot vs. Agentic UI
The spec describes the prototype as a Claude Project with a system prompt (pure chatbot). But the product requirements (phase enforcement, scoring, principal visibility, progressive independence) suggest something more structured may be needed.

- Should the learner interact with LearnHard through a text conversation, a structured UI with AI behind it, or a hybrid of both?
- Can a pure chatbot reliably enforce the Struggle Sequence, or does the UI need to structurally prevent the learner from skipping phases or extracting answers?
- How would scores, phases, and progress be represented in a chatbot vs. a structured UI?
- Does the principal need a separate dashboard, or can principal visibility work within a chat-based system?
- Could UI constraints (hiding content, locking phases, progressive reveal) enforce the pedagogical rules more reliably than prompt engineering alone?
- Would a structured UI constrain the AI's ability to adapt fluidly to the learner, or would it help?
- If we start with a chatbot prototype, what is the trigger for transitioning to a more structured product? What would we learn from the chatbot that tells us what the real product should look like?
- Is there a hybrid approach where the conversation is flexible but wrapped in UI that shows state (phase, score, topic)? What would that look like?

---

## 5. Decisions to Reconsider
These are explicitly stated decisions in the spec that may benefit from further discussion:

### "The AI never explains" — Is this absolute?
The spec states this as a critical rule. But:
- What happens when a learner has been stuck for 20+ minutes and the analogical escalation sequence has been exhausted?
- What if the concept requires prerequisite knowledge the learner simply doesn't have and can't generate?
- The spec says the principal is notified when a learner hits a wall — but what if the principal isn't available?
- Is there a safety valve? A "last resort" minimal explanation that still preserves the generation effect? Or is the answer always "escalate to human"?

### Understanding Score Granularity (1-10)
- Is a 10-point scale too granular for AI to assign reliably? Can an LLM consistently distinguish between a 5 and a 6?
- Would a simpler scale (1-5, or named tiers like "emerging / developing / proficient / mastery") be more reliable and more meaningful to principals?
- How is the score calibrated across different topics and learners? Is a "7" in economics the same bar as a "7" in sales objection handling?

### Principal Notification Triggers
- The spec says the principal is notified when a learner "hits a wall." What defines "hitting a wall"?
- Too many notifications will be ignored. Too few will miss critical moments. What's the threshold?
- Should the principal be notified of positive events too (breakthroughs, milestones)?

### Guided Reading — Chunk Size
- The spec says AI breaks material into "small chunks (a paragraph, a page, a key passage)." A paragraph and a page are very different sizes.
- Who determines chunk boundaries — the AI automatically, the content author, or the principal?
- Does chunk size adapt based on content difficulty or only learner capability?

### Progressive Independence — How Does It Work?
- The spec describes the concept clearly but not the mechanism. How does the AI decide when to loosen scaffolding?
- Is it based on score? Number of sessions? Learner request? Time?
- What prevents the AI from loosening too early (learner feels abandoned) or too late (learner feels patronized)?

### Interleaving Threshold
- The spec says interleaving activates at score 7+ across multiple related concepts. How many is "multiple"? Two? Three? Five?
- Who defines which concepts are "related"? The content structure? The AI? The principal?

---

## 6. Ethics & Values
### Inappropriate Use Prevention
- How does the product prevent use in romantic, sexual, or otherwise inappropriate contexts?
- What content filters or behavioral guardrails are needed?
- How does the AI respond if a learner attempts to steer the conversation toward inappropriate topics?
- Does the product need explicit content moderation beyond the LLM's built-in safety filters?
- What is the escalation path if moderation is triggered — session ends? Principal notified? Content logged?

### Honesty & Morality
- How does the product promote honesty in learning? (The spec already addresses this through the anti-cheating design — struggle-based learning is inherently harder to game.)
- How does the AI handle learners who are clearly trying to game the system (e.g., copy-pasting answers from external sources)?
- Does the product have a stance on academic integrity? Should it detect or report potential cheating?
- How does the product handle morally complex content (e.g., ethics courses, controversial historical events) while promoting moral reasoning?

### Church of Jesus Christ of Latter-Day Saints AI Alignment
- The Church has published statements on AI use. Which specific statements should guide product decisions?
- How does the product balance being faith-aligned in architecture while remaining accessible to non-member users?
- BYU-Idaho's AI officer indicates strong institutional support — what are their specific guidelines the product must follow?
- If the product is used by Church institutions (MTC, missions), what content restrictions apply?
- How does the product handle questions that touch on doctrine? Does it stay strictly secular, or can it engage with faith-based content when that's the uploaded material?

### Guardrails Against Misuse
- What prevents a principal from using the product as a surveillance/punishment tool rather than a learning tool?
- How does the product ensure scores are used for growth, not gatekeeping?
- What data retention policies protect learner privacy?
- Can learner data be exported or deleted on request?

---

## 7. Agency & Independence
### Does LearnHard Replace Learning How to Learn?

This is the deepest philosophical question the product must answer:

- **The concern:** If the AI structures the struggle for the learner — deciding when to push, when to ease, what analogies to use, how to chunk the material — does it remove the valuable meta-skill of figuring out HOW to study? Learning how to learn is itself a struggle. If the product does that struggle for you, have you lost something essential?
- **The counter-argument (from the spec):** Most learners currently can't engage in active System 2 reading on their own — "that is why the product exists." The Guided Reading Model explicitly designs for progressive independence. The long-term goal is a learner who can "sit with a hard text and wrestle with it alone."
- **But the tension remains:** Does the product actually achieve independence, or does it create a new dependency? How do you measure this? When does a learner "graduate" from needing LearnHard?

### Key Questions
- What does "graduation" look like? Is there a point where the product tells the learner they no longer need it?
- How does the product explicitly teach meta-learning skills (how to study, how to identify your own gaps, how to create your own desirable difficulties) rather than just implementing them invisibly?
- If a learner uses LearnHard for a year and then stops, will they perform BETTER at independent learning than before they started? How do we know? How do we measure this?
- Does the product make the learner's process visible to them? ("Here's what I just did for you — noticing your gap, building an analogy, pushing you to generate. Next time, try doing this for yourself.")
- Should there be a "meta-learning mode" that explicitly teaches the learner the principles behind the product (dual-process theory, desirable difficulties, retrieval practice) so they can apply them independently?
- The spec says the long-term goal is independence, not platform retention. But the business model requires retention for revenue. How is this tension resolved? Does the product have a business incentive to keep users dependent?
- Could the product inadvertently train learners to rely on AI-guided struggle rather than self-directed struggle? Is AI-guided struggle fundamentally different from self-directed struggle in terms of learning outcomes?
- The Vision doc says Scott's personal experience with dual-process theory "improved grades, sales, basketball, bowling" — but he learned these principles through his OWN struggle and discovery. If LearnHard hands that framework to users through a structured product, do they internalize it the same way?

---

## 8. Founder Vision Alignment
### D2D as Beachhead
- Taylor is not yet comfortable with D2D as the beachhead market. Concerns to address:
  - What does D2D sales training actually look like day-to-day?
  - Is the D2D industry's pain point (high turnover, poor training) real and acute enough to pay for a solution?
  - Does Taylor need to experience or observe D2D training firsthand to evaluate the fit?
  - Are there other beachhead markets that could work equally well? (Professional certification? University pilot?)
  - What would convince Taylor that D2D is the right starting point?

### Church as Customer
- Taylor is uncomfortable charging The Church of Jesus Christ of Latter-Day Saints for the product.
- Preference: donate the product to the Church rather than sell to it.
- Questions to resolve:
  - Does this apply only to the Church itself, or also to Church-affiliated institutions (BYU, BYU-Idaho, MTC)?
  - How does this affect the business model if Church-related use cases (MTC language training, missionary training) are a significant future vertical?
  - Is there a hybrid model — free for Church use, paid for commercial use?
  - Does this decision need to be made now, or can it be deferred until the product is built and the Church opportunity is concrete?

### General Alignment
- Scott and Taylor have "slightly different visions" (per the spec). The spec acknowledges this is "manageable now but can become corrosive under stress."
- What is the process for resolving vision disagreements?
- Are there other areas of misalignment beyond D2D and Church pricing that should be surfaced now?

---

## 9. Prototype Scoping
### What's In for v1 Prototype?
The spec says: Claude Project with custom system prompt, uploading course materials. Scott is first test user.

- Which phases are in scope? (All three, or just Phase 2 with the Struggle Sequence?)
- Is the understanding score in scope for the prototype?
- Is the Guided Reading Model in scope, or is the first prototype just open conversation about a topic?
- Which Push Back tools are in scope? (All three, or start with just analogical reasoning?)
- Is principal visibility in scope, or is v1 single-user?
- Is personalized analogical learning in scope, or does the prototype use universal analogies only?

### What Should Be Out for v1?
- Should upShift scheduling integration wait until later? Or is cognitive load-aware scheduling essential from the start?
- Should principal visibility be in the prototype, or is v1 purely single-user?
- Should content ingestion be manual-only (upload files) or does even the prototype need a pipeline?
- Should interleaving be deferred entirely since it requires multiple topics at 7+?
- Should cognitive state detection (frustration vs. productive struggle) be attempted in v1, or is that a future capability?
- Are any D2D-specific features needed for the prototype, or is the prototype domain-agnostic?

### Success Criteria
- How do we know the prototype works? What does success look like?
- Is "Scott feels like he learned better" sufficient, or do we need measurable outcomes?
- How many test sessions before we decide the core loop works?
- What would cause us to fundamentally redesign the approach?
- How do we distinguish between "the Struggle Sequence works but the AI can't execute it well" vs. "the Struggle Sequence itself needs rethinking"?

---

## 10. Build Phases & Timeline
### Starting Small
- What is the absolute minimum viable first build? What is the smallest thing we can put in front of a real user to test the core hypothesis (struggle-based AI learning works)?
- Is the Claude Project prototype (system prompt + uploaded materials) the right first step, or should the first build be something even simpler?
- How long should the prototype phase last before deciding to build a real product?
- What specific learnings need to come out of the prototype before moving to v1?

### Expanding
- What comes after the prototype? What is the first "real" build?
- What is the sequence of capabilities to add? (e.g., scoring → principal visibility → content ingestion → upShift integration → multi-user → D2D customization?)
- Should the product be built for one market first (students? D2D?) and then adapted, or built generically and then specialized?
- At what point does the product need its own backend vs. running on top of an existing platform (Claude, ChatGPT, etc.)?

### Milestones & Decision Points
- What milestones trigger expanding scope? (e.g., "10 successful test sessions" → build scoring; "3 principals request dashboards" → build principal visibility)
- How do we avoid building too much before validating? What is the discipline for saying "not yet"?
- What is the timeline for the first paying customer? Is that a goal or a secondary concern behind learning?
- When does upShift integration become a priority? Is it tied to a specific phase of LearnHard, or independent?

### Risk of Over-Building
- How do we prevent the urge to build the full vision before the core loop is proven?
- What features feel essential but should actually be deferred?
- Is there a risk of spending months on architecture that changes once real users interact with the product?
- How much of the spec should be treated as "build this" vs. "aspire to this eventually"?

---

## 11. Agentic Architecture
### Single Agent vs. Multi-Agent
- Should the Struggle Sequence be handled by one agent with a complex system prompt, or should distinct behaviors (assess, push back, summarize, score) be handled by specialized agents?
- What are the tradeoffs of a single complex agent vs. multiple coordinated agents in terms of reliability, cost, latency, and development complexity?
- If multi-agent, how do agents hand off context to each other mid-conversation without the learner noticing?
- Does the choice change between prototype and production?

### RAG (Retrieval-Augmented Generation)
- The spec requires content anchoring — how should uploaded material be stored and retrieved?
- Should we use a vector database (Pinecone, Weaviate, Chroma), direct context injection, or something else?
- How does chunking for RAG relate to chunking for the Guided Reading Model — are they the same chunks or different?
- What happens when the AI needs to reference content that spans multiple chunks?
- How do we handle content quality issues (poorly written textbooks, ambiguous material)?

### Tool Calling
- What tools does the AI need access to? (Score CRUD, notifications, session logging, content retrieval, learner profile?)
- How are tool calls surfaced to the learner, if at all? (e.g., does the learner see "Your score updated to 6" as a UI element or as part of the conversation?)
- How are tool calls surfaced to the principal?
- What happens if a tool call fails mid-session? (Database unreachable, notification service down?)

### MCP Servers
- Does the product need MCP servers, or is direct API integration sufficient?
- If upShift (scheduler) is a separate system, should it communicate with LearnHard through MCP?
- What other external systems might need MCP integration? (LMS platforms, content management, analytics?)

### Memory & State
- How does the AI access learner history across sessions? Full chat replay? Compressed summaries? Structured data?
- What is the cost of storing and re-injecting session history for every call?
- How do we handle context window limits when a learner has 50+ sessions on a topic?
- Should learner state live in the AI's context, in a database, or both?

### Prompt Architecture
- How is the system prompt structured? One monolithic prompt, or composed dynamically from modules (phase rules, behavioral rules, learner state, topic context)?
- How do we test that the AI follows the behavioral rules consistently across thousands of interactions?
- How do we version and iterate on prompts without breaking existing learner experiences?

### Guardrails & Routing
- How does the system enforce that the AI never explains or gives answers — is prompt engineering sufficient, or do we need output filtering/validation?
- How does the system detect and block prompt injection from learners trying to extract answers?
- Should there be a lightweight "judge" agent that evaluates each AI response before delivering it to the learner?
- How does content moderation work — built-in LLM safety filters, custom classifier, or manual review?

### Failure Modes
- What happens if the AI hallucinates content that isn't in the uploaded material?
- What happens if the AI accidentally explains something (violates the critical rule)?
- What happens if a session crashes mid-conversation — is progress lost?
- What happens if the AI assigns a score that is clearly wrong (e.g., gives a 9 to a learner who can't explain the concept)?
- How does the system handle learners who are abusive, trolling, or testing the AI's boundaries?

---

## 12. Integration & Edge Cases
### Component Integration
- How does the understanding score from Phase 2 feed into Phase 3's decision about where to start the review?
- How does the Guided Reading Model's chunking connect to the RAG system's content retrieval?
- How does the Priming phase know what vocabulary to introduce without the Assess phase having run yet?
- How does the AI know when to transition between phases? Is it automatic, learner-initiated, or AI-recommended?
- How does the analogical reasoning system access the learner's expertise profile in real-time during a conversation?

### Edge Cases in the Learning Flow
- What happens if a learner gives the exact same answer twice in a row after pushback?
- What happens if a learner says "I don't know" to every question?
- What happens if a learner argues with the AI's assessment or score?
- What happens if a learner asks the AI to explain something directly — how does the AI refuse without being discouraging?
- What happens if a learner is clearly cheating (looking up answers, using another AI)?
- What happens if the uploaded content is wrong or contradicts itself?
- What happens if the learner has genuine expertise that exceeds the uploaded material?
- What happens during a session that spans the boundary between two topics — does the AI handle topic transitions, or must the learner explicitly switch?

---

## 13. Role of Human Teachers
### LearnHard Must Not Replace Professors

This is a non-negotiable design principle: **LearnHard exists to enhance the relationship between learner and teacher, not to replace it.**

Human professors bring things that AI cannot and should not attempt to replicate:
- **Mentorship and personal investment** — a professor who knows a student, cares about their growth, and can intervene with human judgment.
- **Moral and intellectual modeling** — students learn how to think, argue, and live from watching real people do it. An AI cannot model character.
- **Community and accountability** — classrooms, office hours, and peer learning create social bonds that are part of education, not incidental to it.
- **Domain authority and lived experience** — a professor's real-world experience, research, and professional judgment cannot be replaced by a language model trained on text.

### Key Questions
- How does the product position itself to principals (teachers, trainers) as a tool that serves them, not one that threatens them?
- How do we prevent institutions from using LearnHard as justification for reducing faculty or increasing class sizes?
- Should the product explicitly limit what it does — e.g., refuse to operate without a principal assigned, or require principal involvement at key milestones?
- How do we design the principal experience so that teachers feel MORE connected to their students' learning, not less?
- What messaging, documentation, and onboarding make it clear that LearnHard is a study partner, not a replacement instructor?
- How do we measure whether the product is strengthening or weakening the learner-teacher relationship over time?
- If the product is used in a context with no human teacher (self-study, independent learning), does it behave differently? Should it actively encourage the learner to seek human guidance?

### Guarding Against Over-Reliance on AI
- The product should never become the learner's primary relationship with a subject. It should always point back to the teacher, the textbook, the lab, the real-world practice.
- LearnHard should be explicit about its limitations: "I can help you struggle with this material, but your professor can help you understand why it matters."
- The product should actively resist becoming a crutch. If a learner is using LearnHard for every assignment in every class, is that healthy? Should there be usage guidance or limits?
- How do we ensure that AI-guided struggle doesn't become a substitute for the harder, messier, more valuable struggle of engaging with a real human who challenges you?

---

## 14. Scope of Learning — What Is LearnHard Good For?
### Beyond Practice Problems

The spec focuses heavily on the Struggle Sequence and Push Back tools, which naturally lend themselves to problem-solving contexts (math, physics, coding exercises). But learning is much broader than solving problems.

### Types of Learning LearnHard Could Support

**Conceptual mastery (understanding ideas, not just solving problems):**
- Can LearnHard help a learner deeply understand a concept like "what is polymorphism?" or "why does supply and demand reach equilibrium?" — even when there is no specific problem to solve?
- The Struggle Sequence could work here: assess what the learner thinks the concept means, push back on shallow understanding, use analogies to deepen comprehension, and score based on the quality of the learner's explanation.
- This is arguably where LearnHard is MOST needed — traditional flashcard and quiz tools already handle problem-solving drill, but almost nothing helps learners wrestle with understanding a concept itself.

**Applied knowledge (coding, engineering, design):**
- Coding is a strong fit: the learner is trying to build something, and the AI can push them to think through their approach rather than handing them the solution.
- How does this work in practice? Does LearnHard review code the learner writes? Does it pose coding challenges? Does it ask the learner to explain their code and push back on weak reasoning?
- Applied fields like engineering, design, and writing have a "making" component — can LearnHard support the learning that happens through building, not just through reading and answering questions?

**Topic mastery (learning a subject deeply, even without practice problems):**
- Some subjects — history, philosophy, theology, literature — don't have clean "practice problems." Learning means building a rich mental model, seeing connections, and being able to reason about the material.
- Can LearnHard help here? The Guided Reading Model and Struggle Sequence could work: read a passage, the AI asks what you think it means, pushes back on surface-level interpretation, and helps you see deeper connections.
- This is where the "never explains" rule gets interesting — in a philosophy class, is the goal for the learner to arrive at the "right" interpretation, or to develop the capacity for rigorous interpretation? LearnHard should target the latter.

**Skill acquisition (things you learn by doing):**
- Some learning is physical or procedural: playing an instrument, giving a sales pitch, performing surgery. LearnHard can't directly help with the physical practice, but could it help with the cognitive components? (Understanding music theory, analyzing a sales call, learning anatomy before the lab.)
- Where is the boundary between what LearnHard can help with and what requires real-world practice?

### Key Questions
- Should LearnHard be designed primarily for one type of learning and expanded later, or should the prototype be flexible enough to handle multiple types?
- Does the Struggle Sequence need to be adapted for different types of learning, or is it universal enough to work across all of them?
- Are there types of learning where LearnHard would actively do harm? (e.g., subjects where the learner needs to just memorize facts, or skills where struggle without expert feedback is dangerous?)
- How does the product communicate to learners and principals what kinds of learning it's best suited for?
- For conceptual and topic mastery (no practice problems), what does a session look like? How does the AI structure the interaction when there's no "problem" to anchor the conversation?
- Can LearnHard help learners connect knowledge across domains — e.g., seeing how a concept from economics applies to a concept from computer science? Is this part of the interleaving feature, or something different?

---

## 15. Differentiation — Why Not Just Use ChatGPT/Claude Directly?
### The Existential Product Question

Right now, any student can open ChatGPT, Claude, or Gemini, create a project, upload their course materials, and write a custom instruction like "help me study this without giving me answers." Major AI providers are rapidly adding features — projects, persistent memory, file uploads, custom instructions, shared conversations. **Why would someone pay for LearnHard when they can approximate it for free with tools that already exist?**

This is not a hypothetical threat. It is the default reality. If LearnHard cannot clearly articulate what it does that a well-configured Claude Project cannot, it does not have a product.

### What a Raw AI Chat Gets Wrong About Learning

Even with a good system prompt and uploaded materials, a generic AI chat has fundamental limitations for learning:

- **No enforcement.** A system prompt that says "never explain" is a suggestion, not a constraint. Learners can and will find ways to extract answers — rephrasing questions, asking for "hints" that are effectively answers, or just telling the AI to ignore its instructions. A product can enforce rules structurally in ways a prompt cannot.
- **No state across sessions.** A Claude Project maintains conversation history within a single thread, but it doesn't track understanding scores, phase progression, topic mastery over weeks, or learner growth trajectories. Every new conversation starts from a flat context window, not a structured learner model.
- **No pedagogical structure.** A chatbot responds to whatever the user says. It doesn't drive a learning sequence — it doesn't decide "you need priming before we push back," it doesn't enforce the Guided Reading Model's chunking discipline, and it doesn't escalate through analogy → Socratic → simplification in a deliberate order.
- **No principal visibility.** A teacher cannot see how a student is struggling, what their scores are, where they're stuck, or whether they're engaging at all. The learning is invisible to everyone except the learner and the AI.
- **No accountability or nudging.** A chatbot doesn't care if you don't come back. It doesn't schedule reviews, enforce spaced repetition, or notice that you've been avoiding a topic you scored poorly on.
- **No guardrails against the AI being "helpful."** LLMs are trained to be helpful, which in a learning context means they naturally drift toward explaining, clarifying, and giving answers. Fighting this requires more than a system prompt — it requires architectural decisions about how the AI is allowed to respond.

### Where the Value Must Come From

If LearnHard is just "ChatGPT with a better prompt," it loses. The value must come from things that are structurally impossible or extremely difficult to replicate with a generic AI chat:

1. **Persistent learner model** — understanding scores, phase tracking, mastery curves, session history, and multi-week learning trajectories that inform every interaction.
2. **Enforced pedagogy** — the Struggle Sequence is not a suggestion; it is a system. The product controls what the AI can and cannot do at each phase, not through prompting alone but through architecture.
3. **Principal dashboard** — teachers and trainers get visibility into learner progress, struggle patterns, and intervention opportunities. This is a product surface that doesn't exist in a chat interface.
4. **Structured content pipeline** — uploaded materials are chunked, indexed, and served to the AI in pedagogically appropriate sequences, not just dumped into a context window.
5. **Anti-drift mechanisms** — output validation, behavioral testing, and guardrails that prevent the AI from reverting to its "helpful assistant" default over the course of a long session.
6. **Scheduling and spaced repetition** — integration with the learner's calendar and cognitive load (potentially via upShift) to bring them back to topics at the right time.

### Key Questions
- Which of these differentiators are essential for v1, and which can wait? If the prototype is just a Claude Project with a good prompt, how is it different from what a student could build themselves in 10 minutes?
- Is the enforced pedagogy (structural constraints on AI behavior) enough of a differentiator on its own, or does the product need the full stack (scoring, principal visibility, scheduling) to be meaningfully better than raw AI?
- How do we validate that LearnHard actually produces better learning outcomes than a well-prompted ChatGPT conversation? What would that experiment look like?
- As AI providers add more features (memory, projects, custom GPTs, artifacts), which of LearnHard's differentiators are at risk of being commoditized? Which are durable?
- Is the real moat the pedagogy (the Struggle Sequence design) or the technology (the product that enforces it)? Could someone copy the pedagogy and implement it on top of a generic AI platform?
- If a student can get 70% of the value from a free Claude Project, is the remaining 30% worth paying for? What price point reflects the incremental value?
- Could LearnHard's value proposition shift from "better AI tutor" to "learning operating system" — the thing that ties together content, progress, scheduling, and teacher visibility in a way no single AI chat can? Is that a stronger position?
- Are there distribution advantages that matter more than feature advantages? (e.g., a school adopts LearnHard as an institutional tool — individual students wouldn't set up their own Claude Projects, but they'd use a tool the school provides.)

---

## 16. Source Material — How Does the Tool Know What to Teach From?
### The Core Problem

LearnHard's value depends on anchoring learning to specific source material — the textbook, the lecture slides, the course readings. Without source context, the AI is just quizzing the learner on its own general knowledge, which introduces hallucination risk, misalignment with what the course actually teaches, and no way to verify the learner's answers against authoritative content.

But how does that source material get into the system? Who provides it? When? And how does the tool decide which sources are relevant for a given session?

### Who Provides Sources?

**Principal-driven (top-down):**
- The teacher uploads a syllabus, textbook chapters, lecture notes, and assignment descriptions. The tool knows what to teach because the teacher told it.
- This is the cleanest model for institutional use — the teacher curates the content, and every learner in the course works from the same material.
- But it requires principal effort up front. If the teacher doesn't upload materials, the tool has nothing to work with. How much setup friction is acceptable?

**Learner-driven (bottom-up):**
- The student uploads their own materials — a PDF of chapter 5, a screenshot of lecture slides, a link to a reading.
- This is more flexible and doesn't depend on the teacher adopting the tool. A student could use LearnHard independently.
- But it puts the burden on the learner to know what they should be studying, and there's no guarantee the materials are complete or correct.

**Hybrid:**
- The principal sets up the course structure and core materials. The learner can add supplementary sources (their own notes, additional readings).
- This gives structure while allowing personalization — but adds complexity. How do principal-provided and learner-provided sources interact? Which takes precedence if they conflict?

### Should the Tool Prompt for Sources?

A key UX question: does the tool wait passively for content to be uploaded, or does it actively ask for what it needs?

- **Proactive prompting:** When a learner starts a session on a topic with no uploaded material, should the tool say "I don't have source material for this topic yet — can you upload your textbook chapter or lecture notes?" This makes the tool self-directing but could feel demanding.
- **Guided onboarding:** When a principal or learner first sets up a course, should the tool walk them through what it needs? ("Upload your syllabus and I'll identify the topics. Then upload readings for each topic as you go.")
- **Graceful degradation:** If no source material is available, can the tool still function using its general knowledge? Or does it refuse to operate without anchored content? The risk of operating without sources is that the AI teaches from its own training data, which may not match the course. The risk of refusing is that the tool is unusable until someone uploads materials.
- **Smart source detection:** Could the tool infer what sources are needed? For example, if the learner says "I'm studying chapter 7 of Intro to Algorithms by Cormen," could the tool recognize the textbook and either prompt for an upload or use its training knowledge of that widely-known text? What are the copyright implications?

### How Does the Tool Select Which Sources to Use?

Once materials are in the system, the tool needs to decide which sources are relevant for a given interaction:

- **Topic-based selection:** If the learner is studying "binary search trees," the tool should pull from the relevant chapter, not the entire textbook. This requires good content chunking and indexing. Who defines the topic-to-content mapping — the AI automatically, the principal manually, or some combination?
- **Session context:** If the learner is mid-session and asks a question that spans two topics, how does the tool decide which sources to reference? Does it pull from multiple chunks? Does it stay within the current topic's materials?
- **Source hierarchy:** If the principal uploaded a textbook chapter AND lecture slides AND a supplementary article on the same topic, which does the tool prioritize? Are they all weighted equally? Does the principal set priority?
- **Freshness and versioning:** If the principal updates a source (uploads a revised chapter, adds new lecture slides), how does the tool handle the transition? Does it use the latest version? What happens to learner progress that was based on the old version?

### Key Questions
- What is the minimum viable source setup? Can a learner start a useful session with just a single PDF upload, or does the tool need a structured course setup first?
- Should the tool be opinionated about source quality? If a learner uploads blurry screenshots of slides, should it flag that the source may be insufficient?
- How does the tool handle topics where the learner has no source material but wants to study anyway? Does it use general knowledge with a disclaimer? Refuse? Prompt for sources?
- Can the tool extract structure from a syllabus automatically — identifying topics, reading assignments, and due dates — and use that to scaffold the content pipeline?
- Should source upload be a one-time setup task or an ongoing process? (e.g., "Upload your readings each week" vs. "Upload everything at the start of the semester.")
- How does source material relate to the Guided Reading Model? Does the tool chunk uploaded content automatically for Phase 1 reading, or does the principal need to define chunks?
- If LearnHard is used without any uploaded sources (pure general-knowledge mode), is that a valid use case or an anti-pattern? Should the product support it, discourage it, or prevent it?
- Could the tool integrate directly with LMS platforms (Canvas, Learning Suite) to pull course materials automatically, eliminating the upload step entirely? Is that a v1 feature or a future integration?

---

## 17. When and How Long — Session Timing and Usage Patterns
### When Should a Learner Use LearnHard?

The product needs a clear answer to "when do I open this app?" If learners don't know when LearnHard fits into their workflow, they won't use it — or they'll use it at the wrong time and get a bad experience.

**Before class (priming):**
- The learner reads tomorrow's material through the Guided Reading Model. LearnHard chunks the reading, checks comprehension as they go, and surfaces vocabulary and key concepts.
- This maps cleanly to Phase 1. The learner shows up to lecture with familiarity, not mastery — and the lecture becomes more productive because they've already done the first pass.
- But does this actually happen? Students barely do assigned readings as-is. Does LearnHard make pre-reading more compelling, or is it just another thing to skip?

**After class (consolidation):**
- The learner just heard a lecture. They think they understand it. LearnHard's job is to find out if they actually do — assess, push back, expose gaps.
- This is the sweet spot for Phase 2 and the Struggle Sequence. The material is fresh, the learner has some initial understanding to work with, and the gaps are still close enough to the surface to find.
- This might be the highest-value use case: turning passive "I sat in lecture" into active "I can explain what I learned."

**While doing homework/assignments:**
- The learner is stuck on a problem. They open LearnHard instead of ChatGPT. Instead of getting the answer, they get pushed to think through it.
- This is where the "never explains" rule is most tested. The learner's immediate desire is to finish the assignment, not to learn deeply. Can LearnHard serve both needs — helping the learner get unstuck while still forcing struggle?
- There's a real risk here: if LearnHard feels slower than just asking ChatGPT for the answer, learners will abandon it for the faster option. How does the product handle this?

**Reviewing for exams:**
- The learner needs to revisit material from weeks ago. Phase 3 kicks in — spaced retrieval, interleaving across topics, identifying which concepts have decayed.
- This is where persistent state across sessions becomes critical. The tool needs to know what the learner has studied, when, and how well they understood it, so it can prioritize what to review.

**Independent learning (no class context):**
- A learner wants to master a topic on their own — learning a new programming language, studying for a certification, exploring a subject out of curiosity.
- There's no lecture to prime for, no assignment to complete, no exam to study for. The learner is self-directed. Does LearnHard work in this context, or is it designed primarily for structured course settings?

### How Long Should a Session Be?

The spec mentions 30-minute sessions, but this needs more thought:

**Cognitive limits:**
- Deep System 2 thinking is exhausting. Research on deliberate practice suggests focused sessions of 20-45 minutes are most productive before attention and effort degrade.
- If LearnHard is doing its job — forcing genuine struggle, not passive review — sessions will be mentally taxing. A 60-minute session might produce diminishing returns after the first 30 minutes.
- But this varies by learner, topic, and phase. Priming (Phase 1) is lighter cognitive work and could sustain longer sessions. Push Back (Phase 2) is intense and may need shorter sessions.

**Session length by phase:**
- **Phase 1 (Priming/Guided Reading):** Could be longer (30-45 minutes) since the learner is reading and doing light comprehension checks, not deep struggle.
- **Phase 2 (Struggle Sequence):** Should probably be shorter (15-30 minutes) since the cognitive demand is high. Better to do two focused 20-minute sessions than one scattered 40-minute session.
- **Phase 3 (Review/Retrieval):** Variable — quick check-ins (5-10 minutes) for spaced retrieval, longer sessions (20-30 minutes) for interleaved review across topics.

**Should the tool enforce session length?**
- Should there be a hard time limit? A soft suggestion? A warning when the learner has been going too long?
- Should the AI notice signs of cognitive fatigue (declining answer quality, increased "I don't know" responses, longer response times) and suggest ending the session?
- Or should the learner be fully in control of when to start and stop?

**Frequency:**
- How often should a learner use LearnHard for a given topic? Daily? A few times a week? Only when they have new material?
- Spaced repetition research suggests specific intervals for review (1 day, 3 days, 7 days, etc.). Should the tool prescribe a schedule, or leave it to the learner?
- If integrated with upShift, the scheduler could place LearnHard sessions into the learner's calendar at optimal intervals. But without that integration, how does the tool communicate "you should come back to this topic in 3 days"?

### Key Questions
- What is the recommended session length, and does it vary by phase, topic difficulty, or learner preference?
- Should the tool actively manage session duration (suggest breaks, end sessions, pace the interaction) or let the learner decide?
- How does the tool handle a learner who opens it for 5 minutes between classes vs. one who sits down for an hour? Are both valid usage patterns?
- Should the tool prescribe a study schedule (e.g., "Study this topic again on Thursday") or only respond when the learner initiates?
- How does the tool fit into a student's existing workflow? Does it replace existing study habits, supplement them, or restructure them?
- Is there a minimum viable session? If a learner only has 5 minutes, can the tool do something useful (a quick retrieval check, a single push-back exchange), or does it need a longer block to be effective?
- How does session timing interact with the cost model? Shorter, more frequent sessions mean more API calls with session-resumption overhead. Longer sessions mean bigger context windows and higher per-session cost. Which pattern is more cost-efficient?
- Should the tool distinguish between "I'm here to learn" sessions and "I'm stuck on a specific problem" sessions? These have very different ideal lengths and structures.

---

## 18. Adoption — Why Use This Instead of What My Class Already Gives Me?
### The Honest Problem

Students already have study tools. They have textbooks, lecture recordings, office hours, TA sessions, Quizlet, Anki, study groups, practice exams, and now ChatGPT. Most of these are free or included in tuition. Adding LearnHard to that stack means asking a student to change how they study — and people resist changing habits even when the new way is better.

If LearnHard can't answer "why should I use this instead of what I'm already doing?" in a way that a tired, busy, skeptical student finds compelling, it doesn't matter how good the pedagogy is.

### When Is LearnHard Actually Better Than Existing Options?

**When the learner thinks they understand but doesn't:**
- This is the core value proposition. Rereading notes, reviewing slides, and highlighting textbooks all feel productive but don't expose gaps. LearnHard's Struggle Sequence forces the learner to prove understanding by generating explanations, not just recognizing information.
- The problem: the learner doesn't know they're in this state. The whole point is that they THINK they understand. How does the tool convince someone to use it when their current approach feels like it's working?

**When the learner is stuck and needs help that isn't just the answer:**
- Office hours have limited availability. TAs are overloaded. ChatGPT gives the answer too easily. LearnHard occupies a unique middle ground: available 24/7, patient, and deliberately unhelpful in the way that produces learning.
- But "deliberately unhelpful" is a hard sell. The learner wants to get unstuck NOW. LearnHard's pitch is "I'll help you get unstuck in a way that means you won't get stuck on this again" — that's a future payoff, not an immediate one.

**When the subject requires deep understanding, not just memorization:**
- Flashcards and practice problems work well for factual recall. LearnHard is overkill for memorizing vocabulary or dates.
- But for courses where the exam tests whether you can APPLY concepts — write a proof, debug code, analyze a case study, synthesize arguments — shallow memorization fails and deep understanding is required. That's where LearnHard should shine.
- How does the learner know which of their courses fall into this category? Can the tool or the principal help them recognize it?

**When the learner has no one to study with:**
- Study groups are effective because explaining to peers exposes gaps. But not every student has a study group, and not every study group is productive.
- LearnHard can simulate the "explain it to me" dynamic of a good study partner — one that doesn't let you hand-wave, doesn't just nod along, and pushes back when your explanation is weak.

### When Is LearnHard NOT the Right Tool?

Being honest about this builds trust and prevents bad experiences:

- **Pure memorization tasks:** If the learner needs to memorize 200 anatomy terms, Anki is better. LearnHard shouldn't try to compete with spaced-repetition flashcard tools for raw recall.
- **When the learner needs the answer right now:** If an assignment is due in an hour and the learner is stuck, they need a solution, not a Socratic dialogue. LearnHard should acknowledge this reality rather than pretend it doesn't exist.
- **When existing class resources are sufficient:** Some courses have excellent TAs, detailed solution guides, and well-designed practice problems. LearnHard adds the most value where these resources are weak or absent.
- **When the learner isn't willing to struggle:** LearnHard requires effort. If a student just wants to passively absorb information, the tool will feel frustrating and adversarial. The learner needs to opt into the struggle.

### The Familiarity Problem

LearnHard asks learners to study in a fundamentally different way than most have ever studied. This is a major adoption barrier:

- **Most students have never been asked to struggle deliberately.** Their entire educational experience has rewarded getting the right answer quickly. LearnHard rewards the process of getting to the right answer slowly. That's disorienting.
- **The tool feels harder than alternatives.** Using LearnHard IS harder than rereading notes or asking ChatGPT. That's the point — but "this is harder on purpose" is a tough pitch. How does the product frame difficulty as a feature without sounding preachy or academic?
- **Study habits are deeply ingrained.** A student who has highlighted textbooks for 15 years won't switch to struggle-based learning because an app tells them to. What is the on-ramp? How does LearnHard meet learners where they are and gradually shift their approach?
- **The tool may feel like it's not working.** If a learner uses LearnHard for a week and their immediate quiz scores don't improve (because deep learning takes longer to manifest than surface cramming), they'll conclude it doesn't work and quit.

### Demonstrating ROI to the Learner

The learner needs to feel — not just believe intellectually — that LearnHard is worth the time and effort:

**Short-term signals (within a single session):**
- "I thought I understood this, and the tool showed me I didn't." This is the aha moment. If the learner walks away from a session having discovered a gap they didn't know they had, that's immediate, felt value.
- Can the tool make this explicit? ("You said X, but when I pushed you to explain the mechanism, you couldn't. That gap would have cost you on the exam.")

**Medium-term signals (over days/weeks):**
- Improved performance on assignments and exams that test application, not just recall.
- The learner notices they can explain concepts to classmates more clearly.
- The learner spends less total time studying because they're studying more effectively — fewer re-reads, less cramming before exams.
- Can the tool track and surface these trends? ("Your understanding score on this topic went from 4 to 7 over three sessions. Last time you studied this way, your exam score improved by 15%.")

**Long-term signals (over a semester):**
- The learner develops meta-learning skills — they start recognizing their own gaps without the tool pointing them out.
- They perform better in courses overall, not just in the one where they used LearnHard.
- They need the tool less over time (progressive independence).
- These are the hardest to demonstrate because the learner may not attribute the improvement to LearnHard. How does the product take credit without being annoying?

**Comparison framing:**
- Could the tool show the learner a direct comparison? ("You studied Chapter 5 with LearnHard and scored 85% on the exam questions. You studied Chapter 6 by rereading your notes and scored 68%. Here's the difference.")
- Is this kind of A/B framing ethical and accurate, or is it misleading? Too many variables affect exam performance to attribute the difference to one tool.

### Key Questions
- How does the product onboard a learner who has never studied this way? What is the minimum "taste" of the experience that hooks them?
- Should there be a guided first session that explicitly teaches the learner what LearnHard does and why it feels different? Or does that feel like a lecture before the product even starts?
- How does the tool handle a learner who tries it once, finds it frustrating, and wants to quit? Is there a recovery path, or do we accept that some learners won't adopt it?
- Can the principal play a role in adoption — e.g., assigning LearnHard sessions as part of the course, so learners try it before deciding whether to continue voluntarily?
- How does the product communicate "this is harder but better" without sounding condescending or preachy? What is the right tone?
- Should the tool adapt its intensity for new users — start with lighter struggle and ramp up as the learner builds trust in the process? Or does diluting the experience defeat the purpose?
- How do we measure adoption and retention? What does healthy usage look like vs. a learner who tried it and bounced?
- Is there a way to let learners compare their results with and without LearnHard, so the ROI is self-evident rather than claimed?
- What if the learner's course is poorly taught — bad lectures, unclear materials, no practice problems? Does LearnHard become MORE valuable in that context (filling gaps the course doesn't), or LESS valuable (because it depends on quality source material)?
- Should the product have a "quick win" mode for skeptical new users — a short, focused interaction that demonstrates the gap-exposure effect in 5 minutes, before asking them to commit to a full study session?

---

## 19. Response Effort — How Much Should We Ask the Learner to Write?
### The Central Tension

LearnHard's pedagogy depends on the learner generating explanations — that's the whole point of the Struggle Sequence. But there's a massive gap between what produces the best learning and what learners will actually do. A two-paragraph explanation forces deep processing. A three-word answer ("idk" / "supply and demand" / "it just works") doesn't. But if the tool demands too much writing, learners will feel like they're doing homework inside their study tool, and they'll stop using it.

This is not a minor UX detail. It determines whether the product works at all.

### The Problem with Low-Effort Responses

If the tool accepts short, low-effort answers, it undermines its own pedagogy:

- **"I don't know" as a default.** If a learner can type "idk" and the AI moves on or gives a hint, the learner has learned to extract help without struggling. The tool becomes a slower version of ChatGPT.
- **Surface-level answers that pass.** If the learner types "it's about supply and demand" and the AI treats that as a starting point, the learner may feel they've engaged when they've only produced a label, not an explanation.
- **Copy-paste from notes.** If the learner can paste a sentence from their textbook and the AI accepts it, there's no generation effect. They're retrieving from their notes, not from their understanding.
- **The tool can't assess what it can't see.** If the learner gives a 5-word answer, the AI has almost no signal about what the learner actually understands. It can't distinguish between "knows it well but is being lazy" and "genuinely doesn't understand." The quality of the AI's push back depends entirely on the quality of the learner's input.

### The Problem with Demanding Too Much

If the tool requires lengthy, detailed responses, it creates friction that kills adoption:

- **It feels like writing an essay.** Students already have enough writing assignments. If every interaction requires a paragraph, the tool feels like work, not a study aid.
- **It's slow.** Typing detailed explanations on a phone is painful. Even on a laptop, writing thoughtful responses takes time. If a 20-minute session only covers two questions because the learner spent most of it typing, the pace feels wrong.
- **It punishes learners who are early in their understanding.** A learner in Phase 1 who just read the material for the first time genuinely can't produce a detailed explanation yet. Demanding one feels unfair and discouraging.
- **It rewards verbal fluency over understanding.** A learner who writes well can produce a convincing-sounding paragraph that masks shallow understanding. A learner who understands deeply but struggles to articulate it may produce a short, halting response that the AI undervalues.

### What's the Right Bar?

The answer probably varies by phase, topic, and where the learner is in their understanding:

**Phase 1 (Priming/Guided Reading):**
- The learner is encountering material for the first time. Response effort should be LOW — short answers, multiple choice, "in your own words, what is this paragraph saying?" prompts that require a sentence or two, not an essay.
- The goal is engagement and initial comprehension, not deep generation. Demanding too much here will make learners dread the priming phase.

**Phase 2 (Struggle Sequence):**
- This is where effort must be higher — the learner needs to generate explanations, reason through problems, articulate their thinking. But how much higher?
- Should there be a minimum response length? (Feels mechanical and gameable — learners will pad with filler.)
- Should the AI assess response QUALITY rather than length? ("You said 'it increases.' Can you explain the mechanism — what causes it to increase and why?") This pushes for depth without demanding word count.
- Should the AI explicitly coach response effort? ("I need more than that to understand your thinking. Try explaining it as if you were teaching a classmate who missed the lecture.")

**Phase 3 (Review/Retrieval):**
- Quick retrieval checks can be low-effort — "What are the three types of X?" doesn't need a paragraph.
- But deeper review questions that test whether knowledge has stuck should demand more — "Explain why Y happens, and how it connects to Z."
- The effort level should match the depth of the question.

### Modality Questions

Response effort is tightly coupled to how the learner inputs their response:

- **Text only:** The current assumption. Typing is slow and effortful, which is both a feature (forces deliberate thought) and a bug (creates friction).
- **Voice input:** Could the learner speak their explanation? Talking is faster and more natural than typing. It might produce richer, more honest responses because the learner can't easily edit and polish. But it requires speech-to-text processing and changes the interaction feel significantly.
- **Structured input:** Could some interactions use structured responses instead of free text? (Drag-and-drop concept maps, fill-in-the-blank, selecting which explanation is correct and then justifying why.) This lowers effort while still requiring engagement.
- **Hybrid:** Different phases or question types could use different input modalities. Quick retrieval checks could be multiple choice. Deep understanding checks require free-text explanation.

### How to Handle Low-Effort Responses

When a learner gives a minimal response, the tool needs a strategy:

- **Reject and re-prompt:** "I need more than that. Try explaining the reasoning behind your answer." Direct, but risks feeling nagging if it happens repeatedly.
- **Probe deeper:** Accept the short answer as a starting point and ask a follow-up that requires more depth. "You said 'supply and demand.' Walk me through the mechanism — what happens when supply increases?"
- **Escalate gradually:** First response gets a gentle probe. Second low-effort response gets a more direct push. Third triggers a different approach — maybe a structured question, a different angle, or an acknowledgment that the learner might need to revisit the material.
- **Name the pattern:** "I've noticed your last few responses have been pretty short. I can't tell if you understand this well and just aren't showing your thinking, or if you're stuck. Which is it?" This is honest but might feel confrontational.
- **Adapt the question format:** If the learner won't write paragraphs, switch to questions that are harder to answer briefly. Instead of "explain X," try "what would happen if X were removed?" or "why is X necessary — what breaks without it?"

### Key Questions
- Is there a target response length or effort level for each phase, or should the AI dynamically calibrate based on the learner's behavior?
- Should the tool ever accept "I don't know" and move on, or should it always push the learner to attempt something? What if the learner genuinely has zero knowledge of a topic?
- How does the tool distinguish between a learner who is being lazy and one who is genuinely stuck and can't produce more? The intervention is different — lazy needs pushing, stuck needs scaffolding.
- Should the tool use voice input to lower the friction of generating explanations? Does speaking an explanation produce the same learning benefit as writing one?
- How do we prevent the tool from feeling like an interrogation? If every response is met with "tell me more" or "explain further," the learner may feel like nothing they say is ever good enough.
- Is there a role for non-verbal responses — diagrams, code, concept maps, worked problems — that demonstrate understanding without requiring prose?
- Should the tool explicitly teach learners HOW to respond well? ("A strong explanation includes the what, the why, and an example. Try including all three.")
- How does the effort bar change for different subjects? Explaining a math proof requires different output than explaining a historical argument. Should the tool adapt its expectations by domain?
- What is the minimum viable response that gives the AI enough signal to assess understanding and push back effectively? Is there a threshold below which the AI is guessing more than assessing?

---

## 20. Skipping Priming — Should Every Interaction Start at Phase 1?
### The Assumption Worth Questioning

The spec describes a linear progression: Phase 1 (Priming) → Phase 2 (Struggle Sequence) → Phase 3 (Review). The implicit assumption is that every topic starts with priming — the learner reads the material in guided chunks, builds familiarity with vocabulary and structure, and only then moves into the deeper struggle.

But is that always right? Sometimes the learner already has context. Sometimes they just left the lecture. Sometimes they have a specific question and priming would feel like the tool is wasting their time. If LearnHard forces every interaction through the same funnel regardless of context, it will feel rigid and slow — exactly the kind of thing that makes a student close the app and open ChatGPT instead.

### When Priming Makes Sense

Priming is valuable when the learner is encountering material for the first time and has little or no prior exposure:

- **New topic, no lecture yet.** The learner hasn't been to class on this subject. They need to read the material and build baseline familiarity before they can struggle productively. Jumping straight to push-back questions would be frustrating and unproductive.
- **Dense or technical material.** Some content — advanced mathematics, legal texts, scientific papers — requires careful reading before the learner can even form an opinion to be pushed back on. Priming helps them parse the material.
- **Large knowledge gap.** If the learner's understanding score on a topic is very low (or nonexistent), they need the scaffolding that priming provides. You can't do a Socratic dialogue about something the learner has zero exposure to.

### When Priming Gets in the Way

There are common scenarios where forcing Phase 1 would actively hurt the experience:

- **The learner just came from lecture.** They sat through 50 minutes on this topic. They have context, vocabulary, and initial impressions. Making them read through the material again in guided chunks is redundant. They should go straight to Phase 2: "What did you learn today? Explain it to me."
- **The learner has a specific question.** "I don't understand why recursion needs a base case." This learner doesn't need to be primed on recursion from scratch — they need targeted push-back on the specific concept they're confused about. Priming the whole topic would bury the thing they actually need.
- **Returning to a topic they've studied before.** If the learner scored a 6 on binary trees last week and is coming back, they don't need Phase 1 again. They need Phase 3 retrieval or Phase 2 push-back on the gaps that remain.
- **The learner is advanced.** A CS student studying data structures who already knows arrays and linked lists doesn't need priming on "what is a data structure." The tool should detect existing knowledge and skip ahead.
- **Time-constrained sessions.** If the learner has 10 minutes between classes, spending 5 of those on priming for a topic they partially understand is a poor use of time. Better to jump to a quick retrieval check or a focused push-back exchange.

### How Does the Tool Decide?

This is the hard design question. The tool needs to determine, at the start of an interaction, what the learner needs right now:

**Signal 1: Prior session data.**
- If the tool has understanding scores and session history for this topic, it can skip priming for topics the learner has engaged with before. A learner with a score of 5 doesn't need Phase 1 — they need Phase 2 push-back or Phase 3 review.
- But what if they scored a 5 three weeks ago and haven't touched the topic since? Has their knowledge decayed enough that priming is useful again? How does the tool model knowledge decay?

**Signal 2: The learner's opening message.**
- "I want to study chapter 7" → probably needs priming if it's a new topic.
- "I just came from the algorithms lecture and I'm confused about Big O" → skip priming, go to targeted struggle.
- "Can you quiz me on what we covered last week?" → skip to Phase 3 retrieval.
- "I don't understand the difference between TCP and UDP" → skip priming on networking basics, focus the push-back on this specific comparison.
- The AI should read the learner's intent and calibrate, not force a fixed sequence.

**Signal 3: A quick assessment probe.**
- Instead of assuming whether to prime, the tool could start with a fast check: "Before we dig in — what do you already know about [topic]?" Based on the quality of the response, the tool routes to the right phase.
- This adds one exchange to the start of every session but avoids the bigger cost of mis-routing (priming someone who doesn't need it, or struggling someone who isn't ready).

**Signal 4: Principal configuration.**
- The teacher might know that this week's material is brand new and all students need priming. Or that this is a review week and everyone should go straight to retrieval. Could the principal set phase guidance per topic or per week?

### Types of Questions and Interactions

Not every interaction is "study a topic from the beginning." The tool needs to recognize different interaction types and route accordingly:

- **"Study this topic"** — The learner wants a full learning session. May need priming if new, or may skip to struggle/review if returning. This is the default flow the spec describes.
- **"I have a specific question"** — The learner is confused about one thing. The tool should focus narrowly on that question — assess their understanding of it, push back, and resolve it. Priming the whole surrounding topic would be wasteful.
- **"Quiz me"** — The learner wants retrieval practice. Skip to Phase 3. No priming, no struggle sequence — just test what they remember and push back on gaps.
- **"Help me with this problem"** — The learner has a homework problem or exercise. The tool should understand the problem, assess the learner's approach, and push back on their reasoning. This may or may not require priming depending on whether the learner has context.
- **"I want to review for the exam"** — The tool should prioritize topics with low or decayed understanding scores, mix questions across topics (interleaving), and focus on retrieval. Priming would be inappropriate here.
- **"I just read this — test my understanding"** — The learner has already done their own priming (read the textbook, watched the lecture). The tool should jump straight to assessment and push-back.

### The Risk of Always Cutting to the Chase

There's a reason priming exists. Skipping it carries risks:

- **Overconfident learners skip what they need.** A learner who says "I already know this, just quiz me" may have a shallow understanding that priming would have revealed. If the tool always lets learners skip ahead, some will skip past the struggle they need most.
- **The Guided Reading Model loses its value.** If most sessions skip Phase 1, the carefully designed reading experience — chunked material, comprehension checks, vocabulary building — rarely gets used. Is that okay, or is Phase 1 a core part of the product?
- **The AI has less context.** Priming gives the AI a chance to observe how the learner processes the material from scratch. Skipping it means the AI has less signal about where the learner's gaps are, especially for new topics.

### Key Questions
- Should the default be "start with priming" (and let learners skip it) or "start with assessment" (and route to priming only if needed)?
- How does the tool handle a learner who always skips priming and then struggles badly in Phase 2? Should it learn to override the learner's preference and insist on priming?
- Is Phase 1 really a separate phase, or is it just the first part of Phase 2? Could priming be woven into the struggle sequence rather than being a distinct step — e.g., the AI introduces a concept chunk, immediately asks the learner to engage with it, and pushes back in the same interaction?
- Should the tool support "micro-priming" — a 30-second quick orientation ("Here's the key vocabulary for this section: X, Y, Z. Ready?") that's lighter than full Phase 1 but gives the learner enough to engage?
- How does the tool handle a learner who comes in with partial knowledge — they know some parts of a topic but not others? Does it prime only the unknown parts? How does it detect which parts are unknown without a full assessment first?
- Can the learner explicitly choose their entry point? ("I want to start from scratch" vs. "I've read the material, test me" vs. "I have a specific question.") Or is that too much metacognitive burden — should the tool figure it out?
- How does this interact with the principal's control? Can a teacher mandate Phase 1 for all students on a new topic, even if a student thinks they don't need it?

---

## 21. AI Response Length — Should the Tool Always Respond in Full Paragraphs?
### The Default AI Problem

LLMs are verbose by default. They write in complete paragraphs, add qualifiers, restate what you said, and pad responses with structure and transitions. This is fine for a blog post. It's terrible for a learning conversation.

When a student is in the middle of a focused struggle — thinking hard, trying to articulate an idea, working through confusion — a wall of text from the AI breaks the flow. The learner has to stop thinking about the concept and start parsing the AI's response. Long responses also shift the dynamic: the AI is doing most of the talking, and the learner becomes a reader instead of a thinker. That's the opposite of what LearnHard is supposed to do.

### When Brevity Is Better

Many of the most effective teaching moments are short:

- **A single pointed question.** "Why?" or "What happens if the input is negative?" or "You said it 'increases' — increases relative to what?" These are sharp, focused, and force the learner to think without giving them anything to hide behind.
- **A short acknowledgment followed by a redirect.** "That's closer. Now explain why that's the case, not just that it is." Two sentences. The learner knows they're on the right track but not done.
- **A brief challenge.** "Your classmate says the answer is the opposite. Who's right and why?" One sentence that reframes the entire problem.
- **A nudge.** "Think about what happens at the boundary." Seven words that give the learner a direction without doing the thinking for them.
- **Feedback on what's missing.** "You explained the what but not the why." The learner immediately knows where to focus.

These interactions feel like a conversation with a sharp professor, not like reading a textbook. They're fast, they keep the learner in the driver's seat, and they maintain momentum.

### When Longer Responses Are Appropriate

Brevity isn't always right. Some moments call for more from the AI:

- **Phase 1 priming.** When the AI is presenting material for guided reading — introducing a passage, defining vocabulary, setting up context — it needs enough space to do that well. Priming is one of the few times the AI should be doing most of the talking.
- **Complex analogies.** When the AI constructs an analogy to bridge from the learner's expertise to a new concept, the analogy may need a few sentences to land. A rushed analogy is worse than no analogy.
- **Session transitions.** When the AI is summarizing progress, transitioning between topics, or wrapping up a session, a slightly longer response provides useful structure and closure.
- **Explaining the rules (meta-moments).** If the learner is confused about why the tool won't just give them the answer, a brief but clear explanation of the approach ("I'm not going to explain this to you — my job is to help you figure it out. Let's try a different angle.") needs enough words to be respectful and clear.
- **Scoring feedback.** When the AI delivers an understanding score with justification, the learner deserves enough detail to understand why they got that score and what the gaps are.

### The Conversational Rhythm

The best teaching conversations have a rhythm: short exchanges when the learner is actively thinking, longer exchanges at transition points or when the AI needs to set something up. LearnHard should mirror this:

- **During push-back:** Mostly short. One question, one challenge, one redirect. Keep the ball in the learner's court. The AI's job is to volley, not to monologue.
- **During assessment:** Medium. The AI needs to acknowledge what the learner said, identify what's strong and what's missing, and pose the next question. This might be 2-4 sentences.
- **During priming and transitions:** Longer. The AI is setting the stage. But even here, it should break content into digestible pieces rather than delivering a lecture.
- **During quick retrieval (Phase 3):** Very short. "What are the three properties of X?" → learner answers → "You got two. What's the third?" This should feel rapid-fire, not essay-style.

### The Risk of Being Too Brief

There's a floor below which brevity becomes unhelpful:

- **The learner feels dismissed.** If the AI consistently responds with one-word or one-sentence replies, the learner may feel like the tool isn't engaged or isn't providing value. There's a difference between "sharp and focused" and "terse and cold."
- **Ambiguity.** A very short response can be misinterpreted. "Why?" could mean "why does that happen physically?" or "why do you think that's the right answer?" or "why does that matter?" Context matters, and sometimes a few extra words prevent confusion.
- **The learner doesn't know what to do next.** If the AI says "Think about that more" with no direction, the learner may spin in circles. Even brief responses should give the learner something to work with — a direction, a constraint, a specific angle to consider.

### Key Questions
- Should there be explicit guidelines for response length by interaction type? (e.g., push-back questions max 2 sentences, priming up to a paragraph, scoring feedback 3-5 sentences.)
- How does the AI decide in the moment whether to be brief or expansive? Is this a prompt engineering challenge, a system-level configuration, or something the learner/principal controls?
- Should the learner be able to set a preference? ("I prefer short, direct responses" vs. "I like more explanation.") Does accommodating preferences undermine the pedagogy?
- How do we test and measure response length in practice? If the average AI response is 150 words when it should be 30, that's a prompt engineering problem. What is the target distribution?
- Does the UI/UX affect how length is perceived? A 50-word response feels long in a chat bubble but short in a text block. Should the interface design reinforce brevity (chat-style) or accommodate longer responses (document-style)?
- Should the AI mirror the learner's effort? If the learner writes a thoughtful paragraph, the AI gives a substantive response. If the learner writes three words, the AI keeps it short too. Or does the AI always model the level of engagement it wants to see?
- How does brevity interact with the "never explains" rule? Long AI responses risk drifting into explanation. Short, question-focused responses naturally stay on the right side of the line. Is brevity itself a guardrail?
- Could the tool use formatting — bullet points, bold key phrases, whitespace — to make longer responses feel more scannable and less like a wall of text, when length is genuinely needed?

---

## 22. upShift Integration — Scheduling "Ramp Up" Sessions Before Tasks
### The Idea

upShift's momentum system schedules short blocks to keep all of a student's plates spinning — academics, health, spirituality, family. It evaluates what needs attention, advances due dates to create buffer, and schedules momentum blocks in priority order.

Here's the connection to LearnHard: many of those tasks — assignments, projects, exam prep — require foundational knowledge the student doesn't have yet. A student can't write a good essay on the French Revolution if they haven't internalized the key concepts. They can't start a coding assignment if they don't understand the data structures it requires. They sit down during their scheduled momentum block, stare at the task, and either procrastinate or produce shallow work because the prerequisite understanding isn't there.

**What if upShift could detect that a task requires foundational learning and schedule a LearnHard "ramp up" session before the work block?**

Instead of: `Monday 2pm — Start CS 260 React assignment`

It becomes: `Monday 2pm — LearnHard: ramp up on React component lifecycle (20 min)` → `Monday 2:20pm — Start CS 260 React assignment`

The ramp-up session primes the student on the concepts they'll need, exposes gaps in their understanding, and puts them in a position to actually do the work when the momentum block starts. The assignment block becomes productive instead of frustrating.

### How This Maps to the Spinning Plates Model

In upShift's framework, a plate that needs spinning might be "CS 260 assignment due Thursday." Currently, upShift would schedule a momentum block to start working on it. But "start working on it" assumes the student is ready to work — that they have the foundational knowledge to make progress.

LearnHard ramp-up sessions add a preparatory layer:

1. **upShift identifies** that the CS 260 assignment is approaching and needs momentum.
2. **upShift checks** (via LearnHard data) whether the student has sufficient understanding of the prerequisite concepts.
3. **If not,** upShift schedules a LearnHard ramp-up session before the work block — focused specifically on the concepts needed for that assignment.
4. **The student does the ramp-up** — a focused Phase 1/Phase 2 session on the relevant material. Not a full deep-learning session, but enough to build the foundation needed to start the task.
5. **The student transitions to the work block** with the concepts fresh, gaps identified, and enough understanding to be productive.

This turns upShift's momentum blocks from "try to do the thing" into "prepare, then do the thing" — which aligns with the System 2 priming that both products are built around.

### What "Ramp Up" Means Specifically

A ramp-up session is not a full LearnHard learning session. It's shorter, more targeted, and oriented toward a specific upcoming task:

- **Scope:** Only the concepts needed for the specific task. If the assignment is about React hooks, the ramp-up covers hooks — not all of React, not the full chapter, just what's needed.
- **Depth:** Enough to get started, not enough to master. The goal is to move the student from "I can't even begin" to "I know enough to start working and learn more as I go." Maybe that's a score of 4-5, not 7-8.
- **Duration:** Short — 10-20 minutes. This is a warm-up, not the workout. It should fit naturally before a momentum block without eating into the work time.
- **Phase:** Likely Phase 1 (priming) with light Phase 2 (quick assessment to confirm the student grasps the basics). Full Struggle Sequence depth would take too long for a ramp-up.

### How Does the System Know What Concepts a Task Requires?

This is the hard technical question. For upShift to schedule a ramp-up, it needs to know what foundational concepts an assignment depends on:

**From the assignment description:**
- If the assignment says "implement a binary search tree," the system can infer that the student needs to understand binary trees, nodes, insertion, traversal, etc.
- This requires the system to parse assignment descriptions and map them to concepts — either through AI analysis of the assignment text, or through a concept taxonomy defined by the principal.

**From the course structure:**
- If the principal has set up the course in LearnHard with topics and source materials, the system could map assignments to topics. "Assignment 5 covers chapters 7-8" → the ramp-up pulls from chapters 7-8 materials.
- This requires principal configuration but produces reliable mappings.

**From the student's history:**
- If the student has LearnHard scores for related topics, the system knows which prerequisites they're weak on. A student who scored 7 on arrays but 3 on recursion, facing an assignment that requires both, gets a ramp-up focused on recursion.
- This requires enough prior LearnHard usage to have meaningful scores.

**From AI inference:**
- The AI could analyze the assignment, identify required concepts, cross-reference the student's understanding scores, and generate a ramp-up plan dynamically.
- This is the most flexible but also the most error-prone — what if the AI misjudges which concepts are needed?

### The Feedback Loop

The integration creates a powerful feedback loop between the two products:

- **upShift tells LearnHard** what the student needs to learn and when — driven by real deadlines and task priorities.
- **LearnHard tells upShift** what the student knows and doesn't know — understanding scores inform how much ramp-up time to schedule.
- **Task performance feeds back** — if the student breezes through the assignment after a ramp-up, the system learns that the ramp-up was well-calibrated. If they still struggle, maybe more prep time is needed next time.
- **Over time,** the system learns the student's patterns — which subjects they need more ramp-up for, how much prep time translates to productive work time, and whether they're building independence or staying reliant on ramp-ups.

### Risks and Tensions

**Ramp-up as procrastination:**
- A student could use "I need to ramp up first" as an excuse to avoid starting the actual work. The ramp-up feels productive but delays the real task. How does the system prevent ramp-up sessions from becoming a way to avoid struggle with the assignment itself?

**Over-scheduling:**
- If every task gets a ramp-up session, the student's day fills with prep work and they never get to the actual tasks. How does the system decide which tasks warrant ramp-ups and which ones the student can just start?

**Dependency on both products:**
- This integration makes LearnHard and upShift more valuable together but also more complex. Does this coupling help adoption (you get both, they work together) or hurt it (you have to use both for either to work well)?

**Ramp-up depth vs. time pressure:**
- If an assignment is due tomorrow, there's no time for a leisurely ramp-up. Does the system compress the ramp-up to bare essentials? Skip it entirely? The tension between "you need to understand this first" and "you need to submit this tonight" is real.

### Key Questions
- Is this a core feature of both products or a future integration? Does the prototype need to demonstrate this, or is it enough to design for it?
- How tightly coupled should upShift and LearnHard be? Can they function independently, with the integration as an optional enhancement? Or does the ramp-up concept require deep integration from the start?
- Who decides whether a task needs a ramp-up — the system automatically, the student, or the principal? What if the student thinks they don't need one but the system disagrees?
- How does the ramp-up interact with the student's agency? upShift is designed as a coach, not a boss. Does scheduling a mandatory ramp-up before a task feel like support or like micromanagement?
- What is the minimum data the system needs to schedule useful ramp-ups? Can it work with just an assignment description and a syllabus, or does it need a full concept taxonomy and extensive prior LearnHard scores?
- How does this work for tasks outside academics — the "life plates" in upShift (health, family, spirituality)? Does a spiritual study session get a LearnHard ramp-up on the assigned reading? Or is the integration strictly academic?
- Could ramp-ups replace traditional studying entirely for some students? Instead of separate "study time" and "work time," the student just does ramp-ups before every task and learns through the cycle of preparing and doing. Is that a valid learning pattern or a shortcut that undermines deep learning?
- How does the system handle a task that requires concepts the student hasn't encountered at all — not low scores, but zero exposure? A 15-minute ramp-up can't teach a concept from scratch. Does the system schedule a longer LearnHard session instead, or flag to the student that they need to attend lecture / read the chapter first?

---

## 23. Guessing Into the Void — When Should the Tool Stop Asking Learners to Generate?
### The Problem

The spec's core principle is that learners must generate understanding, not receive it. The AI never explains — it pushes the learner to figure things out through questions, analogies, and Socratic pressure. This works beautifully when the learner has SOME foundation to work from. They know something, it's incomplete or wrong, and the struggle refines it into real understanding.

But what happens when the learner has nothing? When the concept is genuinely new, the terminology is unfamiliar, and asking them to guess is like asking them to guess the plot of a book they've never heard of? At that point, "What do you think X means?" isn't productive struggle — it's just a random guess followed by the learner feeling stupid.

There is a real difference between:
- **Productive generation:** The learner has partial knowledge and the act of trying to articulate it exposes gaps, builds connections, and deepens understanding. This is the generation effect. It works.
- **Empty generation:** The learner has zero context and is fabricating an answer to satisfy the tool. They're not retrieving or connecting — they're inventing. The guess is random, the learner knows it's random, and the experience feels pointless.

### When Guessing Helps (Even When Wrong)

Research on the "pre-testing effect" and "productive failure" shows that guessing before learning can actually improve retention — even when the guess is wrong. The theory is that the act of guessing activates relevant schemas, creates curiosity about the right answer, and makes the subsequent learning more memorable because the learner has a prediction to compare against.

This means there IS value in asking a learner to guess, even when they'll be wrong:
- "Before you read this section, what do you THINK 'amortized time complexity' means?" — the learner guesses, gets it wrong, then reads the material with heightened attention because they want to see how their guess compares.
- "Why do you think the economy crashed in 2008? Just your intuition." — the learner produces a naive theory, then encounters the real explanation with a framework to hang it on.

But this works because the learner has adjacent knowledge to draw on. They know what "time complexity" means, so "amortized" isn't a total blank — it's a stretch. They know something about economics, so they can form a plausible (if wrong) theory. The guess is grounded in SOMETHING.

### When Guessing Hurts

The productive failure research also has boundaries. Guessing stops being useful when:

- **The learner has no adjacent knowledge at all.** If a student who has never taken a biology class is asked "What do you think the Krebs cycle does?", they have nothing to draw on. The guess is pure noise. It doesn't activate schemas because there are no schemas to activate.
- **Repeated wrong guesses erode confidence.** If the learner guesses wrong five times in a row, they stop feeling like they're struggling productively and start feeling like the tool is setting them up to fail. The emotional experience matters — frustration is productive up to a point, but humiliation is never productive.
- **The guess becomes a performance.** If the learner knows they're going to be wrong and the tool knows they're going to be wrong, the exchange becomes theater. The learner writes something to satisfy the prompt, not because they're genuinely trying to figure it out. This is the opposite of authentic engagement.
- **Time cost with no learning payoff.** If the learner spends 5 minutes crafting a guess about something they have zero context for, and the guess provides no useful signal to the AI and no useful learning to the student, those 5 minutes were wasted. The same time spent reading the material would have been more productive.

### The Calibration Challenge

The tool needs to calibrate how much guessing to demand based on how much the learner can reasonably generate:

**High prior knowledge (score 4+):**
- Heavy generation demands are appropriate. The learner knows enough to produce meaningful explanations. Push back hard, demand reasoning, challenge weak answers. This is the sweet spot for the Struggle Sequence.

**Some prior knowledge (score 1-3):**
- Moderate generation. The learner can guess with some grounding. Pre-testing style questions ("What do you think this means?") are productive because the learner has adjacent knowledge. But extended push-back on a bad guess is counterproductive — acknowledge, redirect, and build.

**Zero prior knowledge (no score, first exposure):**
- Minimal generation demands. The learner genuinely can't produce anything meaningful. This is where priming (Phase 1) should dominate. Let them read, build familiarity, and THEN ask them to generate.
- A single pre-test question ("Before we start — what do you think X is about?") can be useful for activating curiosity and setting a baseline. But don't push back on the answer. Don't ask them to try again. Take the guess, note it, and move into the material.

### What Should the Tool Do Instead of Asking for Guesses?

When the learner doesn't have enough knowledge to generate productively, the tool has alternatives:

- **Present and then ask.** Give the learner a passage to read, then ask them to explain it in their own words. This is generation, but grounded in material they just read — not pulled from nothing.
- **Offer choices instead of open-ended questions.** "Which of these three explanations do you think is closest to correct, and why?" This gives the learner something to reason about even when they can't generate from scratch.
- **Ask about adjacent knowledge.** Instead of "What is X?", ask "What do you already know about [related concept]?" This grounds the conversation in what the learner HAS, not what they don't.
- **Use analogy as a bridge.** "X is similar to something you've seen before in [learner's expertise area]. What do you think the connection might be?" This leverages the personalized analogical learning to make generation possible even for new concepts.
- **Acknowledge the gap directly.** "This is brand new to you, so I'm not going to ask you to guess. Let's read through the material together and then I'll check what stuck." Honest, respectful, and avoids the theater of empty guessing.

### The Emotional Design Question

This isn't just a pedagogical question — it's an emotional one. How the tool handles "I don't know" moments defines whether the learner feels safe or judged:

- If the tool always pushes ("Come on, just try") when the learner genuinely can't, the learner learns that saying "I don't know" is not accepted. They'll start making up answers to avoid the push-back, which defeats the purpose.
- If the tool accepts "I don't know" too easily, the learner learns that saying "I don't know" gets them off the hook. They'll default to it even when they could generate something.
- The tool needs to distinguish between "I don't know and genuinely can't" (respond with scaffolding) and "I don't know and don't want to try" (respond with encouragement and gentle push). This is hard. Even human teachers struggle with it.

### Key Questions
- How does the AI determine whether a learner has enough prior knowledge to make guessing productive? Is it based on understanding scores, session history, the learner's self-report, or real-time assessment of their first response?
- Should there be a maximum number of unsuccessful generation attempts before the tool changes strategy? (e.g., after two guesses that show zero understanding, switch from push-back to priming.)
- Is a single pre-test guess always valuable (for the curiosity/prediction effect), even when the learner knows nothing? Or does it depend on the topic and the learner?
- How does the tool communicate "it's okay that you don't know this yet" without undermining the expectation of struggle? The learner needs to feel safe not knowing, while also understanding that they'll be expected to generate once they have enough context.
- Should the principal be able to flag topics as "completely new — start with priming, not generation"? Would that help the tool calibrate, or is it unnecessary if the AI can detect this itself?
- Does the answer change by subject? In math, a student might reasonably guess at a pattern or formula based on adjacent knowledge. In history, guessing why an event happened requires contextual knowledge they may not have. Should the tool's guessing demands be subject-aware?
- How does this interact with the "never explains" rule? If the learner can't generate and the tool won't explain, what happens? Is this the scenario where the tool must break its own rule, or where it routes to priming, or where it escalates to the principal?
- Could the tool use the quality of the learner's guess as a diagnostic? A guess that's wrong but shows reasoning ("I think amortized means averaged over time because 'amortize' sounds like it's about spreading something out") signals adjacent knowledge. A guess that's random ("I have no idea, maybe it's about memory?") signals zero context. Can the AI reliably distinguish these?

---

## 24. Learner-Initiated Questions — Should the Tool Allow Distractions?
### The Tension

LearnHard is designed to drive a structured learning sequence. The AI has a plan: it's working through a topic, assessing understanding, pushing back, progressing through phases. It knows where the learner is and where they need to go next.

But learners don't think in sequences. They think in tangents. Mid-session, a learner might ask:

- "Wait, what does 'idempotent' mean? I keep seeing that word."
- "How does this relate to what we learned last week about databases?"
- "Can you explain the difference between TCP and UDP? I know this is off-topic but I've been confused about it."
- "Why do we even need to learn this?"
- "What's the best way to set up my development environment for this?"

Some of these are deeply relevant to the learning. Some are tangential. Some are attempts to derail the struggle. The tool needs a strategy for all of them.

### When Learner Questions Are Valuable

Not every question is a distraction. Some are signs of exactly the kind of thinking LearnHard wants to encourage:

- **Connecting concepts.** "How does this relate to X?" shows the learner is building a mental model, not just absorbing isolated facts. This is high-quality thinking and the tool should engage with it — even if it's technically off the current topic.
- **Identifying prerequisite gaps.** "Wait, I don't understand Y and I think I need it to understand this." The learner has correctly diagnosed a gap. Ignoring it and pushing forward on the current topic would be counterproductive. The tool should address the prerequisite, then return.
- **Genuine curiosity.** "Why does this work that way?" is a learner leaning into the material, not away from it. Even if the question goes beyond the current scope, the curiosity is the engine of learning. Shutting it down feels wrong.
- **Meta-questions about the learning process.** "Why are you asking me this instead of just telling me?" is a legitimate question about the product's approach. Answering it (briefly) builds trust and helps the learner engage with the method.

### When Learner Questions Are Distractions

Some questions pull the session off track in ways that hurt learning:

- **Topic-hopping to avoid struggle.** A learner who is stuck on recursion and suddenly asks about CSS styling is probably trying to move to more comfortable ground. The question isn't wrong, but the timing reveals avoidance.
- **Asking the tool to explain (backdoor to answers).** "Can you just explain how this works?" is a direct attempt to bypass the struggle. The tool's response here is critical — it needs to redirect without being dismissive.
- **Tangents that burn session time.** A 5-minute detour about a loosely related concept eats into a 20-minute session. Even if the tangent is interesting, the learner came to study binary trees, not networking protocols.
- **Questions the tool shouldn't answer.** "What's the answer to question 3 on the homework?" is not a learning question. "Can you write this function for me?" is not struggle.

### Possible Strategies

**Strict: Stay on track, defer everything else.**
- The tool acknowledges the question but doesn't engage: "Good question — let's come back to that after we finish this topic. Right now, tell me why the recursive case needs to reduce the problem size."
- Pros: Preserves session focus, prevents avoidance tactics, keeps the AI in control of the sequence.
- Cons: Feels rigid and controlling. Kills genuine curiosity. The learner may feel unheard.

**Flexible: Engage briefly, then redirect.**
- The tool addresses the question with a short response (1-2 sentences) and then steers back: "Idempotent means an operation that gives the same result no matter how many times you run it. Good instinct to ask — now back to our question: why does this function need a base case?"
- Pros: Respects the learner's curiosity, clears the mental blocker so they can re-focus, feels conversational.
- Cons: Risks the "never explains" rule if the brief answer is too helpful. The learner may learn that asking tangential questions is a way to extract explanations.

**Adaptive: Judge the question's relevance and intent.**
- The tool evaluates each question: Is it related to the current topic? Is it a prerequisite gap? Is it avoidance? Is it genuine curiosity? And responds accordingly:
  - Related prerequisite → address it, then return.
  - Genuine curiosity, on-topic → engage and weave it into the session.
  - Genuine curiosity, off-topic → acknowledge, defer, and optionally note it for a future session.
  - Avoidance → name it gently and redirect. "I notice you're shifting away from the topic we're working on. Let's stick with this — what's making it hard?"
- Pros: Most natural, most effective, mirrors what a good human teacher does.
- Cons: Hardest to implement. Requires the AI to reliably judge intent, which is difficult even for humans.

**Learner-controlled: Let them choose.**
- Give the learner a way to flag their own question: "tangent" vs. "I need this to continue." If they say it's a tangent, the tool defers it. If they say it's blocking, the tool addresses it.
- Pros: Respects learner agency, reduces the AI's burden of intent-detection.
- Cons: Learners may not accurately self-assess. A learner who is avoiding struggle will flag their avoidance question as "blocking."

### The "Parking Lot" Concept

One approach from classroom teaching: maintain a "parking lot" of questions that come up during the session but aren't addressed immediately.

- The tool could say: "Great question — I'm adding that to our list. We'll come back to it after we finish this section."
- At the end of the session (or at a natural break), the tool revisits the parked questions: "You asked earlier about idempotency. Now that you understand pure functions, want to take a stab at what idempotent means?"
- This turns distractions into future learning moments. The parked question becomes a hook for the next topic or the next session.
- It also gives the tool data about what the learner is curious about, which could inform future session planning.

### Questions That Reveal the Real Gap

Sometimes a "distracting" question is actually the most important signal in the session:

- A learner studying sorting algorithms who asks "Wait, how do arrays actually work in memory?" has just revealed that they're missing a foundational concept. Pushing forward on merge sort without addressing this is building on sand.
- A learner studying macroeconomics who asks "What's the difference between real and nominal GDP?" during a session on monetary policy has identified a prerequisite gap that will undermine everything else.
- The tool needs to recognize when a tangent question is actually a diagnostic. The learner didn't ask because they're bored — they asked because they hit a wall they can't articulate directly.

### Key Questions
- Should the tool's tolerance for tangents vary by phase? (Phase 1 priming might allow more exploration; Phase 2 struggle should be more focused; Phase 3 review could allow connections across topics.)
- How does the tool distinguish between a question that reveals a prerequisite gap and one that's genuine avoidance? Both might look the same on the surface ("Can we talk about something else?").
- Should the tool track patterns of distraction? If a learner consistently asks off-topic questions when the material gets hard, that's a behavioral signal worth surfacing — to the learner, to the principal, or both.
- Is the parking lot concept worth building into the product, or is it over-engineering? Would learners actually come back to parked questions, or would the list just grow and be ignored?
- How does the "never explains" rule interact with tangent questions? If the learner asks a tangent question, and the tool gives a brief factual answer to clear the blocker, is that explaining? Or is it only a violation when the explanation is about the core topic being studied?
- Should the tool ever initiate tangents? If the AI notices a connection between the current topic and something the learner studied before, should it bring it up? ("This is related to what you learned about X last week — do you see the connection?") Or does that break focus too?
- What if the learner's question is better than the AI's planned next question? A student who asks "But what happens if the input is null?" might be demonstrating deeper thinking than the AI's scripted push-back. Should the tool abandon its plan and follow the learner's thread?
- How does this interact with time-constrained sessions? If the learner only has 15 minutes, even a valuable tangent is expensive. Should the tool be stricter about focus in short sessions?

---

## 25. Information Leakage — How Do We Prevent the Tool from Giving Away Answers?
### Why This Is Harder Than It Sounds

The spec says the AI should never explain and never give answers. That sounds simple as a rule. In practice, it's extremely difficult because LLMs leak information constantly, in ways that are subtle and hard to catch:

- **The question itself reveals the answer.** "You said the time complexity is O(n). But think about what happens when you divide the problem in half each time — what complexity does that suggest?" The learner doesn't need to think. The AI just told them it's O(log n).
- **Analogies give it away.** "Think of it like a phone book — you don't read every page, you open to the middle and go left or right." The learner now knows the algorithm is binary search, even if the AI never said "binary search."
- **Narrowing questions eliminate options.** "It's not O(n) and it's not O(n²). What's left?" The learner doesn't need to understand complexity — they just need to remember the list of common Big O notations and pick the remaining one.
- **Correction implies the answer.** "Not quite — you're close, but the issue is with the base case." Now the learner knows exactly where to look. They don't need to diagnose the problem themselves.
- **Tone and enthusiasm signal correctness.** "Interesting! Tell me more about that." vs. "Hmm, are you sure about that?" The learner quickly learns that enthusiasm means they're right and hesitation means they're wrong, and they use tone as a compass instead of understanding.
- **The push-back sequence itself narrows the space.** Each Socratic question eliminates wrong answers and constrains the space of possible right answers. After enough questions, there's only one answer left — not because the learner figured it out, but because the AI's questions cornered them into it.

### Types of Information Leakage

**Direct leakage (the AI gives the answer):**
- This is the obvious case and the easiest to prevent. The AI straight-up says "The answer is X." Good prompt engineering and output filtering can catch most of this.
- But it also includes near-direct leakage: "The concept you're looking for starts with 'poly-' and relates to having many forms." That's not saying "polymorphism" but it might as well be.

**Structural leakage (the question format reveals the answer):**
- "You said there are two types. Actually there are three. What's the third?" — the learner now knows to search for a third type, which is most of the work.
- "You're right about the first part. Now what happens AFTER the base case returns?" — the learner knows their first part is correct and can focus narrowly on the next step.
- The AI's questioning structure creates a scaffold that carries the learner to the answer without them doing the cognitive work of figuring out the structure themselves.

**Analogical leakage (the analogy does the thinking):**
- A well-chosen analogy can illuminate a concept. But a TOO-well-chosen analogy hands the learner the answer wrapped in a metaphor.
- "Think of inheritance like a family tree — children inherit traits from parents." The learner doesn't need to understand OOP inheritance; they just map the analogy directly and produce the right-sounding explanation.
- The line between "analogy that helps understanding" and "analogy that replaces understanding" is thin.

**Sequential leakage (accumulated hints converge on the answer):**
- Any single hint might not give away the answer. But hint 1 + hint 2 + hint 3 might make it obvious.
- The AI needs to track what it has already revealed across the conversation and model how much information the learner could derive from the accumulated hints — not just from the current question in isolation.

**Negative leakage (telling the learner what's wrong):**
- "That's not right" is fine. "That's not right because you're confusing X with Y" narrows the problem space dramatically.
- Even "You're on the right track" is information — it tells the learner their approach is valid and they should continue down this path instead of reconsidering.

### The Fundamental Paradox

LearnHard's pedagogical tools — Socratic questioning, analogies, push-back — are all forms of guided reasoning. Guided reasoning inherently provides information. The AI can't ask a useful question without that question containing some signal about what the answer might be.

This means **zero leakage is impossible.** Every interaction leaks some information. The question isn't "how do we prevent all leakage" but "how do we ensure the learner still has to do the hard cognitive work, even with the information the AI provides?"

The goal is that the AI's questions and hints provide *direction* without providing *destination.* The learner should know roughly where to look, but still have to do the looking themselves. The danger is when the AI provides so much direction that looking becomes trivial.

### Strategies for Minimizing Leakage

**Ask open-ended questions instead of narrowing ones:**
- "Explain how this algorithm works" leaks less than "What happens when you divide the array in half?"
- "What do you think is going on here?" leaks less than "Is the problem in the loop or the base case?"
- Open questions force the learner to generate the structure of their answer, not just fill in a blank.

**Let the learner be wrong longer:**
- The instinct to correct ("Not quite — think about...") leaks information. Instead, let the learner develop their wrong answer more fully: "Okay, walk me through that. If it works the way you're describing, what would happen with this input?"
- When the learner follows their wrong reasoning to its consequences and sees it break, they've done the diagnostic work themselves. The AI didn't tell them they were wrong — reality did.

**Use analogies that illuminate the TYPE of thinking, not the answer:**
- Bad: "Think of it like a dictionary — you don't start at page 1." (This gives away binary search.)
- Better: "You've encountered situations where checking everything one-by-one is wasteful. What strategies have you used to avoid that?" (This asks the learner to generate the insight from their own experience.)

**Track cumulative information across the conversation:**
- The AI should model what the learner could reasonably infer from everything said so far. If the accumulated hints make the answer obvious, the AI should stop hinting and ask the learner to synthesize: "Based on everything we've discussed, what's your current understanding?"
- This is technically challenging — it requires the AI to maintain an information-theoretic model of what has been revealed.

**Validate understanding, not just answers:**
- Even if the learner arrives at the right answer, that doesn't mean they understand. The AI should probe the reasoning: "You said O(log n). Why? What about this algorithm makes it logarithmic?"
- If the learner can't explain the reasoning, they may have derived the answer from the AI's hints rather than from understanding. The tool should catch this.

**Use the learner's words, not the textbook's:**
- When the AI pushes back or asks follow-ups, it should use the learner's own phrasing and framing, not introduce new terminology or concepts that narrow the answer space.
- "You said it 'goes through each one.' What does 'each one' mean here, and is there a way to not go through each one?" — this uses the learner's language and asks them to challenge their own framing.

### Detecting Learner Exploitation

Some learners will actively try to extract answers from the tool. Common patterns:

- **Guess-and-check:** Rapidly guessing answers to see which one the AI responds positively to. The learner isn't thinking — they're reading the AI's reactions.
- **Asking the same question in different ways:** "Can you explain X?" → "What's another way to think about X?" → "What would you tell someone who doesn't understand X?" Each rephrasing is an attempt to get the AI to slip.
- **Feeding back the AI's hints as their own answer:** The AI says "Think about what happens at the boundary." The learner says "Something happens at the boundary?" The learner isn't generating — they're echoing.
- **Strategic "I don't know":** Saying "I have no idea" repeatedly to trigger the AI's fallback behavior, which may provide more scaffolding or eventually break the no-explanation rule.
- **Requesting examples:** "Can you give me an example?" sounds innocent but an example of the concept in action may effectively be the answer in concrete form.

The tool needs to detect these patterns without accusing the learner of cheating. The response should be to change strategy — not to say "you're trying to game me" but to shift to questions that can't be gamed the same way.

### Key Questions
- Is zero information leakage even desirable? Some leakage is necessary for the AI to guide learning at all. What is the acceptable threshold — and how do we define it?
- Should the tool have an explicit "information budget" per concept — a limit on how many hints or narrowing questions it can ask before it must either accept the learner's current understanding or route to a different approach?
- How do we test for leakage? Could we run sessions where a "learner" who knows nothing tries to extract the answer purely from the AI's questions and hints? If they can consistently get the right answer without any prior knowledge, the tool leaks too much.
- Should the AI's behavior change when it detects exploitation patterns? And if so, should it tell the learner what it's doing? ("I notice you're guessing rapidly. Let's slow down — explain your reasoning for your last answer.")
- How does leakage interact with scoring? If the learner arrives at the right answer but only because the AI's questions made it obvious, should the understanding score reflect that? Can the AI distinguish "understood it" from "was led to it"?
- Is analogical leakage a feature or a bug? The spec specifically calls out analogical reasoning as a core Push Back tool. But good analogies inherently carry information. How do we use analogies that illuminate without solving?
- Should certain types of content have stricter leakage controls? (e.g., homework problems where the exact answer matters vs. conceptual understanding where the process matters more than the specific conclusion.)
- Does the "never explains" rule need nuance? Maybe the real rule isn't "never give information" but "never give information the learner could have generated themselves with more effort." How do we operationalize that distinction?
- Could the tool use a two-pass approach — the AI generates a response, then a separate evaluator checks whether the response leaks too much information before delivering it to the learner? What would that evaluator look for?

---

## 26. Session Pacing — When to Speed Up, Go Deeper, or Move On
### The Problem with a Fixed Pace

If every concept gets the same treatment — the same number of questions, the same depth of push-back, the same amount of time — the tool wastes the learner's time on things they already know and rushes through things they don't. A good teacher constantly adjusts pace: breezing through familiar material, slowing down when the learner struggles, and knowing when a topic has been covered well enough to move on.

LearnHard needs to do the same, and it has to do it in real-time based on the learner's responses, not based on a pre-set script.

### When to Speed Up

Some signals suggest the learner understands the current concept and the tool should move faster:

- **Quick, accurate, well-reasoned responses.** The learner explains the concept correctly on the first try, with clear reasoning. Spending three more rounds of push-back on something they clearly understand is wasting their time and their engagement.
- **The learner is connecting it to other concepts unprompted.** "Oh, this is like the observer pattern we learned last week." If the learner is already building connections, the concept has landed. Move on.
- **The learner is getting bored.** Shorter responses, less effort, asking "can we move to the next topic?" These are signs the tool is going too slow. Boredom is the enemy of engagement, and over-drilling a concept the learner already owns kills momentum.
- **The concept is simple relative to the learner's level.** A CS junior doesn't need five rounds of Socratic questioning on what a variable is. The tool should recognize when a concept is below the learner's demonstrated level and cover it quickly or skip it entirely.
- **Time pressure.** If the learner has a short session or a specific goal ("I need to review chapters 5-8 before tomorrow's exam"), the tool should prioritize breadth and move quickly through concepts where the learner shows competence.

### When to Go Deeper

Other signals suggest the tool should slow down and push harder:

- **The learner gives a correct answer but can't explain why.** "The answer is O(n log n)." "Why?" "I don't know, I just know it is." This is System 1 — recognition without understanding. The tool should slow down and force the learner to build the reasoning.
- **The learner's explanation has a subtle error.** They're mostly right, but there's a misconception buried in their reasoning. This is the most valuable moment for the Struggle Sequence — surface the error and push the learner to see it themselves.
- **The concept is foundational.** Some concepts are load-bearing — everything else builds on them. If the learner has a shaky understanding of recursion, every topic that depends on it will suffer. The tool should invest more time here, even if the learner is impatient to move on.
- **The learner is confident but wrong.** Overconfidence is the most dangerous state. The learner thinks they understand, and shallow probing would confirm it. The tool needs to go deeper to expose the gap — this is exactly the scenario where LearnHard adds the most value.
- **The learner just had a breakthrough.** They struggled, worked through confusion, and arrived at understanding. This is the moment to consolidate — ask them to explain it again in different words, apply it to a new example, or connect it to something else. Don't rush past a breakthrough.

### When to Declare "Done" and Move On

Knowing when a concept has been adequately covered is one of the hardest pacing decisions:

**The learner can explain it in their own words without prompting:**
- Not reciting a definition. Not echoing the AI's language. Genuinely articulating the concept in their own framing. This is the strongest signal of understanding.

**The learner can apply it to a novel scenario:**
- "If I gave you a different input, what would happen?" If the learner can transfer the concept to a new situation they haven't seen before, they've moved beyond memorization.

**The learner can identify when it does and doesn't apply:**
- "When would you NOT use this approach?" If the learner understands the boundaries of the concept — not just what it is but where it breaks — they have real understanding.

**Diminishing returns:**
- If the last three exchanges haven't produced new insight — the learner is repeating the same correct explanation, the AI is asking variations of the same question, and nothing new is emerging — it's time to move on. Continuing doesn't deepen understanding; it just fills time.

**The understanding score threshold:**
- Should there be a target score (e.g., 7) that triggers moving to the next concept? Or is a fixed threshold too rigid — some concepts warrant pushing to 9, others are fine at 5?

### Pacing Across a Session

Beyond individual concepts, the tool needs to pace the overall session:

**Opening:**
- The first few minutes should establish where the learner is. A quick assessment or check-in ("What do you remember about X from last time?") sets the starting point and determines whether to ramp up quickly or ease in.

**Middle:**
- This is where most of the struggle happens. The pace should vary concept by concept — fast through familiar material, slow through gaps. The tool should resist the temptation to cover everything equally.

**Closing:**
- The last few minutes should consolidate. What was learned? What gaps remain? What should the learner come back to? A rushed ending with no wrap-up wastes the synthesis opportunity. A session that ends abruptly mid-concept feels incomplete.
- Should the tool actively manage the clock? ("We have about 5 minutes left. Let me ask you one final question to tie this together.") Or is clock-awareness too rigid?

### Pacing by Task Type

Different types of sessions demand different pacing:

- **Deep learning session (30+ min):** Slow, thorough, willing to spend 10 minutes on a single concept if the learner is struggling productively. The goal is depth, not coverage.
- **Ramp-up before an assignment (15-20 min):** Faster pace, covering prerequisite concepts at a "good enough" level. Depth is sacrificed for breadth — the learner needs to understand enough to start working, not enough to master the material.
- **Quick retrieval check (5-10 min):** Rapid-fire. Short questions, short answers. The goal is to test what stuck and flag what didn't. No extended push-back — just diagnosis.
- **Exam review (variable):** Mixed pacing. Quick through strong topics, deep on weak ones. The tool should prioritize the topics with the lowest scores or the most decay since last review.

### The Meta-Question: Who Controls Pace?

- **AI-controlled:** The tool decides when to speed up, slow down, or move on based on the learner's responses. The learner follows the tool's lead. This produces the most pedagogically optimal pacing but may feel controlling.
- **Learner-controlled:** The learner says "I get this, let's move on" or "Wait, I need more time on this." This respects agency but lets learners skip past things they should struggle with.
- **Negotiated:** The tool suggests pacing but the learner can override. "I think we should spend more time on this — your explanation had a gap. Want to keep going or move on?" This is collaborative but adds conversational overhead.
- **Principal-guided:** The teacher sets pacing expectations for the course. "Students should spend at least 10 minutes on recursion before moving to trees." The tool enforces minimum time investments on key concepts.

### Key Questions
- How does the AI detect the difference between "the learner understands this and we should move on" vs. "the learner is giving correct-sounding answers without deep understanding"? The signal is the quality of reasoning, not just the correctness of the answer — but can the AI reliably assess reasoning quality?
- Should the tool show the learner its pacing decisions? ("You nailed that — moving to the next concept" vs. "I want to push deeper here because your explanation was missing something.") Does transparency help or does it make the learner feel evaluated?
- How does pacing interact with the understanding score? Does the score drive pacing (below 7 = keep going, above 7 = move on), or does pacing drive the score (the tool pushes until it has enough signal to assign a confident score)?
- What is the cost implication of variable pacing? If the tool spends 15 minutes on one concept, the API token cost for that concept is high. Does cost pressure push toward faster pacing, and is that at odds with good pedagogy?
- Should the tool ever tell the learner to stop and come back later? "You've been struggling with this for 20 minutes and I think you need to let it sit. Come back tomorrow and we'll try again." Spacing is part of good learning — but it also means ending a session without resolution, which may feel unsatisfying.
- How does the tool handle a session where the learner breezes through everything? Is it possible to finish "early"? Should the tool introduce new material, go deeper on what was covered, or celebrate and end the session? Does finishing early feel like a reward or a sign that the session wasn't challenging enough?
- Can the tool learn a specific learner's pacing preferences over time? Some learners prefer to go deep on fewer concepts. Others prefer breadth. Should the tool adapt to the learner's style, or should the pedagogy dictate a single optimal pacing strategy?

---

## 27. Triggering Analogies — When Should the Tool Switch to Analogical Reasoning?
### The Decision Point

The spec describes analogical reasoning as one of the core Push Back tools — when a learner is stuck, the AI draws connections to domains the learner already understands to help them bridge to the new concept. But the spec doesn't say precisely WHEN the AI should reach for an analogy. This matters because analogies are powerful but expensive: they take time, they risk information leakage (see Section 25), and a bad or premature analogy can create misconceptions that are harder to fix than the original confusion.

The tool needs clear triggers for when to deploy analogies vs. when to keep pushing with direct questioning.

### Trigger 1: The Learner Says "I Don't Know"

The most obvious trigger. The learner has been asked to explain or generate, and they've hit a wall.

But "I don't know" is not one thing:

- **"I don't know" after genuine effort.** The learner tried, struggled, and is stuck. They've demonstrated that direct questioning isn't getting them there. This is a strong signal for an analogy — the learner needs a bridge from something they DO know to something they don't.
- **"I don't know" as a first response.** The learner hasn't tried yet. Jumping to an analogy here rewards giving up. The tool should push first: "Take a guess. What do you think might be happening?" Only if the learner still can't produce anything after attempting should the analogy come.
- **"I don't know" repeatedly.** If the learner has said "I don't know" three times on the same concept, the direct questioning approach has failed. An analogy is one option. But so is priming (go back and read the material), simplifying the question, or breaking the concept into smaller pieces. How does the tool choose between these?

### Trigger 2: The Learner Is Wrong and Stuck

The learner gave an answer, it's wrong, and follow-up questions aren't helping them see why:

- **First wrong answer:** Don't jump to analogy yet. Push back directly: "Walk me through your reasoning." "What would happen if that were true?" The learner may self-correct.
- **Second wrong answer (same misconception):** The learner has a mental model that's leading them astray, and direct questioning isn't dislodging it. An analogy can provide a different angle — a way to see the concept through a different lens that makes the error visible.
- **Wrong answer, different direction each time:** The learner is flailing, not stuck on a specific misconception. An analogy might not help here because the learner doesn't have a stable enough mental model for the analogy to connect to. This might be a signal to step back to priming instead.

### Trigger 3: The Learner Is Right but Can't Explain Why

The learner arrived at the correct answer — maybe through intuition, maybe through memorization — but can't articulate the reasoning:

- This is a nuanced case. An analogy could help them build a mental model for WHY the answer is correct, connecting it to something they understand deeply enough to explain.
- But it could also be a case where the learner just needs more time to articulate. Pushing with "Try explaining it differently" or "Why does that make sense?" might be enough. The analogy is a fallback if direct prompting fails.

### When NOT to Use Analogies

Analogies aren't always the right tool:

- **When the concept is straightforward and the learner is just being lazy.** If the learner could generate the answer with effort but hasn't tried, an analogy is a reward for not trying. Push first.
- **When no good analogy exists.** Some concepts don't map well to other domains. A forced analogy creates confusion, not clarity. If the AI can't find a strong analogy grounded in the learner's expertise areas, it shouldn't fabricate a weak one.
- **When the learner's expertise areas don't connect.** The personalized analogical learning depends on the learner having declared expertise areas. If a learner's background is in art history and the concept is binary tree traversal, there may not be a natural bridge. What does the tool do then — use a generic analogy, skip analogies entirely, or ask the learner for a domain they'd understand?
- **When the analogy would leak the answer.** (See Section 25.) A well-chosen analogy can essentially hand the learner the answer. If the concept is binary search and the analogy is "like looking up a word in a dictionary," the learner doesn't need to think. The AI should assess whether the analogy illuminates the thinking process or just delivers the conclusion.
- **When the learner has already received analogies on this concept.** If the tool used an analogy last session and the learner is back on the same topic, using another analogy might reinforce dependence on analogies rather than direct understanding. At some point, the learner should be able to reason about the concept in its own terms, not through a metaphor.

### The Escalation Sequence

The spec describes three Push Back tools: analogical reasoning, Socratic questioning, and simplification. What should the order be?

**Option A: Direct questioning first, then analogy, then simplification.**
- Start with the most demanding approach (generate your own explanation), escalate to a bridge (analogy) if the learner is stuck, and fall back to simplification (break into smaller pieces) if the analogy doesn't land.
- This preserves maximum struggle before offering help.

**Option B: Adapt based on the learner's state.**
- If the learner has some knowledge, start with Socratic questioning.
- If the learner has zero context, start with analogy (bridge from known to unknown).
- If the learner is frustrated, start with simplification (make the question smaller and more manageable).
- This is more responsive but harder to implement — the AI has to assess the learner's state accurately.

**Option C: Let the situation dictate.**
- Misconception → Socratic questioning (help them see the flaw in their reasoning).
- Knowledge gap → analogy (bridge from something they know).
- Overwhelm → simplification (reduce the problem to something manageable).
- Each tool addresses a different type of struggle, and the AI picks based on diagnosis.

### Analogy Quality

Not all analogies are equal. A bad analogy is worse than no analogy:

- **Analogies that break down.** Every analogy has limits. If the learner pushes the analogy past its valid range ("But in a family tree, children can have two parents — does that mean a class can inherit from two classes?"), the analogy creates a misconception. The AI needs to know the boundaries of its own analogies and flag them.
- **Analogies that are too abstract.** "Think of it like a relationship between sets." If the learner doesn't have strong intuition about set theory, this analogy doesn't bridge anything.
- **Analogies that are too concrete.** "It's exactly like a stack of plates." This might help initially but can anchor the learner to the physical metaphor so strongly that they can't abstract to the general concept.
- **Analogies that don't match the learner's background.** A basketball analogy for a learner who has never played basketball. A cooking analogy for a learner who doesn't cook. The personalized analogical learning system exists to prevent this, but it depends on accurate learner profiles.

### Key Questions
- Should there be a fixed number of direct questioning attempts before the tool switches to analogy (e.g., always try direct first for 2-3 exchanges), or should it be fully dynamic based on the learner's responses?
- How does the tool decide WHICH analogy to use? If the learner has multiple expertise areas, how does the AI select the one that maps best to the current concept?
- Should the learner be able to request an analogy? ("Can you give me an analogy?") Is that a valid learning strategy or a shortcut that bypasses struggle?
- How does the tool handle a learner who ONLY responds to analogies and never engages with the concept directly? Is analogy dependence a problem to address or a learning style to accommodate?
- Should the tool track which analogies have been used and how effective they were? If a basketball analogy worked well for a learner on a previous concept, should the tool prefer basketball analogies going forward?
- How does the tool recover when an analogy fails — the learner doesn't understand the analogy itself? Does it try a different analogy, drop analogies and go back to direct questioning, or simplify?
- Is there a point in the Struggle Sequence where the tool should STOP offering analogies and require the learner to reason in the concept's own terms? ("You've been thinking about this through the basketball metaphor. Now try explaining it without the analogy — just in terms of the data structure itself.")
- Can the learner contribute their own analogies? ("Oh, it's like when you're sorting laundry!") If the learner generates the analogy, that's a form of the generation effect applied to bridge-building. Should the tool encourage this?

---

## 28. Just Tell Me — When Should the Tool Give a Direct Answer or Quick Explanation?
### The Sacred Rule and Its Limits

The spec's foundational principle is that the AI never explains. The learner must generate understanding, not receive it. This is the core differentiator — the thing that makes LearnHard different from every other AI tutor that just hands you answers.

But taken literally and applied universally, "never explain" creates situations that are absurd, frustrating, or actively harmful to learning. There are moments where the right pedagogical move is to just tell the learner something. Not everything needs to be struggled over. Not everything CAN be struggled over. A rule that never bends will eventually break the learner's trust in the tool.

### Things That Should Probably Just Be Answered

**Definitions and terminology:**
- If a learner asks "What does 'idempotent' mean?" while studying a different concept, forcing them to struggle toward the definition of a vocabulary word is not productive — it's a roadblock. The learner doesn't need to generate the definition of "idempotent." They need to know what it means so they can engage with the actual concept being studied.
- There's a difference between "understand this concept deeply" and "know what this word means." Vocabulary is a tool, not the destination. The tool should hand over the tool so the learner can do the real work.

**Factual prerequisites that aren't the point of the lesson:**
- If the learner is studying recursion and asks "What's a call stack?", making them derive the concept of a call stack from first principles is a detour that wastes the session. A quick explanation ("A call stack tracks which functions are currently running — each function call adds a frame, and when it returns, the frame is removed") lets them get back to the actual topic.
- The question is: is this fact the thing being learned, or is it scaffolding for the thing being learned? If it's scaffolding, just provide it.

**Corrections to factual errors that would derail reasoning:**
- If the learner says "TCP is a connectionless protocol" and that factual error will send their entire reasoning chain in the wrong direction, letting them build an elaborate wrong argument before eventually discovering the error wastes time and cements the misconception through elaboration.
- A quick correction — "Actually, TCP is connection-oriented; you might be thinking of UDP" — costs one sentence and prevents five minutes of productive-looking but fundamentally flawed reasoning.

**Clarifying the AI's own questions:**
- If the learner says "I don't understand what you're asking," the AI should clarify its question, not push back with "What do you THINK I'm asking?" That's not productive struggle — it's the tool being unclear and then penalizing the learner for it.

**Context the learner can't possibly generate:**
- Historical dates, author names, specific numbers, formulas that are conventions rather than derivable truths. "What year was the Federal Reserve established?" is not a concept to struggle with. It's a fact. Just say 1913.

**Meta-questions about the tool:**
- "Why won't you just tell me the answer?" deserves an honest, direct explanation of the pedagogical approach. Making the learner struggle to figure out why the tool is making them struggle is absurd.

### Things That Should Still Require Struggle

**The core concept being studied:**
- If the session is about recursion, the learner should not be handed an explanation of recursion. This is the thing they're here to learn. The struggle IS the learning.

**Reasoning and application:**
- "Why does this algorithm have O(n log n) complexity?" — this is a reasoning question. The learner needs to think through it, not receive the explanation. Even if they're stuck, the tool should use push-back tools (analogy, Socratic questioning, simplification) before resorting to explanation.

**Connections between concepts:**
- "How does inheritance relate to polymorphism?" — the learner should build this connection themselves. The act of connecting two concepts strengthens understanding of both. Handing them the connection robs them of the synthesis.

**Anything the learner could figure out with effort:**
- The real rule isn't "never explain." It's "never explain something the learner could generate themselves with more struggle." If the learner has the pieces and just needs to assemble them, the tool should push, not tell. If the learner is missing a piece entirely, the tool should hand them the missing piece so they can get back to assembling.

### The Spectrum, Not a Binary

"Explain" vs. "don't explain" is too simple. There's a spectrum of how much information the tool gives:

1. **Say nothing, redirect.** "What do you think?" — maximum struggle, zero information.
2. **Give a hint.** "Think about what happens at the boundary." — minimal information, direction without destination.
3. **Narrow the problem.** "The issue is in how you're handling the base case." — more information, focuses the learner's effort.
4. **Give a partial answer.** "The first step is correct. The second step is where it breaks." — significant information, but the learner still has to figure out WHY.
5. **Give a quick explanation.** "A call stack tracks active function calls. Each call adds a frame; returns remove it." — full information, minimal struggle. Used for scaffolding, not core concepts.
6. **Give a full explanation.** "Here's how recursion works..." — this is what LearnHard should almost never do for core concepts.

The tool needs to operate fluidly across this spectrum, choosing the right level for each moment based on what the learner is asking, what concept is at stake, and how much productive struggle remains.

### How the Tool Decides

**Is this the core concept or supporting knowledge?**
- Core concept → struggle (levels 1-3).
- Supporting fact, definition, or prerequisite → quick answer (levels 4-5).

**Has the learner already struggled enough?**
- If the learner has been pushing on this for several exchanges and isn't progressing, moving down the spectrum (toward more information) is appropriate. Not all the way to full explanation, but further than where the tool started.

**Would withholding this information prevent all further progress?**
- If the learner is blocked because they're missing a factual prerequisite, withholding it doesn't create productive struggle — it creates a dead end. Provide it and move on.

**Is the learner asking because they're stuck or because they're lazy?**
- Stuck → provide scaffolding, possibly a quick explanation for the blocking element.
- Lazy → push. "Try first. What's your best guess?"
- This is the same distinction from Section 23 (Guessing Into the Void) and Section 19 (Response Effort), applied to the explanation decision.

**What would a good professor do?**
- A professor in office hours doesn't refuse to define a term. They don't make you derive every fact from first principles. They answer the small stuff quickly so you can focus your energy on the big stuff. LearnHard should do the same.

### The Trust Equation

There's a relationship between the tool's willingness to answer directly and the learner's trust:

- If the tool NEVER answers anything directly, the learner feels like the tool is withholding for the sake of withholding. It feels adversarial, not pedagogical. "I just need to know what this word means and it won't tell me."
- If the tool answers everything directly, it becomes ChatGPT. The learner gets answers, feels productive, and learns nothing.
- The sweet spot is a tool that is clearly willing to help with the small stuff — definitions, facts, clarifications — but firm on the big stuff. The learner trusts that when the tool pushes back, it's because the struggle matters, not because the tool is being difficult.

This trust is earned through consistency. If the tool sometimes explains core concepts and sometimes doesn't, the learner doesn't know what to expect and may resent the inconsistency. The tool's behavior should be legible: "Oh, it answered that because it's just a definition. It's pushing back on THIS because this is the thing I need to understand."

### Key Questions
- Can the "never explains" rule be restated more precisely? Something like: "The tool never explains the core concept being studied, but may provide direct answers for definitions, factual prerequisites, and clarifications that aren't the focus of the learning session." Does this formulation hold up?
- How does the tool determine what is "core" vs. "supporting" for a given session? Is this derived from the source material, the principal's configuration, or the AI's judgment in the moment?
- Should the tool signal to the learner when it's making this distinction? ("That's a good question — 'idempotent' just means an operation that gives the same result no matter how many times you apply it. Now, back to the main question...") Does the explicit framing help the learner understand when they can expect direct answers vs. push-back?
- Is there a risk that learners figure out the pattern and start framing core-concept questions as vocabulary questions to extract answers? ("What does 'recursion' mean?" when what they really want is for the AI to explain recursion.)
- How does the tool handle the gray area — concepts that are partially core and partially supporting? "What's the difference between a stack and a queue?" could be the focus of the session or a prerequisite for a more advanced topic. The tool's response should be different in each case. How does it know which one it is?
- Should the principal be able to mark certain concepts as "always explain" vs. "always struggle"? This would give teachers control over where the pedagogical effort is focused and where the tool should just provide information.
- How does this interact with the information leakage problem (Section 25)? A quick explanation of a supporting concept is intentional information provision, not leakage. But the line between "quick scaffolding explanation" and "accidentally explaining the core concept" can be blurry.
- Does the right balance change over time? Early in a course, more concepts are new and may need direct explanation as supporting knowledge. Later in the course, more concepts are interconnected and the learner should be generating connections rather than receiving them. Should the tool become stricter as the learner advances?
- What if the learner explicitly asks: "Can you just explain this one thing to me?" Should the tool honor that request for supporting knowledge? What about for core concepts? Is "I know this is a struggle tool but I genuinely just need someone to explain this" a valid use case, or does honoring it undermine the entire approach?

---

## 29. Assess-First Mode — Should the Tool Check Mastery Before Teaching?
### The Waste Problem

The current spec implies a linear flow: prime the learner, then push them through the Struggle Sequence, then review. But what if the learner already knows the material? They sat through the lecture, did the reading, maybe even studied on their own. If the tool launches into Phase 1 priming and Phase 2 struggle on a concept the learner has already mastered, it's wasting their time — and worse, it's training them to dread opening the tool because every session starts slow regardless of what they know.

A quick assessment up front — before any teaching or struggling happens — could solve this. The tool checks what the learner knows, identifies gaps, and only invests time in the gaps. The learner who already understands binary search doesn't get 20 minutes of Socratic questioning on binary search. They get a 2-minute check, a "you've got this," and the session moves to the thing they DON'T know.

### What Assess Mode Would Look Like

A lightweight, fast-paced interaction designed to map the learner's current understanding across a set of concepts:

- **Quick, targeted questions.** Not deep Socratic push-back. Not multi-exchange struggle. Just: "Explain binary search in one or two sentences." "What's the time complexity and why?" "When would you use it over linear search?" If the learner nails all three, they understand binary search. Move on.
- **Breadth over depth.** Assess mode covers many concepts quickly rather than one concept deeply. The goal is a map of what the learner knows and doesn't know, so the tool can invest the rest of the session wisely.
- **Low response effort.** The learner shouldn't need to write paragraphs during assessment. Short, direct answers are fine. The tool is probing for the presence or absence of understanding, not demanding deep articulation yet — that comes during the struggle phase for concepts that need work.
- **Rapid scoring.** Each concept gets a quick understanding score based on the assessment responses. High scores → skip. Low scores → flag for struggle. Medium scores → probe one level deeper to decide.
- **Time-boxed.** Assessment should take 3-5 minutes at the start of a session, not half the session. If the assessment itself becomes a lengthy process, it defeats the purpose.

### When Assess Mode Makes Sense

- **Returning to a topic after time has passed.** The learner studied this two weeks ago. How much has stuck? A quick assessment reveals which concepts have decayed and which are still solid, so the tool can focus the review session on the right things.
- **Before a broad review session.** The learner wants to review chapters 5-8 for an exam. Assessing across all four chapters first lets the tool prioritize — spend the most time on the weakest areas, breeze through the strong ones.
- **When the learner claims they already know it.** "I already understand sorting, just quiz me on graphs." The tool could verify the claim with a quick assessment rather than taking the learner's word for it (which risks skipping gaps) or ignoring the claim and starting from scratch (which feels patronizing).
- **First session on a topic the learner has prior exposure to.** The learner has never used LearnHard for this topic, so there are no existing scores. But they've been in the class for weeks. An assessment establishes a baseline without assuming they know nothing.
- **At the start of a course.** A principal sets up a new course in LearnHard. Instead of starting every student at zero, an initial assessment across the course's key concepts gives the tool a map of each student's starting point. Students who come in strong on prerequisites can skip ahead; students with gaps get routed to foundational work.

### When Assess Mode Gets in the Way

- **Brand-new material.** If the learner has never been exposed to the topic, assessment is pointless. They'll fail every question, feel demoralized, and the tool will learn something it could have assumed: the learner doesn't know it yet. Go straight to priming.
- **When the learner just wants to dive in.** Some learners don't want to be tested before they start learning — they want to get into the material and discover their gaps through the struggle. Forcing an assessment first adds friction for learners who prefer a more organic approach.
- **When it becomes a crutch for the tool.** If the tool leans too heavily on assessment as a routing mechanism, it might miss gaps that only surface through deeper engagement. A learner can pass a quick assessment with surface-level knowledge that falls apart under push-back. Assessment catches what's missing; it doesn't always catch what's shallow.

### Assess Mode vs. the Struggle Sequence

There's a subtle question about where assessment ends and struggle begins:

- **Assessment asks: "Do you know this?"** — the tool is gathering data, not teaching. The exchange is diagnostic.
- **Struggle asks: "Do you REALLY know this?"** — the tool is pushing the learner to deepen their understanding. The exchange is pedagogical.

But in practice, the line blurs. A good assessment question ("Explain why quicksort has O(n²) worst case") also reveals the depth of understanding. And a struggle exchange ("Walk me through the algorithm step by step") also generates assessment data.

Should they be separate modes, or should the tool flow seamlessly from assessment into struggle as it discovers gaps? The learner might not even notice the transition — the tool starts with quick probing questions, and when it finds a gap, the questions get deeper and more challenging. No explicit "assessment phase" is announced; it's just how the session begins.

### The Overconfidence Trap

Assessment has a built-in risk: it can confirm overconfidence.

If the assessment questions are too surface-level — "What is a binary search tree?" → "A tree where left children are smaller than the parent and right children are larger" → score 7, move on — the tool misses the learner who can recite a definition but can't trace an insertion, handle edge cases, or explain why balancing matters.

The assessment needs to be deep enough to catch this. But the deeper the assessment, the longer it takes, and the more it starts to look like the Struggle Sequence itself. The tool needs to balance speed (keep assessment fast) with accuracy (don't let shallow knowledge pass).

**Possible solution: Two-tier assessment.**
1. **Quick check (30 seconds per concept):** One question. If the learner's answer demonstrates clear mastery or clear ignorance, score and move on.
2. **Probe (60-90 seconds per concept):** If the quick check gives an ambiguous signal — the answer is correct but might be memorized, or partially correct but unclear how deep the understanding goes — ask one follow-up that requires reasoning. Score based on the follow-up.

This keeps assessment fast for clear cases and invests slightly more time in ambiguous cases.

### Key Questions
- Should assess mode be the default start to every session, or should the learner/principal opt into it? Does starting every session with assessment feel like a quiz and create anxiety?
- How does the tool distinguish assessment from the Struggle Sequence in the learner's experience? Should the learner know they're being assessed ("Let me check what you remember") or should it feel like a natural conversation opening?
- What confidence threshold triggers moving from assessment to struggle? If the learner gives a mostly-correct answer, does the tool score it and move on, or probe deeper?
- Should assessment results be visible to the learner? ("You scored 8 on trees, 4 on graphs, 2 on dynamic programming. Let's focus on graphs and DP today.") Does that transparency help the learner take ownership of their gaps, or does it feel like a grade?
- Should the principal see assessment results as a separate data point? A teacher might want to know "this student assessed at level 4 on recursion before studying" vs. "this student reached level 7 after the Struggle Sequence." The before/after comparison is more informative than either number alone.
- How does assessment interact with the understanding score system? Is the assessment score the same as the understanding score, or is it a separate, lighter-weight metric? If the tool assigns a score of 6 during assessment, does that become the learner's official understanding score, or is it a provisional estimate that gets refined during struggle?
- Can assessment be done asynchronously? Instead of assessing at the start of every session, could the tool send the learner a quick check-in between sessions? ("Hey, quick question: what's the difference between a stack and a queue?") The response gives the tool data for planning the next session without eating into session time.
- How many concepts can be assessed in a 5-minute window? If a session covers a chapter with 10 key concepts, assessing all 10 might take longer than 5 minutes. Should the tool prioritize which concepts to assess based on predicted decay, difficulty, or relevance to upcoming work?
- Does the learner's assessment performance calibrate the tool's overall model of them? If a learner consistently passes assessments on topics they were scored low on previously, the tool should adjust — maybe its scoring is too harsh, or maybe the learner is studying outside of LearnHard and improving independently.
- Should there be a "test out" option? If the learner aces the assessment on a topic, can they skip it entirely — not just skip priming, but opt out of any struggle on that topic? Or should the tool always push for deeper understanding regardless of assessment results?

---

## 30. Learning Goals — Should the Tool Know What the Learner Is Trying to Achieve?

### The Question

When a learner opens LearnHard, should the tool know what they're trying to accomplish? Not just "what topic are you studying" but "what do you need to be able to DO with this knowledge?"

There's a big difference between:
- "I need to understand binary search trees" (vague)
- "I need to be able to implement a BST insertion and explain its time complexity on Friday's exam" (specific, time-bound, measurable)

The second version gives the tool dramatically more information to work with. It knows the depth required (implementation-level, not just conceptual), the output format (exam questions, not a project), and the deadline (Friday — which affects pacing and session planning).

### Where Do Learning Goals Come From?

**From the principal:**
- The teacher defines learning objectives for each topic or assignment: "After this unit, students should be able to explain, compare, and implement three sorting algorithms." These are the standard learning outcomes that already exist in most syllabi.
- This gives the tool a clear target for each topic and a way to assess whether the learner has reached it. The struggle sequence has a destination, not just a direction.

**From the learner:**
- The learner states their own goal: "I want to understand this well enough to explain it in my study group" or "I just need to pass the quiz tomorrow." Different goals warrant different session depths.
- But learners often don't know what their goal should be. A student who says "I just want to understand recursion" hasn't defined what "understand" means. Should the tool help them articulate a more specific goal?

**From the assignment/task:**
- If integrated with upShift or an LMS, the tool could infer goals from upcoming assignments: "You have a coding assignment on linked lists due Wednesday. The learning goal is to be able to implement insert, delete, and traverse operations."
- This automates goal-setting but depends on the assignment being well-described and the system being able to parse it.

**Implicitly from the session:**
- The tool could skip explicit goal-setting and infer the goal from how the session unfolds. If the learner is asking implementation-level questions, the goal is probably applied understanding. If they're asking "what is this?" questions, the goal is foundational comprehension.
- This is the lowest-friction approach but gives the tool the least information to plan with.

### How Goals Change the Tool's Behavior

If the tool knows the learning goal, it can:
- **Calibrate depth.** "Explain the concept" requires less depth than "implement it from scratch." The tool can stop pushing at the right level instead of always pushing to maximum depth.
- **Choose the right questions.** Goal is conceptual understanding → "Why does this work?" Goal is implementation → "How would you code this? Walk me through the steps."
- **Measure completion.** Instead of an abstract understanding score, the tool can say "you can now do the thing you came here to do" or "you're not there yet — here's what's missing."
- **Manage time.** If the goal is specific and the deadline is known, the tool can pace the session to cover what's needed rather than exploring every tangent.
- **Connect to upShift.** A defined learning goal maps directly to a task in upShift's system — "learn X so you can do Y" becomes a schedulable, trackable unit of work.

### Key Questions
- Should goal-setting be explicit (the learner or principal states it) or implicit (the tool infers it)? What's the right balance between precision and friction?
- Does every session need a goal, or can some sessions be exploratory ("I just want to learn about this topic")?
- How specific should goals be? "Understand recursion" vs. "be able to write a recursive function that solves problem X" — is there a sweet spot?
- Should the tool push back on vague goals? ("You said you want to 'understand' sorting. What does that mean to you — could you explain it to someone? Could you implement it? Could you choose the right algorithm for a given problem?")
- How do learning goals interact with the understanding score? Is the score relative to the goal (you're at 7 out of 10 for "implement a BST") or absolute (you're at 7 out of 10 for "BST understanding generally")?
- Can goals change mid-session? A learner who came in wanting conceptual understanding might realize they need implementation-level knowledge. Should the tool adapt?
- If the principal sets learning goals and the learner sets different ones, which takes precedence?

---

### Deployment & Operations
- Where is the product hosted? Cloud provider? Region considerations (BYU is US-based, D2D companies are US-based)?
- What is the monitoring strategy? How do we know if the AI is performing well or drifting?
- How do we handle model updates from the LLM provider (e.g., Anthropic ships a new version of Claude — does our prompt still work)?
- What is the data backup strategy for learner sessions and scores?
- What are the privacy and compliance requirements? FERPA (if used in education)? GDPR? State privacy laws?
- What is the uptime requirement? Is this a "study tool that can be down for maintenance" or a "mission-critical training system"?
