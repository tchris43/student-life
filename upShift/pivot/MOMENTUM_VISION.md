# upShift Momentum: Vision & System Design

> **Status:** Prototype testing phase (March 2026). The core workflow is being manually validated before building the full system.
>
> **Audience:** This document is designed to be handed to collaborators (including AI) alongside Scott's learning science research, the learnHarder pedagogical framework, and the original upShift v1 docs. It should provide a complete picture of *what* the momentum system is, *why* it exists, *how* it works, and *what questions remain open* for Scott and Taylor to resolve together.

---

## 1. The Problem

Students don't fail because they're lazy. They fail because they're *reactive*. The typical student workflow is:

1. Look at what's due soonest
2. Work on that until it's done (or until something more urgent appears)
3. Repeat

This creates a cascade of problems:
- **Important but non-urgent things get neglected** — health, spirituality, family, long-term projects, career preparation
- **Big projects get started too late** — by the time they feel urgent, there isn't enough time to do them well
- **Students have no realistic sense of workload** — they don't know how long things take until they're in crisis mode
- **Everything feels overwhelming** — because it *is* overwhelming when you only engage with things at the last minute

The original upShift (v1) attempted to solve this with an AI-generated weekly schedule that time-blocked every assignment. While technically functional, it had critical flaws:

| Original upShift (v1) Flaw | Why It Matters |
|---|---|
| Required accurate time estimates | AI estimates were unreliable; wrong estimates erode trust |
| Produced rigid time-blocked schedules | Students couldn't adapt when reality diverged from the plan |
| Didn't know what you'd already done | The schedule was a static artifact, not a living system |
| Could become overwhelming | Seeing 40+ hours of blocked tasks creates anxiety, not motivation |
| School-only | Ignored the life areas that students neglect most |

---

## 2. The Spinning Plates Philosophy

Elder Bednar describes the different aspects of our lives as spinning plates on the poles of a street performer. Each plate needs to be spun periodically so that it does not lose momentum and crash to the ground. However, they do not all need to be spun at the same time, and some need to be spun more frequently than others.

This analogy maps directly to student life:

- **Academics** — Each course is its own plate, requiring periodic attention
- **Spirituality** — Scripture study, temple attendance, devotional
- **Health** — Exercise, sleep, nutrition
- **Relationships** — Family calls, friendships, dating
- **Career** — Networking, skill-building, interview prep
- **Financial** — Budgeting, scholarship applications
- **Service** — Callings, community involvement

The traditional student approach is to spin one plate furiously (the most urgent assignment) while letting all others wobble. The momentum approach is to give each plate a touch of attention at the right frequency, with deep focus sessions scheduled deliberately rather than reactively.

---

## 3. Core Mechanics

### 3.1 Momentum Blocks

A **momentum block** is a short, focused engagement with a task — not a deep work session, but enough to:

- Understand what the task requires
- Make some tangible progress
- Identify what the next step will be
- Reduce the activation energy for the next session

Momentum blocks are the system's primary unit of work. They are:
- **Short** — no time estimate required; the student works until they've built enough momentum, then moves on
- **Broad** — distributed across many life areas, not concentrated in one
- **Sequential** — completing one block immediately triggers planning the next

The key insight: a student who has touched every important area *briefly* is in a fundamentally better position than a student who has gone deep on one thing while everything else goes cold.

### 3.2 The Check-Off → Schedule-Next Loop

This is the core interaction that makes momentum self-sustaining:

```
[See today's blocks] → [Do the work] → [Check off] → [Schedule next block]
                                                            ↓
                                                   What's the next step?
                                                   Which day should it go on?
                                                   How long do I think it'll take?
                                                            ↓
                                                   [New block appears on chosen day]
```

This loop accomplishes several things simultaneously:

1. **Forces reflection** — The student must articulate what the next step is, which requires understanding the task
2. **Builds estimation skill** — Over time, students calibrate their sense of how long things take
3. **Maintains continuity** — There's never a cold start; the last session's output is the next session's input
4. **Creates agency** — The student decides *what* and *when*, not the system

### 3.3 Bottleneck Blocks

Some tasks genuinely need deep, sustained focus — writing a paper, debugging a complex program, studying for an exam. These are **bottleneck blocks**: longer sessions deliberately placed in the schedule.

The momentum system's rule for bottlenecks:

> **Important momentum blocks come before a bottleneck. Less important things can come after.**

This ensures that a student who enters a 3-hour coding session has already given a quick spin to their other plates (scripture study, exercise plan, checking in on another class). If the bottleneck runs long and eats into the rest of the day, the things that get cut are the lowest-priority items — not the ones that were already neglected.

### 3.4 Priority Ordering

Within a given day, blocks are ordered by priority. The ordering logic (to be refined through testing):

1. **Tasks with approaching due dates that haven't been touched** — highest urgency momentum blocks
2. **Regular life-area tasks** — recurring blocks for non-academic areas (health, spirituality, family)
3. **Tasks already in progress with adequate momentum** — continuation blocks
4. **Bottleneck blocks** — placed after critical momentum blocks are handled
5. **Lower-priority continuation** — tasks that are in good shape and can tolerate a miss

If the student doesn't finish everything on the list, the items that fall off are the ones that can best afford to wait.

### 3.5 Artificial Due-Date Advancement

For tasks with hard due dates, the system moves the effective deadline forward to create buffer time. This:
- Reduces last-minute panic
- Creates space for unexpected obstacles
- Encourages earlier engagement

The exact advancement formula is an open design question (see Section 7).

---

## 4. How It Differs from the Original upShift

| Dimension | Original (v1) | Momentum Pivot |
|---|---|---|
| **Unit of scheduling** | Time-blocked slots (e.g., "CS 260: 2:00-3:30pm") | Momentum blocks (no fixed time, just ordered list) |
| **Time estimates** | Required (AI-generated, often wrong) | Optional (student-entered, used for planning context only) |
| **Schedule rigidity** | Fixed weekly grid | Fluid daily list, drag-and-drop reordering |
| **Scope** | Academic assignments only | All life areas (academics, health, spirituality, family, etc.) |
| **Adaptation** | Static — didn't respond to what you'd done | Dynamic — checking off a task immediately reshapes the schedule |
| **Deep work** | Default mode (everything was a work block) | Exception mode (bottlenecks only when necessary) |
| **Student role** | Execute the plan | Decide next steps and timing at each checkpoint |
| **Failure mode** | Overwhelming and rigid | Might feel unproductive if blocks are too shallow |

### What Carries Forward from v1

The pivot does not discard v1's work. The following infrastructure remains valuable:

- **Canvas/LearningSuite scrapers** — The system still needs to know what assignments exist and when they're due
- **Course data pipeline** — Enumeration, assignment details, submission status, grade weights
- **Time estimation research** — While not required for scheduling, estimation data can inform momentum block suggestions
- **Chrome extension platform** — Potential delivery mechanism for the momentum interface

The pivot is a new **scheduling philosophy** layered on the existing **data layer**.

---

## 5. Alignment with Learning Science

### 5.1 Spacing Effect
Distributed practice across time leads to better retention than massed practice (Cepeda et al., 2006). Momentum blocks are essentially spaced engagement — the student touches material multiple times across the week rather than cramming before the deadline.

### 5.2 Zeigarnik Effect
Unfinished tasks occupy working memory. Starting a task — even briefly — creates cognitive commitment to complete it. This is precisely what momentum blocks do: they open a cognitive loop that the brain naturally wants to close.

### 5.3 Implementation Intentions
Research by Gollwitzer (1999) shows that planning *when* and *where* you'll do something dramatically increases follow-through. The check-off → schedule-next loop creates implementation intentions automatically: "I will work on [next step] on [chosen day]."

### 5.4 Self-Regulation
Students who plan across multiple domains (academic + personal) report lower stress and better outcomes (Zimmerman, 2002). The momentum system's holistic scope — including non-academic life areas — directly supports this.

### 5.5 Cognitive Load Considerations
There is a meaningful distinction between *fragmented multitasking* (bad — constant context-switching with no closure) and *strategic interleaving* (good — deliberate rotation across tasks with clear checkpoints). Momentum blocks aim for the latter: each block has a defined scope, a completion checkpoint, and a planned next step.

### 5.6 Connection to Dual Cognitive Theory (System 1 / System 2)

Scott's learning framework centers on using System 2 (slow, deliberate thinking) to build understanding that consolidates into System 1 (automatic mastery). The momentum system supports this by managing *when* System 2 engagement happens:

- **Momentum blocks as System 1 priming** — Brief, low-resistance engagement that prepares the brain for deeper work. This maps to Phase 1 (Priming) in the learnHarder framework.
- **Bottleneck blocks as System 2 engagement** — Deep focused sessions where genuine understanding is built. The momentum system ensures these happen at the right time — after the student has context from prior momentum blocks.
- **Potential tension:** If momentum blocks stay too shallow, they could create a false sense of progress without genuine System 2 engagement. The system must communicate that momentum blocks are *preparation*, not substitutes for deep work.

**Open question for Scott:** How does the learnHarder learning cycle (Prime → Struggle → Consolidate → Verify) map onto the momentum block → bottleneck block → check-off → re-estimate flow? Is there a natural alignment, or do the two systems need explicit integration points?

---

## 6. Design Principles

### 6.1 Teach, Don't Automate

The system should make students *better at planning*, not dependent on a planner. This means:
- Showing the *reasoning* behind suggestions, not just the suggestions
- Having students actively decide next steps (not auto-scheduling everything)
- Tracking whether self-estimates improve over time (a measurable skill metric)
- Designing the tool to become less necessary as habits internalize

### 6.2 Coach, Not Boss

The output is a *suggestion*, not a mandate. Students can reorder, skip, add, and override freely. The system should explain *why* it ordered things the way it did (e.g., "This is first because it's due Thursday and you haven't touched it yet") so students learn to prioritize, not just obey.

### 6.3 Agency Over Optimization

A slightly suboptimal schedule that the student *chose and understands* is better than a perfectly optimized schedule they blindly follow. Every design decision should favor student agency over algorithmic control.

### 6.4 Holistic by Default

The system should always include non-academic life areas. A student who finishes every assignment but neglects health, spirituality, and relationships has not been well-served. Non-academic blocks can be user-entered recurring items — no scraping or AI needed.

### 6.5 Nothing Stays Cold

The worst outcome is a plate crashing. The system's primary job is to prevent any important area from going untouched for too long. Frequency of engagement matters more than depth of any single session.

---

## 7. Open Questions for Continued Iteration

These questions are unresolved and need input from both Taylor (technical) and Scott (pedagogical). They are organized by category for focused discussion.

### Scheduling Logic

1. **How far forward should due dates be advanced?** A fixed buffer (e.g., 2 days)? A percentage of remaining time? Proportional to estimated effort?

2. **What's the minimum effective momentum block?** Research on spacing and priming suggests even 10-15 minutes can be valuable, but is there a floor below which engagement is too shallow to matter?

3. **How does the system decide which tasks need momentum today?** Candidates: time since last engagement, proximity to due date, estimated effort remaining, student-reported confidence level.

4. **How should bottleneck blocks be triggered?** When does the system recognize that a task needs deep work, not just a momentum touch?

### Pedagogical Alignment

5. **How does learnHarder's learning cycle integrate?** Should momentum blocks explicitly map to learnHarder phases (Prime → Struggle → Consolidate → Verify)? Or are they complementary but separate systems?

6. **How do we prevent "false progress"?** A student who checks off 8 momentum blocks but never goes deep hasn't actually learned. How does the system detect and address this?

7. **Should the system fade out over time?** A "training wheels" mode that gradually reduces guidance as students demonstrate good habits. What metrics indicate readiness?

### Scope & Market

8. **School-first or holistic-first?** Start with only academic tasks (structured data from scrapers) and add life areas later? Or launch with both from day one, with life tasks as manual entries?

9. **What's the onboarding experience?** Students need to understand and buy into the spinning plates philosophy before the tool makes sense. How do we teach this without a 10-minute tutorial?

10. **How does this relate to existing tools?** Students already use Google Calendar, Todoist, Canvas notifications. Where does momentum fit — replacement, supplement, or orchestration layer?

### Technical

11. **What data does the scheduling algorithm need?** From the current scraper output: assignment names, due dates, submission status, grade weights. What else? Time-since-last-engagement requires tracking that doesn't exist in Canvas/LS.

12. **What's the right delivery platform?** Chrome extension (like v1)? Standalone web app? Mobile app? The prototype is a local HTML file — what's the next step up?

---

## 8. Current State (March 2026)

### What Exists

| Artifact | Location | Purpose |
|---|---|---|
| Pivot philosophy & mechanics | `upShift/pivot/plan/pivot_idea.md` | Core design document |
| Open questions with analysis | `upShift/pivot/plan/open_questions.md` | 12 questions with detailed discussion |
| Original schedule design (annotated) | `upShift/pivot/design/images/original_annotated.png` | Hand-drawn weekly time-blocked schedule with pros/cons |
| Momentum schedule design (annotated) | `upShift/pivot/design/images/momentum_workflow_annotated.png` | Hand-drawn momentum block schedule with workflow |
| Working prototype | `upShift/pivot/design/prototype/index.html` | Single HTML file testing the check-off → schedule-next loop |
| Prototype documentation | `upShift/pivot/design/prototype/README.md` | Detailed explanation of how the prototype works |
| Golden test data (week of 3/23) | `upShift/pivot/design/tests/golden_data_2026-03-23/` | Real Canvas/LS scrape data for this week |
| Golden schedule images | `upShift/pivot/design/tests/images/` | Both annotated designs for visual reference |
| v1 scraper infrastructure | `upShift/v1_dev/scraper/` | Canvas + LearningSuite scrapers (still functional) |
| v1 scheduling engine & extension | `upShift/v1_dev/extension/`, `upShift/v1_dev/rag/` | Original time-blocked scheduler (archived, not in active use) |

### Current Prototype Behavior

The prototype implements only the core momentum loop:
1. Display hardcoded tasks across a weekly view (Mon–Sun)
2. Check off a task → modal asks: what's next? which day? how long?
3. Completed task is removed, new block appears on the chosen day
4. All state persists in localStorage
5. Tasks can be drag-and-dropped between days and reordered
6. Manual task addition via "+" button on each day

What it does **not** do: automatic task generation, momentum assessment, priority ordering, due-date advancement, cross-week persistence, or non-academic recurring blocks. These are all post-validation features.

### Validation Plan

Taylor is manually using the prototype for 2-3 days (starting March 23, 2026) to test whether the momentum workflow changes actual behavior. Key things to observe:

- Does the check-off → schedule-next loop feel natural or friction-heavy?
- Do I actually maintain broader momentum, or do I still tunnel into one task?
- Does seeing a simple daily list feel more manageable than a time-blocked schedule?
- Do I use the duration field? Is it useful context or unnecessary overhead?
- Do I drag tasks to reorder/reschedule, or is the modal sufficient?

If the workflow validates, next steps are:
1. Build the momentum assessment algorithm (which tasks need attention today)
2. Connect to Canvas/LS scraper data for automatic task intake
3. Add recurring non-academic blocks
4. Build proper UI (likely Chrome extension or standalone web app)

If the workflow does **not** validate, the prototype experience will inform what needs to change before further investment.

---

## 9. For Scott: Integration Points with learnHarder

The momentum system and learnHarder operate at different levels but have natural connection points:

| upShift Momentum | learnHarder | Connection |
|---|---|---|
| Momentum block (short engagement) | Phase 1: Priming | Both are low-resistance, low-cognitive-load entries into a topic |
| Bottleneck block (deep work) | Phase 2: Guided Struggle | Both require sustained System 2 engagement |
| Check-off + re-estimate | Phase 4: Verification | Both involve the student assessing what they know and what's next |
| Priority ordering | (no direct analog) | upShift decides *when* to study; learnHarder decides *how* to study |

**The potential integration:** upShift gets the student to the desk at the right time with the right task. learnHarder takes over and makes that time effective. upShift handles the *macro* (which plates to spin today) while learnHarder handles the *micro* (how to spin each plate well).

**Questions for Scott:**
- Does the momentum block → bottleneck progression align with how you think about priming → struggle?
- Should the check-off flow include any learnHarder-specific prompts (e.g., "What confused you?" or "What would you quiz yourself on?")?
- Is there research on the optimal transition from spaced shallow engagement to deep focused work? How many momentum touches before a bottleneck becomes necessary?
- How do we measure whether momentum blocks are producing genuine learning readiness vs. surface-level familiarity?

---

*This document should be read alongside `pivot_idea.md` (philosophy), `open_questions.md` (detailed analysis of 12 design questions), and the prototype README (technical implementation of the current test). Together they represent the complete current state of the momentum pivot.*
