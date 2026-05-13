# Demo 1 — quick map for Scott

> **Draft — Taylor to review/edit before sending.** Claude scaffolded this from the 2026-05-12 brainstorm. The WHY sections in particular should be in Taylor's voice before this goes out — paraphrase or rewrite freely.

---

Hey Scott — I've been thinking through what Demo 1 looks like for Reynolds (due ~Sun 2026-05-17). Want your read before I commit. Map below — not a pitch, just shape + reasoning. Subject to change.

## The structure I'm planning

Three paths from one landing page. Forwarded prof picks:

**Path A — 7-min curated demo (the hook).** One pre-baked topic, no intake, on rails. Strong 7-min session driving toward a sharp "aha" moment. Ends with score+report.

**Path B — bring-your-own (~20 min).** Real intake → personalized gameplan → real Summit experience. Their topic. For profs who clicked through A and want to see Summit work on something they care about.

**Path C — "Learn how Summit teaches" (~3 min).** Short explainer of the pedagogy + your spec at high level. For profs who want to vet the theory before trying the tool.

Path A is the door. B and C are upgrades from the same landing page.

## Key decisions + WHY

### 1. The score/report's job is "trustworthy mastery signal to the prof"

This came from a Reynolds anecdote 2026-05-12: he has students walk into office hours wanting to learn topic X (his example was "how do I build a Chrome extension"), and he wishes he could point them at Summit and have them come back when Summit says they understand.

Why this matters for the rubric you're drafting: the design constraint is **would a prof BELIEVE this verdict about their student?** — not "did the student engage," not "did they hit X points." The rubric has to earn that belief.

### 2. No pre/post quiz in Demo 1

We spent a chunk of the brainstorm on a pre-quiz / post-quiz mechanic — the prof attempts comprehension questions before and after the session, sees their delta as proof. Dropped because:

- The *felt* delta during the session is more credible than any quiz-measured delta — if Summit's loop genuinely lands, the prof feels it without needing measurement
- Bolting quizzes onto Demo 1 drifts product framing toward standardized testing — exactly the anti-positioning we've held
- Session-natural outputs (end-of-session articulation, transcript, score+report) already give the prof something tangible to leave with

Risk we're accepting: if a 7-min Summit session doesn't reliably produce a felt "I get it now" moment, the demo falls flat — but that's a Summit-core problem, not a demo problem, and no quiz would fix it.

### 3. Path A leans on felt delta + score+report as the legitimacy layers

Two layers stacked:
- **Primary:** the prof's own experienced shift in understanding during the session
- **Secondary:** your rubric, applied to their session, surfaced in the score+report

If layer 1 works, layer 2 is academic confirmation. If layer 1 doesn't work, layer 2 can't save it.

## Where I need your input

- **Rubric v0.1.** Placeholder fine — happy to scaffold a draft from the v2.2 spec for you to red-line if that's faster. Just need a defensible scoring shape by mid-week so I can hand-score Path A sessions.
- **Path A topic.** Constraint: must be one most profs across most departments won't already know. Candidates I'm considering: Bayes' false-positive paradox, compound-interest nonlinearity, how vaccines train the immune system, why airplanes fly (Bernoulli vs Newton), how LLM prompt caching works. Need a sharp "aha" beat in 7 min. Which would you pick? Or something better?
- **Intake's generative opening — broad or targeted?** Agent 1's current opening (Rule 3 in `agent1.md`) is intentionally broad: *"Walk me through what [topic] means to you — wherever you are with it."* The pedagogy logic is production over self-report — let the learner produce, observe the structure, calibrate from there. But the openness can produce thin data when the answer is vague. I'm considering hand-crafting a **sharper, topic-specific generative opening for Path A's curated topic** — still production-based, but concrete. Example for Bayes: *"Imagine a friend just got a positive COVID test. Walk me through how you'd think about whether they're actually positive."* That surfaces real structural data in 1-2 turns instead of needing several follow-ups against a vague answer. Is the sharper version still consistent with v2.2's intent for Rule 3, or does it cross into something Rule 3 was deliberately keeping out? I want your read before I touch the prompt.
- **Anywhere else the pedagogy direction above doesn't fit v2.2.** Push back hard.

## Still open after we talk
- Path A topic locked
- Hook / first 60 seconds
- Failure modes
- CTA + pricing
