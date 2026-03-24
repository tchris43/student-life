# Open Questions: upShift Momentum Pivot

## 1. Does this align with Scott's Vision of System 1 and System 2?

**Short answer: Yes, with nuance.**

Scott's vision centers on using System 2 (slow, deliberate thinking) to build deep understanding that eventually consolidates into System 1 (fast, automatic mastery). The momentum pivot supports this by managing *when* System 2 work happens.

- System 2 engagement is cognitively expensive. Short momentum blocks can serve as System 2 "priming" — the student encounters the material, identifies what they don't understand, and sets the stage for a deeper session later.
- This aligns with the learnHarder framework's Phase 1 (Priming), which is explicitly described as a "System 1 task" — light and quick, preparing the brain for deeper work.
- The bottleneck blocks (deep focused sessions) map naturally to System 2 guided understanding — the pivot just ensures they happen at the right time, after momentum is established.

**Potential tension:** Scott's framework emphasizes *depth of struggle* as the key to learning. If momentum blocks are too shallow, they could create a false sense of progress without genuine System 2 engagement. The system should make clear that momentum blocks are *preparation*, not substitutes for deep work.

## 2. Will this actually be a good idea? (It is untested right now)

**Honest assessment: Promising but unproven.**

Arguments in favor:
- The underlying principle (spaced engagement across tasks) is well-supported by spacing effect research
- Students commonly report that their biggest issue is *not knowing where to start* — momentum blocks directly address this
- The approach reduces the activation energy needed to begin tasks

Risks:
- Students may resist the idea of working on something that isn't due soon
- Short blocks might feel unproductive and discouraging if the student doesn't see tangible progress
- The system needs to produce genuinely useful task sequences, or it will be ignored

**Recommendation:** Design a low-cost experiment. Have 3-5 students try the approach manually (with a simple checklist) before building the full system. This tests the *philosophy* before investing in the *technology*.

## 3. Should we finish building the original upShift first?

**Context:** v1 upShift (RAG-based assignment scheduler) has Phases 0-3 complete. Phase 4 (Chrome extension integration) and Phase 5 (pilot) remain.

Arguments for finishing v1 first:
- v1 is close to a working prototype — significant effort already invested
- A working v1 could generate user data and feedback that informs the pivot
- The scraping/RAG infrastructure from v1 is still useful for the pivot (you need assignment data either way)

Arguments for pivoting now:
- If the core philosophy has shifted, finishing v1 may produce a product you don't believe in
- The pivot changes the *scheduling logic*, not the data pipeline — v1 infrastructure can be reused
- Better to pivot before a pilot than after (less user disruption)

**Recommendation:** Don't abandon v1's infrastructure. The scraper, RAG pipeline, and time estimation work are still valuable. The pivot is really about *how tasks are scheduled and presented*, not about *how tasks are discovered*. Consider the pivot as a v2 scheduling engine that sits on top of v1's data layer.

## 4. Should we stick to school or expand to other areas?

**The pivot naturally expands beyond school** — the spinning plates analogy explicitly includes family, health, spirituality, and financial planning.

Arguments for school-only:
- Simpler to build and test
- School tasks have structured data (Canvas, Learning Suite) that can be scraped
- Life tasks are much harder to quantify and schedule automatically
- BYU student market is the current beachhead

Arguments for expansion:
- The core value proposition (momentum across all life areas) is undermined if the tool only handles academics
- Students who neglect health/spirituality/family for school are the exact problem this tries to solve
- Non-academic tasks could be user-entered (no scraping needed)

**Recommendation:** Start with school as the *automated* backbone, but allow students to manually add life-area tasks (e.g., "exercise," "scripture study," "call mom"). These don't need AI analysis — just regular recurring blocks. This gives the holistic experience without requiring complex non-academic data sources.

## 5. Is this promoting agency? Or taking away agency by just telling people what they should do?

**This is the central design tension for the project.**

The existing project philosophy (from Taylor's earlier pivot notes) is clear: "teach, don't automate." The tool should help students *see* their situation clearly so they can make better decisions — not make decisions for them.

How the momentum pivot could *promote* agency:
- Students still choose what to work on — the system *suggests* an order based on priority
- Momentum blocks teach students what tasks actually require, building self-awareness
- The check-off and re-estimate flow forces students to reflect and plan actively
- Over time, students internalize the habit of maintaining momentum without needing the tool

How it could *undermine* agency:
- If the system auto-schedules everything, students become dependent executors rather than planners
- If students never question the suggested order, they lose the skill of prioritization
- The artificial due-date advancement could feel paternalistic

**Recommendation:** Frame the output as a *suggestion*, not a mandate. Show students *why* things are ordered the way they are (e.g., "This is suggested first because it has momentum to build and your other tasks are in good shape"). Let students easily reorder, skip, or override. The goal is to be a coach, not a boss.

## 6. Does this align with what the church standards would say?

**Yes — this aligns well with BYU's Four Educational Aims.**

1. **Spiritually Strengthening:** The pivot explicitly protects time for spiritual activities by preventing academic bottlenecks from consuming the entire day. Scripture study, temple attendance, and devotional can be "plates" that get regular momentum.

2. **Intellectually Enlarging:** Momentum blocks encourage students to engage with material earlier and more frequently, supporting deeper learning rather than last-minute cramming.

3. **Character Building:** The system teaches self-regulation, balanced living, and proactive planning — character virtues, not just productivity hacks.

4. **Leading to Lifelong Learning & Service:** By preventing academic overwhelm, students have bandwidth for service, community involvement, and curiosity-driven learning.

The spinning plates philosophy also resonates with the principle of stewardship — we are stewards of our time, talents, and relationships, and neglecting any stewardship to over-invest in another is not aligned with gospel principles.

**Potential concern:** Ensure the tool doesn't become a Sabbath-planning tool or cross into territory where it's prescribing *spiritual* activities. Those should remain personal and voluntary.

## 7. Is this feasible?

**Yes, especially if scoped wisely.**

What's needed:
- **Task intake:** Canvas/Learning Suite scraper (already built in v1) + manual entry for life tasks
- **Momentum assessment logic:** Algorithm to evaluate which tasks need attention based on due dates, last-touched date, and estimated effort
- **Scheduling engine:** Priority-ordered block generator (simpler than v1's full scheduling engine)
- **User interface:** Simple daily view with check-off and re-estimate flow

The hardest parts:
- Getting the momentum assessment "right" (when to suggest starting a task)
- Artificial due-date advancement logic (how far forward?)
- Making the re-estimate flow fast enough that students actually use it

**The v1 infrastructure (scraper, RAG, time estimation) provides a strong foundation.** The pivot is primarily a new scheduling philosophy layered on existing data capabilities.

## 8. Is this too different from what people are doing?

**Yes — and that's both the risk and the opportunity.**

Most student tools (Google Calendar, Todoist, Notion) are either:
- **Passive containers:** You put tasks in, they sit there until you look at them
- **Deadline-focused:** They remind you when things are due, not when to start building momentum

The momentum approach is genuinely different — it proactively suggests what to touch *today* based on a holistic view of all life areas, not just what's due soonest.

**Risk:** Students may not understand or trust the approach. "Why is this telling me to look at my CS project when my essay is due tomorrow?" The system needs to clearly communicate its reasoning.

**Opportunity:** If it works, it's a defensible differentiator. No existing tool does this well.

**Recommendation:** The onboarding experience needs to clearly explain the spinning plates philosophy so students buy into the approach before they start using it.

## 9. What does the research say?

**Several research areas support this approach:**

- **Spacing Effect:** Distributed practice across time leads to better retention than massed practice (Cepeda et al., 2006). Momentum blocks are essentially spaced engagement.
- **Zeigarnik Effect:** Unfinished tasks stay in working memory. Starting a task (even briefly) creates cognitive commitment to complete it — this is literally what momentum blocks do.
- **Implementation Intentions:** Research by Gollwitzer (1999) shows that planning *when* and *where* you'll do something dramatically increases follow-through. The system creates these automatically.
- **Self-Regulation & Planning:** Students who plan across multiple domains (academic + personal) report lower stress and better outcomes (Zimmerman, 2002).
- **Cognitive Load Theory:** Switching between many shallow tasks can create overhead, but the research distinguishes between *fragmented multitasking* (bad) and *strategic interleaving* (good). Momentum blocks are closer to the latter.

**Research to investigate further:**
- Is there evidence that brief "touch" sessions improve later deep work quality?
- What's the minimum effective dose for a momentum block?
- How do students respond to AI-suggested daily schedules vs. self-created ones?

## 10. Easiest MVP of this?

**A daily priority list with check-off and re-estimate.**

MVP scope:
1. Student manually enters their tasks (school + life) with due dates and rough time estimates
2. System generates a priority-ordered daily list of short momentum blocks + any necessary bottleneck blocks
3. Student works through the list, checks off completed items
4. On check-off, student enters: next step + time estimate → system auto-schedules it
5. Next day, a new list appears

**No AI needed for MVP.** The scheduling logic can be rule-based:
- Tasks with approaching due dates that haven't been touched → high priority momentum block
- Regular life tasks (exercise, scripture study) → recurring blocks
- Tasks already in progress with adequate momentum → lower priority or skip

**Tech:** Could be as simple as a web app with a database. No scraper, no RAG, no Chrome extension needed for v1.

**Even simpler:** A spreadsheet or Notion template that students fill in, with a formula that generates tomorrow's priority list. Test the philosophy before building the product.

## 11. Will this help students catch up and learn better?

**It should help them *not fall behind* in the first place, which is even better than catching up.**

How it helps learning:
- Earlier engagement with material means more time for questions, TA visits, and deeper understanding
- Momentum blocks create retrieval practice opportunities (spacing effect)
- Students get a realistic sense of workload distribution, reducing last-minute panic

How it helps catching up:
- If a student falls behind in one area, the system surfaces it before it becomes critical
- The artificial due-date advancement creates buffer time for recovery
- Priority ordering ensures the most important catch-up tasks happen first

**Limitation:** The system helps with *when* to study, not *how* to study. This is where learnHarder integration becomes valuable — upShift gets you to the desk at the right time, learnHarder makes the time effective.

## 12. Will it help them gain time management skills? Or will it become a crutch?

**This depends entirely on design choices.**

How it could build skills:
- The re-estimate flow forces students to actively think about task scope and duration — this is a core time management skill
- Seeing the priority-ordered list teaches students *how* to prioritize (they can study the system's reasoning)
- Over time, students may internalize the momentum philosophy and apply it without the tool
- The system could gradually reduce its guidance as students demonstrate good habits (scaffolding → independence)

How it could become a crutch:
- If students blindly follow the list without understanding why, they learn obedience, not planning
- If the system is too prescriptive, students never develop their own judgment
- If the tool is always available, there's no incentive to internalize the skills

**Recommendations:**
- Show the *reasoning* behind each suggestion, not just the suggestion itself
- Periodically prompt students to plan their own day, then compare with the system's suggestion
- Track whether students' self-estimates improve over time (a measurable skill-building metric)
- Consider a "training wheels" mode that fades out over the semester
- Align with the existing project principle: the tool should make itself unnecessary over time
