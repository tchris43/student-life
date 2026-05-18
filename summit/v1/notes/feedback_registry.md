# Feedback Registry

**Single canonical home for all session-derived feedback on Summit.** Sourced from Taylor's own Summit sessions, Scott's sessions, tester sessions, and conversations about them. Aggregated here so Taylor doesn't have to remember which doc holds which finding.

**How to use:**
- Before sitting down with Scott → scan the `⏳ Scott-pending` rows.
- Before editing a component (Agent 1, Agent 3, onboarding, scoring, rendering) → scan that component's section.
- When new feedback emerges from any session → append it here AND to the relevant Scott-handoff doc if Scott-pending. Source docs stay as the long form; the registry is the index.

**Status tags:**
- `⏳ Scott-pending` — needs Scott's pedagogy input before any prompt change ships.
- `🛠 ready-to-ship` — decision is made, work is scoped, just needs implementation.
- `👁 monitor` — observed once, don't act yet; watch for recurrence.
- `✅ shipped` — landed; kept for one cycle as reference, then archived.

---

## Agent 1 (Intake)

- **2026-05-14 — A1 doesn't exit fast enough when verified-domain lands early.** Japanese session (`73ccb19b`): verified domain (golf) was confirmed by turn 5; A1 probed 9 more turns. User asked for content 3× and was deflected each time, then disengaged. Proposed rule: verified-domain pass succeeded + user has asked for content 2+ times → A1 hands off. **Status: ⏳ Scott-pending.** Source: `demo1_for_scott.md` § "Diagnostic findings 2026-05-14" finding 1.
- **2026-05-13 — Intake-sharpening proposal (generative opening).** Replace *"walk me through what X means to you"* with concrete scenario opening *"you're building X that does Y — walk me through how you'd think about it."* Same one-turn observed-production posture. **Status: ⏳ Scott-pending review.** Source: `agent1_intake_sharpening_proposal.md` (standalone doc on Scott's desk).
- **2026-05-13 — A1 cold-start tone may feel abrupt.** Scott noted Agent 3 can feel aggressive immediately on entry; the same risk applies to A1's opening. Scott's missionary-analogy framing — *"notice what belongs; hold them forward"* — suggests gentler first contact, especially for cold-forwarded users. Design-intentional currently (just assess scope, don't pressure-test), but worth monitoring. **Status: 👁 monitor.** Source: `scott_feedback_chrome_extension_2026-05-13.md`.

## Agent 2 (Synthesis)

- **2026-05-13 — Real Agent 2 prompt is still placeholder.** `summit/v1/prompts/agent2.md` is schema-aware placeholder. **The single most important field is `huge_vein`** — it drives the analogical bridge that is Summit's load-bearing differentiator. Scott's prompt needs explicit guidance on what makes a strong huge_vein, fallback patterns when no good bridge exists, expand-vs-pass-through behavior during synthesis. **Status: ⏳ Scott-pending.** Source: gameplan § "Implications for Tier 1 open decisions" + `demo1_for_scott.md` § "Agent 2 — the current placeholder prompt."

## Agent 3 (Core Loop)

- **2026-05-14 — A3 doubles down when an analogy is rejected.** Japanese session: A3 used golf-swing analogy; user said *"just focus on golf swing now"*; A3 replied *"We're using the golf swing to understand your Japanese problem"*. User disengaged immediately after. Proposed rule: clear-redirect signal ("no," "stop X," "let's just do Y") → drop the analogy and pivot, even if pedagogically working. **Status: ⏳ Scott-pending.** Source: `demo1_for_scott.md` § "Diagnostic findings 2026-05-14" finding 2.
- **2026-05-14 — A3 escalates pressure on terse responses.** Both Japanese + time-mgmt sessions: 2+ consecutive low-engagement answers ("not sure," one-word) → A3 re-asks same question with light rephrasing instead of pivoting. Proposed: drop abstraction level OR offer concrete next step OR acknowledge fatigue and wrap. **Status: ⏳ Scott-pending.** Source: `demo1_for_scott.md` § "Diagnostic findings 2026-05-14" finding 3.
- **2026-05-13 — Push-aggressiveness on foundational concepts.** Scott's Chrome-extension session: felt over-pushed on a foundational concept. May resolve when Agent 2's real prompt provides better "principles that don't need generation" guidance. **Status: 👁 monitor + ⏳ Scott-pending** (resolution likely via A2 prompt). Source: `scott_feedback_chrome_extension_2026-05-13.md`.
- **2026-05-06 — Analogy drift mid-thread.** JS-async self-session: A3 left the restaurant/chef/pantry analogy mid-thread and went technical; Taylor had to prompt "back to the analogy" twice to recover. **Status: 👁 monitor only** — don't edit prompt yet; watch for recurrence across more sessions. Source: `session_feedback_2026-05-06.md` finding 2.
- **2026-05-06 — Practice mechanics are thin.** JS-async session built 4 patterns then ended with ONE capstone diagnostic snippet; heavily scaffolded ("two more missing pieces"); no clean snippets mixed in; didn't pull from Taylor's actual `server.js` despite prompt request. Better: 3-5 small reps per pattern as it's built + free-recall framing + clean-snippet mixing + use actual codebase. Constraint: sessions stay short. **Status: ⏳ Scott-pending** (Drive-tier prompt.json change — pedagogy is Scott's). Source: `session_feedback_2026-05-06.md` finding 3.

## Rule 1 (no answer-giving)

- **2026-05-14 — Rule 1 misfired on "generate plan for me."** Time-mgmt session: user asked for a plan; A3 replied *"I'm a learning tool — I can only help you learn. What are you studying?"* But plan-generation IS the worked-example/scaffolding moment Scott opened the door for on 2026-05-13. Current behavior is the un-softened version — the softened framing has to land in the actual A3 prompt. **Status: ⏳ Scott-pending** (specifically: where's the line between "show me X" as scaffolding vs Rule 1 violation?). Source: `demo1_for_scott.md` § "Diagnostic findings 2026-05-14" finding 4.
- **2026-05-13 — Rule 1 strictness softens for scaffolding + source-material analysis** (Scott verbally opened this door). Worked examples (analyze this code snippet, read this quote) are now in scope. Pending: which prompts get the change, how the rule is worded. **Status: ⏳ Scott-pending** (formal v2.2 alignment). Source: gameplan § "Decisions made (modify Demo 1 plan)" item 6 + `demo1_for_scott.md`.
  - **Sub-nuance from Scott's Sweller riff:** scaffolding via worked examples is most justified for *intrinsic* cognitive load (code patterns, technical content) where the load is unavoidable, vs *extraneous* load (irrelevant context) where reduction is the goal. May factor into when the softened rule fires vs holds. Source: `scott_feedback_chrome_extension_2026-05-13.md` (cognitive-load theory section).
- **2026-05-13 — Vocabulary-name carveout is a defensible Rule 1 boundary.** Lexical labels = recognition territory, can be given. Conceptual claims about WHY = generation territory, never given. From Scott's Chrome-extension session ("content injection js" → "content script" was given, with immediate ask-back of the *reason*). Already implicit in v2.2; worth naming explicitly so it doesn't get accidentally tightened. **Status: ⏳ Scott-pending** (formalize in prompt). Source: `demo1_for_scott.md` § "Key design decisions" item 4.

## Onboarding flow (welcome → topic → expectations → intake)

- **2026-05-14 — Topic-fit gate on freeform.** A1 silently classifies user freeform topic as in-scope (concept-mastery) vs out-of-scope (skill-practice, life-coaching, open-ended-life-question). Out-of-scope → graceful redirect screen BEFORE intake starts. Drop-down options are pre-vetted in-scope, no gate needed there. **Status: 🛠 ready-to-ship** (Demo 1 build list item 6a in gameplan) **but ⏳ Scott-pending on the line** (which borderline topics like time-mgmt, communication skills should go through vs redirect). Source: gameplan Demo 1 build list 6a + `demo1_for_scott.md` § "Diagnostic findings 2026-05-14" finding 5.
- **2026-05-13 — Expectations-setting copy needed at start of experience.** Addresses builder's-bias gap: cold-forwarded prof needs to know Summit builds foundation first, application beat lands ~minute 8-10. Should ALSO include scope-of-Summit framing (concept-mastery, not skill-practice). **Status: 🛠 ready-to-ship** (Demo 1 build list item 6b). Source: gameplan Demo 1 build list 6 + 6b + `demo1_for_scott.md` § "Key design decisions" item 7.
- **2026-05-13 — Opening question framing: "Are you a student or a teacher?" → account → topic question.** First topic question framed as *"What's something you'd want to understand at a deep level?"* with optional drop-down (listening, leadership, communication, supply/demand — concept-rich examples). Frames expectations + agency from turn 1. **Status: 🛠 ready-to-ship** (already in gameplan deltas + Demo 1 build list item 6 step b/d, captured here for component completeness). Source: `scott_demo1_conversation_2026-05-13.md`.
- **2026-05-13 — Demo-vs-onboarding sequencing of "why Summit works."** For cold demos (forwarded prof, skeptical): can front-load OR let emerge at end. For real onboarding (user already chose Summit): wrap into the first experience so it's build-your-own-understanding, not a separate module. Branch on signup source (direct = onboarding-mode; forwarded = demo-mode). **Status: 🛠 ready-to-ship** (config branch on referral channel, not a new component). Source: `scott_demo1_conversation_2026-05-13.md`.

## Scoring / Rubric

- **2026-05-13 — Rubric v0.1 is the long pole for Demo 1.** Auto-scored v0 decision flipped 2026-05-13 afternoon. Wed evening text → Thursday AM target. Fallback: Taylor drafts placeholder from v2.2 spec, Scott red-lines async. **Status: ⏳ Scott-pending** (the load-bearing dependency for Demo 1 ship). Source: gameplan § "Afternoon decisions" item 3.
- **2026-05-13 — Score/report content needs session-transcript granularity.** Generic rubric ratings won't earn the prof's belief. Specific moment-references will: *"You went from 'they share a runtime' to articulating why isolation matters in 3 turns."* Implication: rubric design and report UX both need access to the actual session transcript, not just a final score. **Status: ⏳ Scott-pending** (input to rubric design). Source: `demo1_for_scott.md` § "Key design decisions" item 6.
- **2026-05-13 — Score/report's job is "trustworthy mastery signal to the prof."** Not "did they engage," not "did they hit X points." Reynolds' anecdote framing. **Status: ⏳ Scott-pending** (Scott hasn't weighed in on this framing directly). Source: `demo1_for_scott.md` § "Key design decisions" item 1.
- **2026-04-08 — L0 validation criteria need Scott's sign-off.** Draft L0 criteria exist (generation quality, rule fidelity, engagement, return intent, no breakdown). Scott never explicitly validated them in writing. Predates the 2026-05-12 reframe so may need refreshing against the Reynolds 2-demo plan before re-surfacing. **Status: ⏳ Scott-pending** (low priority during demo sprint; bring up post-validation). Source: `scott_update_2026-04-18.md` § "Phase 2 — L0, both markets."

## Rendering / UI

- **2026-05-06 — Markdown code-fence rendering.** Triple-backtick code blocks in tutor responses rendered as inline prose. **Status: ✅ shipped** (marked v14.1.4 + role-conditional rendering landed 2026-05-07 per cold-read debt entry). Source: `session_feedback_2026-05-06.md` finding 1.

## Tester feedback (non-Scott, non-Taylor)

- **2026-04 — Noah (Aptive) — rejection-tolerance measurement is the #1 D2D value prop.** Noah's unsolicited wish: *"measure how reps handle rejection under pressure."* Summit's Push Back / struggle sequence naturally produces this signal. Implementation idea: load a rep pitch into Summit, generate a customer-avatar that pushes back relentlessly, audit rule tracks pushback-recovery delta over time. Not Demo 1 work — D2D-track item that connects to the parallel Scott-D2D arc. **Status: 🛠 ready-to-ship** (post-Reynolds, when D2D track resumes). Source: `noah_aptive_interview_2026-04.md` § "Synthesis — #1 thing."

## Schema / validation gaps (cold-read findings)

These were surfaced during cold-reads of gameplan.json schema rather than from session feedback proper, but listed here for completeness — they're concrete bugs that affect production behavior.

- **2026-05-05 — gameplan.json whitespace bug.** `minLength: 1` on `course_id` doesn't reject whitespace-only strings (`"   "` passes). Fix: add `pattern: "\\S"` to the section 5 course_id constraint. **Status: 🛠 ready-to-ship.** Source: `gameplan_taylor_notes.md` § "Follow-up agenda."
- **2026-05-05 — gameplan.json section 5 (allOf + if/then) has no regression tests.** Needed: mode=course + course_id=null → fail; mode=standalone + course_id="abc" → fail; whitespace-only course_id → fail (after bug fix); enum case-sensitivity (mode="Course" → fail). **Status: 🛠 ready-to-ship** (logged in `test_debt.md` if not already). Source: `gameplan_taylor_notes.md` § "Follow-up agenda."

## Workflow / dogfood-tracking gaps

- **2026-05-05 — `dogfood_observations.md` referenced but doesn't exist.** `summit_review_topics.md` calls out tracking session-quality observations from Taylor's own Summit study sessions in a `dogfood_observations.md` file. That file was never created, so observations from Taylor's dogfood sessions (JS-async, prompt-caching, etc.) live nowhere durable. The feedback registry partially serves this now, but a dedicated dogfood-observations file would catch finer-grained per-session UX notes that don't rise to registry-level. **Status: ❓ unclear** — decision: roll into this registry, or split out? Default: roll in unless volume grows. Source: `summit_review_topics.md` § "Notes on running these as Summit sessions."
- **2026-04-01 — Standardized tester-feedback collection never built.** Scott's directive at the April 1 demo session: *"create Google Forms or baked-in survey questions after each session"* for the 5-10 person tester pool. Doesn't appear to have been built. The 2026-05-12 reframe pulled focus to Reynolds 2-demo sprint, so the original tester pool is paused — but post-validation when broader pilot testing resumes, a standardized feedback mechanism is a real gap. The current ad-hoc feedback flow (Taylor reads Supabase transcripts manually) doesn't scale past a handful of testers. **Status: 👁 monitor** (revisit when pilot testing resumes post-Reynolds). Source: `work_meetings/scott_demo_session.md` § "User Testing Plan."

## Production-readiness gaps surfaced by Scott's Chrome-extension session 2026-05-13

- **Application beat is missing for build-style topics.** Session built principles 1-4 of the gameplan but never moved to "open a text editor and write your manifest.json." Painful for build-style topics (Chrome extensions, programming); not a problem for conceptual topics (listening, leadership, Bayes). Implications: (a) Demo 1 v1 leans drop-down toward conceptual; (b) production needs a real "application phase" component of Agent 3 or a fourth agent stage. Connects to Rule 1 softening (worked-example analysis is the missing piece). **Status: ⏳ Scott-pending** (production-stage design, not Demo 1). Source: `demo1_for_scott.md` § "Key design decisions" item 2.
- **Session length: 9 min felt right to Scott but won't to all cold users.** Real session was 9 min mid-Push-Back; full would be 12-15 min. Risk for cold-forwarded profs without expectations-management framing. Two cheap mitigations: time/progress indicator + expectations-setting copy. Latter is in onboarding flow item 6b. **Status: 🛠 ready-to-ship (expectations copy)** + 👁 monitor (progress indicator deferred). Source: `demo1_for_scott.md` § "Key design decisions" item 7.

---

## Per-session source docs (long-form context for the registry rows above)

- `session_feedback_2026-05-06.md` — Taylor's own Summit-on-self session (JS async)
- `scott_chrome_extension_session_supabase.md` — Scott's Chrome-extension session transcript pulled from Supabase
- `scott_feedback_chrome_extension_2026-05-13.md` — Scott's feedback conversation after using Summit
- `scott_demo1_conversation_2026-05-13.md` — Scott's Demo 1 design conversation
- `agent1_intake_sharpening_proposal.md` — standalone proposal on Scott's desk
- `demo1_for_scott.md` — Scott-handoff doc consolidating all Demo 1 decisions + open questions

**Session transcripts** (raw, from Supabase) — query directly when needed:
- `73ccb19b-c6f3-49c0-ac61-07b8ec34e340` (Taylor 2026-05-14, Japanese)
- `7fba3cc3-89b4-4cca-a685-2bf2f6a062e4` (Taylor 2026-05-14, time-mgmt)
- `65218e3d-f42f-41c9-a992-9113fcb60281` (Scott 2026-05-13, Chrome extension)
