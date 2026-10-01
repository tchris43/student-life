# Feedback Registry

**Single canonical home for all session-derived feedback on Summit.** Sourced from Taylor's own Summit sessions, Scott's sessions, tester sessions, and conversations about them. Aggregated here so Taylor doesn't have to remember which doc holds which finding.

**How to use:**
- Before sitting down with Scott → scan the `⏳ Scott-pending` rows. The **pedagogy subset** is also collected, owner-organized and Scott-meeting-ready, in `scott_pedagogy_queue.md`.
- Before editing a component (Agent 1, Agent 3, onboarding, scoring, rendering) → scan that component's section.
- When new feedback emerges from any session → append it here AND to the relevant Scott-handoff doc if Scott-pending. Source docs stay as the long form; the registry is the index.

**Status tags:**
- `⏳ Scott-pending` — needs Scott's pedagogy input before any prompt change ships.
- `🛠 ready-to-ship` — decision is made, work is scoped, just needs implementation.
- `👁 monitor` — observed once, don't act yet; watch for recurrence.
- `✅ shipped` — landed; kept for one cycle as reference, then archived.

---

## Scanned-source OCR — the text review stop (2026-08-20)

| Date | Finding | Status |
|---|---|---|
| 08-20 | **Taylor, first real run:** the flow WORKED end to end (upload -> pages -> OCR -> review -> accept -> carve), but the review screen "looks kinda overwhelming." Verbatim: *"looks kinda overwhelming. But it did work."* This is the accept-not-edit divergence failing in practice: the spec says the stop optimizes for ACCEPT and that editing is the escape hatch, but a full chapter in a monospace pane reads as a proofreading assignment. Shipped as `568bc14`. | 🛠 ready-to-ship |

Source doc: `notes/specs/scanned_source_ocr_spec.md` (see the DIVERGENCES section — this
is that divergence being violated by the implementation, not a new decision).

## Agent 1 (Intake)

- **2026-05-14 — A1 doesn't exit fast enough when verified-domain lands early.** Japanese session (`73ccb19b`): verified domain (golf) was confirmed by turn 5; A1 probed 9 more turns. User asked for content 3× and was deflected each time, then disengaged. Proposed rule: verified-domain pass succeeded + user has asked for content 2+ times → A1 hands off. **Status: ⏳ Scott-pending.** Source: `demo1_for_scott.md` § "Diagnostic findings 2026-05-14" finding 1.
- **2026-05-13 — Intake-sharpening proposal (generative opening).** Replace *"walk me through what X means to you"* with concrete scenario opening *"you're building X that does Y — walk me through how you'd think about it."* Same one-turn observed-production posture. **Status: ⏳ Scott-pending review.** Source: `agent1_intake_sharpening_proposal.md` (standalone doc on Scott's desk).
- **2026-05-13 — A1 cold-start tone may feel abrupt.** Scott noted Agent 3 can feel aggressive immediately on entry; the same risk applies to A1's opening. Scott's missionary-analogy framing — *"notice what belongs; hold them forward"* — suggests gentler first contact, especially for cold-forwarded users. Design-intentional currently (just assess scope, don't pressure-test), but worth monitoring. **Status: 👁 monitor.** Source: `scott_feedback_chrome_extension_2026-05-13.md`.

- **2026-06-08 — Internal agent scaffolding leaks to the learner; A1→A3 transition is not seamless.** Session-2 transcript showed three dev/observability artifacts rendered to the learner: (1) the `[Agent N — phase — Tier N]` identifier tags (prompts instruct them: `agent1_returning.md:23`, `agent3.md:31-33`); (2) the four-field `a/b/c/d` handoff block, emitted by A1 as visible prose (`agent1_returning.md:95-130`) when it should pass to A2 silently; (3) the "Game Plan built" notice marking the A1→A2→A3 seam (`index.html:1006-1011`). Taylor: *"it shouldn't show the handoff and it should be a smoother transition."* Cleanest fix moves the handoff onto the `end_intake` tool input (mirrors `end_loop`'s JSON payload, `server.js:1840`) so A2 reads structured input instead of prose, drops the identifier-tag instructions (or strips server-side), and removes/softens the "Game Plan built" notice so the handoff is invisible. **Status: 🛠 ready-to-ship — Taylor owns** (mechanical/orchestration + frontend, not pedagogy). Source: session-2 transcript, this conversation 2026-06-08. Diagnosis verified against prompts + server.js + index.html.
- **2026-06-18 — A1→probe transition is jarring in a project's first session.** Taylor running the projects first-session flow: in session 1, A1 does intake then auto-converts/redirects into the probe, and the jump feels abrupt to the learner. Sibling to the 2026-06-08 "A1→A3 transition is not seamless" item above (same class: a hard seam where one agent/mode hands to the next with no bridge). The first-session bridge fires via `firstSessionProbeRedirect` in `index.html:~1060-1067` (stash disclosure → redirect to `probe.html` after the intake stream closes); the probe then opens cold on the Prober's first turn (no warm-up by design — `agent_prober.md:23`). Needs a smoothing pass: a transition affordance / framing line so the learner understands they're moving from intake into the diagnostic, rather than being dropped into it. **Status: 👁 monitor → partial fix shipped 2026-06-26.** Probe-on-project round: `index.html` now shows a "Starting your diagnostic" transition (with dot animation) + a ~0.9s beat before the `probe.html` redirect (on `main`, deployed), so the hand-off reads as intentional rather than an instant cut. The deeper seam — a hard page-redirect to a *separate* probe page — remains; making the probe render inline would be the full fix. Source: Taylor 2026-06-18, projects session-1 observation; partial fix Taylor 2026-06-26. Related: `first_session_probe_plan.md`, `project_summit_ux_concerns_backlog` memory.
- **2026-06-26 — On a fresh project's first session, A1 greets "welcome back" and double-asks scope before using the uploaded material.** Taylor smoke-testing probe-on-project (session `451d4508`): session 1 of a brand-new project opened with *"Hey, welcome back. What are we working on today?"* then *"What's the topic?"* — two generic scoping turns — before A1 pulled the actual topic ("market failures") from the uploaded source. Two threads: **(a)** the "welcome back" *returning*-variant greeting on a project's **first** session reads wrong — verify `selectAgent1Prompt`'s variant choice for a first-session project (orchestration, **Taylor owns**); **(b)** A1 asks generic scope questions before consulting project material it already has — when source files exist, A1 should lead from them (A1-prompt, **Scott's lane**). Sibling to the 2026-06-18 transition item + the 2026-05-14 "A1 doesn't exit fast enough" family. **Status: (a) 🛠 ready-to-ship (Taylor — verify first); (b) ⏳ Scott-pending.** Source: Taylor 2026-06-26 probe-on-project smoke.
- **2026-07-17 — A1 leaked its private reasoning to the learner on a curriculum-designed project's first session.** Learner's first message was the model's full deliberation ("session_index: 1... I'm in returning mode... GLOBAL LEARNER CONTEXT... wasn't provided to me") followed by the actual greeting. Two stacked causes: **(1)** `selectAgent1Prompt` (`server.js:1314-1315`) routes to `agent1_returning` whenever a master gameplan exists — but a curriculum-designed project *has* a master on session 1, so the returning prompt fired with its false "you have met this person / prior-session memories are loaded" premises (`agent1_returning.md:21`) against a context showing `session_index:1`, empty `prior_session_summaries`, and no global-learner block → the model narrated the contradiction; **(2)** `callModel` sends no extended-thinking channel (`server.js:696-708`), so any think-out-loud text streams straight to the learner. **Fixes shipped 2026-07-17:** OUTPUT DISCIPLINE leak-guard added to `agent1.md` + `agent1_returning.md` (never write reasoning/meta-commentary — learner-facing text only); and a "first session in this project" branch in `agent1_returning.md` teaching A1 to detect `session_index:1`/empty summaries and open honestly *without* re-running full intake (per Taylor: don't make the learner feel they're reanswering questions — decision 2b, keep returning routing + fix the prompt). Resolves thread (a) of the 2026-06-26 row below via the prompt rather than the routing. **Status: leak-guard 🛠 shipped (Taylor — mechanical); first-session branch ⏳ Scott-pending review** (changes A1 opening behavior — Scott's pedagogy lane; wording is Claude-drafted and wants Scott's bless/refine). Source: Taylor 2026-07-17, curriculum-designer first-session observation. Diagnosis verified against `server.js` + `agent1_returning.md`.
- **2026-07-17 — A1 ran a full teaching session in "intake," blowing past its 2–5-turn / do-not-teach spec.** LED-display sales-training project, curriculum-designed, session_index 1 (returning mode, first-session branch). A1's session-1 orientation worked (opened honestly "New project… you're not new to the climb," oriented from the master gameplan, invented no fake last session — the first-session branch above did its job). **But then A1 taught the entire foundation unit** across ~14 learner turns: defined pixel pitch, refresh rate, and brightness; gave numeric thresholds (P4≈4m viewing rule, 3,840Hz broadcast floor, indoor/outdoor nits ranges); corrected the learner twice ("Almost — actually the opposite problem"); filled every gap. That is Agent 3's job. Directly violates `agent1_returning.md`: *"Expected length: 2–5 turns"* (line 90), *"Two or three turns is plenty"* (line 127), and line 41 *"You do not teach… You do not fill gaps… You do not rescue a stuck learner."* Likely cause: A1 over-reads movement 3's "bring today's principle alive" (a spark/read move) as "teach the principle." **Downstream harms:** (i) redundancy — A2/A3 haven't run yet at `end_intake`; A3 will teach this foundation again from the gameplan; (ii) it runs *against* impatience — the learner tried to skip to the upgrade pitch **twice** ("can we talk about how to actually do the pitch?" / "Let's shift gears") and got *more* teaching each time (live instance of the 2026-07-17 Socratic-strictness/impatience tension, § Rule 1 — and note it cuts opposite to "make intake feel like progress": this learner wanted *less*). **Taylor's framing** ("shorten intake, or make it feel like progress?") assumes intake behaved as designed — it didn't. **The load-bearing fork (decide before shipping either):** (1) **bug — Scott's lane:** tighten the principle-alive move so it stops at the *read*, not a lesson; or (2) **formalize — Taylor + Scott:** if immediate-climb is good UX (learner clearly valued the teaching), move the foundation teach into A1 *by design* and dedupe A3 — don't let it happen by accident and pay in redundancy. Sibling to the 2026-05-14 "A1 doesn't exit fast enough" family (over-probing) — this is the more severe cousin (over-*teaching*). **Status: ⏳ Scott-pending** (teach-boundary is pedagogy) **+ Taylor-owned product question** (#1 vs #2 architecture call). Source: Taylor 2026-07-17, LED-display session transcript. Diagnosis verified against `agent1_returning.md`.
- **2026-05-28 — Analogy in intake feels random / not always helpful.** Taylor's standalone sessions: A1's analogy during intake sometimes lands as arbitrary rather than illuminating. Already discussed with Scott (he's iterating). Likely intersects the 2026-05-26 best-analogy-default change (default to the strongest analogy *for the principle*, not the learner's domain) — verify whether that change, once it lands in the A2/A3 prompts, also tightens A1's intake-phase analogy use. Taylor can partly pre-empt with expectations copy in the intro / slide deck. **Status: ⏳ Scott-pending** (pedagogy) + onboarding-expectations mitigation (Taylor owns). Source: Taylor standalone sessions 2026-05-28.

## Agent 2 (Synthesis)

- **2026-05-28 — Synthesis truncated on a large project gameplan; Scott had to retry 3× before it worked.** Session `913001e5` fired 5 A2 calls (3 HTTP retries), every output pinned at 2043-2048 against the old `max_tokens: 2048` cap → `produce_gameplan` JSON truncated mid-structure → Ajv fails → user re-triggers. Root cause: 2048 was a stale guess from the May 12 build (when A2 was Sonnet) that projects outgrew (`decomposed_source_material` + `curriculum` push project gameplans to ~2048+ output tokens; standalone gameplans stay 700-1500). Fix: raised `AGENT_CONFIG.synthesis.max_tokens` → 8192 (ceiling not a charge; Haiku 4.5 supports 64K; this non-streaming call stays ≤16K SDK guard). **Status: ✅ shipped.** Source: Supabase forensics 2026-05-28 (`token_usage` endpoint='synthesis'); DEBUGGING.md § Three-Agent Synthesis.
- **2026-05-29 — Project source uploads truncate silently at 200K chars; A2 builds a gameplan from partial input with no signal.** `server.js:3791-3794` (POST `/api/projects/:id/source`) only `console.log`s on truncation — no UI warning, no `truncated` flag on the response, no badge in the project source list. The OLDER upload path (`server.js:945-967`) already returns `truncated: bool` in its response; the projects path was a regression from that pattern. Failure mode: user uploads `server.js` (~115K) thinking they're giving A2 the full file → silently fits; user uploads a 250K-char doc → A2 sees the first 200K, gameplan synthesis runs against a fragmentary view, user has no idea which fragment was used. Same class as the 2026-05-28 max_tokens truncation above (A2 output truncated by stale cap) — this is A2 INPUT truncated by stale UX. Fix shape: (a) return `{ truncated: true, originalLength, truncatedLength }` on the source upload response; (b) frontend banner on truncated uploads; (c) badge `(truncated to N chars)` in the project source list; (d) optionally: reject above-cap uploads with a 413 + clear message, rather than truncating. **Status: 🛠 ready-to-ship.** Source: Taylor 2026-05-29 surfaced during Summit-project-setup conversation; design verified against server.js call sites + the existing pattern in the older upload path.
- **2026-05-13 — Real Agent 2 prompt is still placeholder.** `summit/v1/prompts/agent2.md` is schema-aware placeholder. **The single most important field is `huge_vein`** — it drives the analogical bridge that is Summit's load-bearing differentiator. Scott's prompt needs explicit guidance on what makes a strong huge_vein, fallback patterns when no good bridge exists, expand-vs-pass-through behavior during synthesis. **Status: ⏳ Scott-pending.** Source: gameplan § "Implications for Tier 1 open decisions" + `demo1_for_scott.md` § "Agent 2 — the current placeholder prompt."

## Agent 3 (Core Loop)

- **2026-07-29 — Push Back's guided reading has never been observed firing; raw project source removed from A3's context.** `prompts/agent3.md:328-340` specifies Push Back as working *through* the source material — "break source material into small chunks (paragraph, page, key passage)." Taylor's observation: **he has never actually seen the guided reading happen**, and his read on why is that learners enter at a high tier, so the descent never reaches the ceiling where Push Back's chunk-the-text move would engage. That makes this the *only* place the raw source would have mattered. Same day, the whole-corpus raw-source injection was removed from the chat system prompt (`server.js` ~L2683, Taylor ruled) — it was never phase-gated, so it had also been feeding raw source to A1 in violation of A1's own SOURCE WALL rule (`agent1.md:63`), and it scaled with TOTAL source size, pushing a large multi-chapter source (Isaiah 36-66, ~200k chars) past `SERVER_CAP_CHARS` and getting the turn rejected outright. A3 now teaches from the per-session `decomposed_source_material` slice, which is what `schemas/gameplan.json:216` always specified ("A3 never re-reads the raw source"). **Two open threads:** **(a)** *why does guided reading never fire?* — if the descent genuinely never bottoms out, either the tier entry point is mis-set or Push Back is effectively dead code in the pedagogy (Scott's lane — is a Push Back that never runs a bug or correct behavior?); **(b)** *if we do want it back*, Taylor's proposal is **RAG as the mechanism** — retrieve the specific passages this session's units need, rather than restoring a whole-corpus dump. That is the retrieval-shaped version of the problem (we don't know in advance which passage the ceiling lands on), and it's the second real RAG use case alongside standalone-in-project sessions. **Status: 👁 monitor** (logged, not fixed — Taylor ruled "just log this error for now") **+ ⏳ Scott-pending** on thread (a). Source: Taylor 2026-07-29, this conversation. Long form: `file_upload_taylor_notes.md` § "Where RAG actually earns its keep." Diagnosis verified against `server.js`, `agent3.md`, `agent1.md`, `schemas/gameplan.json`.

- **2026-05-14 — A3 doubles down when an analogy is rejected.** Japanese session: A3 used golf-swing analogy; user said *"just focus on golf swing now"*; A3 replied *"We're using the golf swing to understand your Japanese problem"*. User disengaged immediately after. Proposed rule: clear-redirect signal ("no," "stop X," "let's just do Y") → drop the analogy and pivot, even if pedagogically working. **Status: ⏳ Scott-pending.** Source: `demo1_for_scott.md` § "Diagnostic findings 2026-05-14" finding 2.
- **2026-05-14 — A3 escalates pressure on terse responses.** Both Japanese + time-mgmt sessions: 2+ consecutive low-engagement answers ("not sure," one-word) → A3 re-asks same question with light rephrasing instead of pivoting. Proposed: drop abstraction level OR offer concrete next step OR acknowledge fatigue and wrap. **Status: ⏳ Scott-pending.** Source: `demo1_for_scott.md` § "Diagnostic findings 2026-05-14" finding 3.
- **2026-05-13 — Push-aggressiveness on foundational concepts.** Scott's Chrome-extension session: felt over-pushed on a foundational concept. May resolve when Agent 2's real prompt provides better "principles that don't need generation" guidance. **Status: 👁 monitor + ⏳ Scott-pending** (resolution likely via A2 prompt). Source: `scott_feedback_chrome_extension_2026-05-13.md`.
- **2026-05-06 — Analogy drift mid-thread.** JS-async self-session: A3 left the restaurant/chef/pantry analogy mid-thread and went technical; Taylor had to prompt "back to the analogy" twice to recover. **Status: 👁 monitor only** — don't edit prompt yet; watch for recurrence across more sessions. Source: `session_feedback_2026-05-06.md` finding 2.
- **2026-05-06 — Practice mechanics are thin.** JS-async session built 4 patterns then ended with ONE capstone diagnostic snippet; heavily scaffolded ("two more missing pieces"); no clean snippets mixed in; didn't pull from Taylor's actual `server.js` despite prompt request. Better: 3-5 small reps per pattern as it's built + free-recall framing + clean-snippet mixing + use actual codebase. Constraint: sessions stay short. **Status: ⏳ Scott-pending** (Drive-tier prompt.json change — pedagogy is Scott's). Source: `session_feedback_2026-05-06.md` finding 3.

- **2026-05-28 — A3 gets stuck on one detail and pushes too hard.** Taylor's standalone sessions: A3 over-fixates on a single sub-point and keeps pressing past usefulness. Hypothesis: worse when the chosen topic is broad. Source-side mitigation Taylor can own: set the expectation that a standalone session targets a *very specific* topic, not a broad one (intro/expectations copy). Pedagogy lever (Scott): pressure-calibration / when to release a thread. Related to 2026-05-14 "A3 escalates pressure on terse responses." **Status: ⏳ Scott-pending** (pedagogy) + onboarding-expectations mitigation (Taylor). Source: Taylor standalone sessions 2026-05-28.
- **2026-07-17 — Teaching sessions don't hold their stated length; no in-session progress visibility.** Taylor: when the learner says "15 minutes" at design, Summit doesn't make the session ~15 min, and there's no progress bar so the learner can't see how close to done they are. Root: the session has no time-scoped scope contract — the stated minutes are collected at intake then discarded (no minutes field on the gameplan; A3 is clock-blind by design, "mastery over time"). Design locked 2026-07-17: (a) principle-count progress bar (`n of N` from `principle_hierarchy`, mirrors the design-intake bar); (b) explicit intake question capturing per-sitting minutes → sizes the content slice (Master-Architect for courses, A2 for standalone) as a **target, not an enforced cutoff** (no runtime wrap — would fight mastery-over-time); the bar is the learner's self-pacing lever. Schema field `session_length_target_minutes` ships optional/dark. **Status: ⏳ Scott-pending** — shared-todo **#150** sent for his read on intake wording, architect trade-off of length-target vs dependency-completeness, and whether target-only suffices. Full capture: `project_summit_session_length_and_progress_bar` memory. Source: Taylor 2026-07-17. Nothing coded yet.
- **2026-05-28 — A3 anchors on the learner's stated reasoning and doesn't broaden.** When Taylor gives a reason for something, A3 sticks with that frame and doesn't expand to other candidate reasons — so Taylor can't tell whether he explored the full space. Examples: pickleball-shot session stayed on "getting burned"; sleep session stayed on "interrupting the sleep cycle"; neither widened to alternative causes/principles. Taylor flags this as a **potential pedagogy error** (premature narrowing on the learner's first hypothesis vs. surveying the space first). **Status: ⏳ Scott-pending** (pedagogy — exploration breadth before depth). Source: Taylor standalone sessions 2026-05-28 (pickleball, sleep).
- **2026-05-28 — A3 drills very deep even when the topic scope is small.** However narrow the topic, sessions go extremely deep. Proposed lever: an explicit *"how deep do you want to go?"* calibration. Same family as the 2026-05-19 Scott items "A1 sub-question: how much time do you have?" + the session-arc/cut-off problem. Could be prompt-side (A1/A3 asks) and/or onboarding-side (user picks depth). **Status: ⏳ Scott-pending** (pedagogy) + onboarding-control candidate (Taylor). Source: Taylor standalone sessions 2026-05-28.
- **2026-05-28 — A3 excelled at teaching AI-assisted coding for a junior dev (positive signal).** Taylor: Summit "did a beautiful job helping me try to learn how I can write better AI-assisted code as a junior dev." This is the verify-AI-code dogfood project (id `ef02c977…`). Strong positive signal for the projects feature + the diagnose-AI-code use case — worth pointing to in faculty / Reynolds framing. **Status: ✅ positive / 👁 keep doing.** Source: Taylor 2026-05-28.
- **2026-07-10 — A3 announced the close but never posed the transfer problem; the learner saw no close and A4 scored a filler reply (todo #126).** Scott's live session `306364ef` (Isaiah 27-30, dev-draft prompts): A3 ended its turn on a bare lead-in — *"That's the full arc… Now — the close."* — and called `end_loop(close_type='transfer_problem')` with the actual problem only in the hidden `application_problem` tool field. The learner had nothing to answer, typed "ok", and A4 scored the "ok". `agent3.md` § The Close requires pose-then-`end_loop` in ONE turn (the visible message IS the posed problem). **Two-part fix:** (a) **Taylor — shipped 2026-07-17:** backend guard `posedProblemVisible` soft-fails a transfer_problem close when A3's visible text is shorter than the tool's problem copy → stays in `loop`, A3 re-poses (length proxy, fail-open; unit-tested `posed-problem-visible.test.js`; DEBUGGING.md § Close). (b) **Scott — prompt side:** the current agent3 draft must forbid splitting the close across messages (announce-now, pose-next). **Status: (a) ✅ shipped (Taylor); (b) ⏳ Scott-pending — shared_todo #145.** Source: todo #126 diagnosis (this conversation 2026-07-17), verified against sessions/messages DB + server.js close handler.

- **2026-07-24 — 🔴 A3 makes the learner GENERATE VOCABULARY LABELS, and won't release. Cold outside learner quit the session.** First outside-observer session (natalierenae924, non-technical, financial-literacy project) watched live by Taylor. A3 asked the learner to produce the *word* for a concept she'd already explained correctly — 7 separate times — with escalating hints instead of supplying the label. She answered **"I don't know" 5×** (twice as *"i don't knoww"*); every time A3 re-asked with a new hint rather than giving the term. At 03:03 she typed **"Can you stop teaching me vocabulary?"** — A3 replied *"Fair — I hear you"* then **argued why vocabulary matters**, taught another term, and asked for two more labels. A3 also said the quiet part out loud: *"But I'm looking for a specific tool."* She quit mid-question: **"Can we end the session?"** Session ran **32 min on 4 leaf terms** of a unit the Architect had scoped as *"quick — you already know a lot of this."* Turn ratio across 44 A3 exchanges: assistant ~198 chars, learner **~22 chars** (≈4 words) — that ratio *is* the "fishing for answers" feeling. **Taylor's rules:** (a) generate **concepts**, never **vocabulary** — labels are arbitrary, unreachable by reasoning; (b) **teach vocabulary first**, then generate concepts with the labels in hand; (c) pre-check which terms the learner already knows; (d) **"I don't know" = move on**, not retry; (e) accept the first reasonable answer; (f) never push for a specific answer unless the learner claimed to know it; (g) an explicit stop signal changes behavior *before* any defense of the method. **Note: the fix was already decided and never shipped** — see Rule 1 § 2026-05-13 "vocabulary-name carveout" (Scott's own words: lexical labels = recognition territory, can be given). **Status: ⏳ Scott-pending (pedagogy — highest priority) + 🛠 the 2026-05-13 carveout is ready-to-ship into `agent3.md`.** Source: `session_feedback_2026-07-24_natalie.md` §§ 2, 3.A–B; transcript `notes/transcripts/session_2026-07-24_natalierenae924.md`.
- **2026-07-24 — 🟠 A3 question quality: obvious answers, "name your own category," and math the learner shouldn't do.** Same session. Examples: *"When you look at your budget, what are the two sides of it?"* (obvious → reads as condescending); repeated *"what do you call that?"* about the learner's own habits (no learning content); mental arithmetic asked mid-concept. Learner wrote **"I am dumb"** 8 min in. Taylor: *"it asks some questions to make her feel dumb"* / *"it should not ask questions that a person would feel uncomfortable asking."* **Concrete reference Taylor named for the prompt:** *Preach My Gospel* — "Asking Questions" / **ineffective questions** section, as teachable question-quality doctrine to fold into `agent3.md`. **Tone lever:** the learner's own humor ("magic money", "noplus") got a "Ha —" and was dropped; Taylor wants it *used* — *"a lot more fun if it threw your own sarcastic comments back into the teaching."* Also: *"maybe it could do a little more teaching"* (expository beats where content is definitional — not a strictness dial). **Status: ⏳ Scott-pending.** Source: `session_feedback_2026-07-24_natalie.md` § 3.C.
- **2026-07-24 — ✅ The final application task is the shape the whole session should have.** Same session, positive signal: A3's close asked her to apply the day's terms to her *own real budget* and name a real risk + the tool she'd reach for. Taylor: *"She really likes the final application tool. Maybe we need to make more questions like this."* Concrete, personal, no guessing — the opposite of the vocabulary-hunt. Worth studying as the template for mid-session beats, not just the close. **Status: ✅ positive / 👁 keep doing + candidate to replicate mid-session.** Source: `session_feedback_2026-07-24_natalie.md` § 3.D.
- **2026-08-04 — 🔴 A3 posed THE CLOSE at unit 6 of 11, ending the session ~half-taught.** Scott's Isaiah 40 session (`275fbee9-382e-429e-908d-d26e27969c55`, 108 messages, 2026-08-03 17:20 → 2026-08-04 16:24). A2's gameplan carried ONE session with 11 focus principles (A0, A1, A2, A3, v40A–F, C) and `session_length_target_minutes: 52`. A3 self-reported `⟦6/11⟧` on the very turn where it wrote *"Now you have the full shape. Let me pose the closing problem"* (msg 13422) — so v40E, v40F and C were never built, and the close's rubric graded ground the session hadn't taught. `agent3.md:563` ("Scope, not form, is calibrated… you re-size only if the session deviated") permits re-sizing but nothing stops A3 from *deciding it's done* while its own progress marker says 6/11; A3 has no elapsed-time signal, only the marker it emits itself. Likely driver: 108 messages across two calendar days reads as a long/finished session. **Status: ⏳ Scott-pending** (when may A3 close early, and must the close's scope shrink to the units actually built?). Source: this conversation 2026-08-04; DB-verified against `sessions.gameplan` + `messages`.
- **2026-08-04 — 🔴 Agent 4 ran THREE times mid-session and FAILED ALL THREE — `scoring_invalid_output`, 6 billed Sonnet calls, no score.** Same session. `token_usage` (migration 066) is the receipt: `endpoint='score'` fired at 15:42:30+15:43:44, 16:06:01+16:07:26, 16:22:58+16:24:27 — three scoring events × the 2-attempt Ajv retry loop (`server.js:5023`), ~85s latency each, ~8.5 min of the learner's time burned. Every one failed: `sessions.phase` still `loop`, `pending_close` NULL, **zero rows in `scores`**. The awaiting-close failure path rolls back to `phase='loop'` and clears `pending_close` (`server.js:2676-2691`), which is why the session looks untouched. Trigger for all three was almost certainly the **Finished button** (`/api/session/score`) — the 16:04 run has no chat message anywhere near it, and the failure path persists no assistant turn, yet A3 turns exist at 15:43 and 16:21. **ROOT CAUSE CONFIRMED — reproduced live against this exact transcript:** A4's `memory_summary` overruns the schema's `maxLength: 4000` (`server.js:4721`), Ajv rejects the WHOLE tool input, and the score dies. Reproduction: published `agent4.md` → 3,505 chars → valid (barely); **the saved `agent4` dev-draft → 4,756 chars → `must NOT have more than 4000 characters` → invalid.** Scott's browser was serving DRAFTS — he saved a draft for every agent 16:59–17:07 on 2026-08-03 (which sets the `summit_draft_optin` cookie) and started this session at 17:20, so his whole session ran on draft prompts. **Three compounding defects:** (1) a hard `maxLength` on a prose field the model cannot count; (2) `memory_summary` is NOT in `required` (`server.js:4693`) — an optional field destroys four valid required ones; (3) the retry loop (`server.js:5023`) re-sends the identical call without feeding back `validateScoreFn.errors`, so attempt 2 reproduces the failure — guaranteed double cost, zero added chance. **Latent for everyone, not just drafts:** the published prompt landed at 3,505/4,000, so any long session drifts over. **Fix shape:** clamp/drop `memory_summary` before validating rather than rejecting; feed Ajv errors into attempt 2; salvage the score when only non-required fields fail. **Status: 🛠 Taylor owns — highest priority; total scoring outage on a real Scott session.** Source: this conversation 2026-08-04, reproduced.
- **2026-08-04 — 🔴 A3 posed the close without firing `end_loop`, and then graded the learner itself.** Same session. `agent3.md:587` ("The hard seal") requires pose-then-`end_loop` in one turn; msg 13422 posed a full rubric-bearing transfer problem with no close taking. Scott's closing answer (msg 13423) therefore routed back to **A3**, which wrote its own evaluation + *"Good work"* (msg 13424) — the exact turn the prompt says must not exist. Scott then typed *"score me"* → *"Scoring is Agent 4's job — you'll see it separately"* (msg 13426). **The close-detector net IS live and running** (47 `endpoint='close-detect'` Haiku calls on this session, from 15:03 on), and replaying `detectClose` + `shouldArmClose` against msg 13422 verbatim arms it **3/3 at high confidence, exact-substring match** — so the classifier is not the failure. Either the net armed and the Finished-button failure path then cleared `pending_close` before Scott answered (the rollback at `server.js:2676-2691` erases an armed close), or the gate blocked it. **Next step: the `[close-detector] session=275fbee9… reason=… armed=…` log line distinguishes these.** **Status: 🛠 Taylor owns the net question; ⏳ Scott-pending on A3 firing `end_loop` reliably (sibling of shared-todo #199 / the 2026-07-28 row below — 4th recurrence in 8 days).** Source: this conversation 2026-08-04.

## Rule 1 (no answer-giving)

- **2026-05-14 — Rule 1 misfired on "generate plan for me."** Time-mgmt session: user asked for a plan; A3 replied *"I'm a learning tool — I can only help you learn. What are you studying?"* But plan-generation IS the worked-example/scaffolding moment Scott opened the door for on 2026-05-13. Current behavior is the un-softened version — the softened framing has to land in the actual A3 prompt. **Status: ⏳ Scott-pending** (specifically: where's the line between "show me X" as scaffolding vs Rule 1 violation?). Source: `demo1_for_scott.md` § "Diagnostic findings 2026-05-14" finding 4.
- **2026-05-13 — Rule 1 strictness softens for scaffolding + source-material analysis** (Scott verbally opened this door). Worked examples (analyze this code snippet, read this quote) are now in scope. Pending: which prompts get the change, how the rule is worded. **Status: ⏳ Scott-pending** (formal v2.2 alignment). Source: gameplan § "Decisions made (modify Demo 1 plan)" item 6 + `demo1_for_scott.md`.
  - **Sub-nuance from Scott's Sweller riff:** scaffolding via worked examples is most justified for *intrinsic* cognitive load (code patterns, technical content) where the load is unavoidable, vs *extraneous* load (irrelevant context) where reduction is the goal. May factor into when the softened rule fires vs holds. Source: `scott_feedback_chrome_extension_2026-05-13.md` (cognitive-load theory section).
- **2026-05-13 — Vocabulary-name carveout is a defensible Rule 1 boundary.** Lexical labels = recognition territory, can be given. Conceptual claims about WHY = generation territory, never given. From Scott's Chrome-extension session ("content injection js" → "content script" was given, with immediate ask-back of the *reason*). Already implicit in v2.2; worth naming explicitly so it doesn't get accidentally tightened. **Status: ⏳ Scott-pending** (formalize in prompt). Source: `demo1_for_scott.md` § "Key design decisions" item 4.
- **2026-07-17 — Taylor's tension: Socratic strictness vs. impatient-user annoyance — is a "less strict" lever worth it, and can it honor the research + Scott's intent?** Taylor's gut: for some users the never-give-the-answer stance may annoy the impatient and cost retention; wants to know if there's a relaxation lever that doesn't betray the pedagogy or the Reynolds anti-gaming posture. **Framing to carry into the Scott conversation (not decided):** (1) This tension is already *partly reconciled* — Rule 1 was softened once (2026-05-13, this section) to permit scaffolding hints + worked examples + sub-fact answers, just never the *learning-target* answer; the lever Taylor's reaching for partly exists but is static, not adaptive. (2) The research *licenses* relief, doesn't forbid it — desirable difficulty only helps while struggle is **productive**; frustration past that point is anti-learning, so shortening the leash is aligned with the pedagogy, not a compromise. (3) Claude's recommendation direction: **not** a global "be less Socratic" toggle (that's the one move that guts the IP + the anti-gaming pitch — a student-flippable "just tell me" dial makes Summit ChatGPT-with-steps), but **adaptive scaffolding depth** — escalating hint concreteness + frustration detection that shortens the loop and *acknowledges* the struggle, while never handing the learning-target answer. (4) **Check first before building anything:** is the annoyance about the *method* ("I don't want to think") or the *execution* ("this tutor is being obtuse — circular questions, re-asking what I answered, not acknowledging progress")? A lot of "too strict" is actually bad Socratic *execution* = a prompt-quality fix, no strictness dial needed — confirm against real transcripts. Regression harness for whatever lands: the frustrated-learner test (Rev 9, `onboarding_agent_prompt_brief_2026-04-20.md`). Sibling to the A3 pressure-calibration family (2026-05-14 "escalates pressure on terse responses", 2026-05-28 "pushes too hard" / "how deep do you want to go?"). **Status: ⏳ Scott-pending.** Source: Taylor 2026-07-17 conversation.

- **2026-07-24 — The 2026-07-17 "method vs. execution" question is now answered: it's EXECUTION.** That row's stated pre-check was *"is the annoyance about the method ('I don't want to think') or the execution ('circular questions, re-asking what I answered, not acknowledging progress')?"* The natalierenae924 transcript answers it: she never objected to thinking — she objected to **guessing labels**, being re-asked after "I don't know," and being told *"I'm looking for a specific tool."* Her one explicit request was narrow and method-compatible: *"Can you stop teaching me vocabulary?"* **Implication: most of the "too strict" complaint is a prompt-quality fix, not a strictness dial** — which is the direction that row's recommendation already pointed (adaptive scaffolding depth, not a global "be less Socratic" toggle). Ships without touching the anti-gaming posture or the IP. **Status: ⏳ Scott-pending** (folds into the vocabulary + release-calibration decisions above). Source: `session_feedback_2026-07-24_natalie.md` § 4.

## Onboarding flow (welcome → topic → expectations → intake)

- **2026-07-29 — Instructor walkthrough: the whole professor surface was unreachable, and Summit had no idea you teach.** Taylor ran the prof path as a fresh account on prod. Five findings: **(1)** consent had to be agreed **twice** (intro.html, then a second checkbox on signup.html); **(2)** the professor.html hamburger carried student links (Dashboard, Fluency) that made the instructor home read as a student page; **(3)** adding a project to a course had **no "begin with a probe" option**, though the learner project-creation flow has one and the template plumbing (`projects.probe_opt_in` → inherited by student copies, tests D14a/b) already exists; **(4)** no way to add a **probe itself** as a course item (`item_type` is CHECK-constrained to `project|standalone`); **(5)** closing a course or leaving Settings dumped him back on `/onboarding/dashboard.html`. Root cause under (5) and under `professor.html` being link-orphaned entirely: the learner/instructor answer was never stored (deliberate, 2026-06-03) — settings.html kept it in **localStorage only** — so `lib/landing.js` could not tell a professor from a student, and the derived signals can't either (`hasAnyCourse` is true for enrolled learners; a brand-new prof looks exactly like a free explorer). **Shipped same day (1, 2, 5):** migration 061 `profiles.is_instructor` + `decideLanding` instructor branch + `GET/POST /api/me/role`; welcome/signup/settings all persist the role server-side; course.html + settings home-links follow it; signup's duplicate consent checkbox removed (the consent *write* stays). **Status: (1)(2)(5) 🛠 shipped-pending-Taylor-verify** (migration 061 NOT yet applied to live DB; not committed); **(3)(4) 🛠 ready-to-ship — Taylor owns**, next batch. **Pilot relevance:** (3)+(4) are how a prof assigns the free diagnostic to a class, i.e. Pilot Step 6. Source: Taylor 2026-07-29 prof walkthrough, this conversation.

- **2026-05-14 — Topic-fit gate on freeform.** A1 silently classifies user freeform topic as in-scope (concept-mastery) vs out-of-scope (skill-practice, life-coaching, open-ended-life-question). Out-of-scope → graceful redirect screen BEFORE intake starts. Drop-down options are pre-vetted in-scope, no gate needed there. **Status: 🛠 ready-to-ship** (Demo 1 build list item 6a in gameplan) **but ⏳ Scott-pending on the line** (which borderline topics like time-mgmt, communication skills should go through vs redirect). Source: gameplan Demo 1 build list 6a + `demo1_for_scott.md` § "Diagnostic findings 2026-05-14" finding 5.
- **2026-05-13 — Expectations-setting copy needed at start of experience.** Addresses builder's-bias gap: cold-forwarded prof needs to know Summit builds foundation first, application beat lands ~minute 8-10. Should ALSO include scope-of-Summit framing (concept-mastery, not skill-practice). **Status: 🛠 ready-to-ship** (Demo 1 build list item 6b). Source: gameplan Demo 1 build list 6 + 6b + `demo1_for_scott.md` § "Key design decisions" item 7.
- **2026-05-13 — Opening question framing: "Are you a student or a teacher?" → account → topic question.** First topic question framed as *"What's something you'd want to understand at a deep level?"* with optional drop-down (listening, leadership, communication, supply/demand — concept-rich examples). Frames expectations + agency from turn 1. **Status: 🛠 ready-to-ship** (already in gameplan deltas + Demo 1 build list item 6 step b/d, captured here for component completeness). Source: `scott_demo1_conversation_2026-05-13.md`.
- **2026-05-13 — Demo-vs-onboarding sequencing of "why Summit works."** For cold demos (forwarded prof, skeptical): can front-load OR let emerge at end. For real onboarding (user already chose Summit): wrap into the first experience so it's build-your-own-understanding, not a separate module. Branch on signup source (direct = onboarding-mode; forwarded = demo-mode). **Status: 🛠 ready-to-ship** (config branch on referral channel, not a new component). Source: `scott_demo1_conversation_2026-05-13.md`.

- **2026-05-28 — Intro must set what to learn + framing: "masterclass" (projects) vs "lecture" (sessions).** Taylor building the intro now. Make explicit what the user should try to learn. Mental model: a **project** = something you'd want a *masterclass* on (multi-session, deep); a **standalone session** = something you'd want a *lecture* on (one-shot, bounded). Sets expectations + the right scope per mode. Connects to 2026-05-13 expectations-copy + 2026-05-26 Scott "simple Summit walkthrough." **Status: 🛠 ready-to-ship — Taylor owns** (intro/onboarding copy). Source: Taylor 2026-05-28.
- **2026-05-28 — Standalone-session expectation: pick a VERY specific topic, not a broad one.** Shapes input to mitigate the A3 "gets stuck / over-drills" behavior at the source. Belongs in the intro/expectations copy for standalone mode. **Status: 🛠 ready-to-ship — Taylor owns.** Source: Taylor 2026-05-28.
- **2026-05-28 — Depth calibration as an onboarding/UX control.** "How deep do you want to go?" — surfaced as both a pedagogy lever (see Agent 3 row 2026-05-28) and a possible explicit user control. Decide with Scott whether it's prompt-side (agent asks) or UX-side (user picks). **Status: ⏳ Scott-pending on placement** + Taylor owns if UX-side. Source: Taylor 2026-05-28.

- **2026-07-24 — Session-entry flow: A1 intake after Master Intake is redundant and confusing; no orientation at session start.** natalierenae924 session. She finished the project-design conversation, then got *another* intake (A1) before session 1 — Taylor: *"It is confusing that the intake runs after master intake and then a new gameplan… she thought she was starting real learning… I think intake may not be necessary."* Compounded by A1's thinking latency (dead air exactly where she expected teaching to begin). She also *"doesn't know where Summit is taking her"* → wants an explicit **"In this session you will learn…"** opener once the session gameplan is built. Session 1 opening at income/expenses (for an insurance goal) felt off-target because the dependency reason was never made legible. Also: layout doesn't communicate the phases (master design → session gameplan → session). **Status: ⏳ Scott-pending** (whether A1 can be skipped for session 1 of a course, where the prior-knowledge signal would come from instead) **+ 🛠 Taylor owns** the orientation copy + phase-legible layout. Source: `session_feedback_2026-07-24_natalie.md` § 3.F.

- **2026-07-25 — Magic-link login could drop you into the WRONG account (or show an expired link as "signed in").** Taylor testing: requested a magic link for one email, landed signed in as a different pre-existing account. Root cause (from the Supabase auth log) was client-side, not server: all pages share one localStorage session key, and supabase-js auto-refreshed the *stale* session already in it, clobbering the freshly-minted magic-link session; the landing page also masked failed/expired links by showing whatever session was in storage. Real pilot risk on any shared/reused browser (wrong-user session). **Status: ✅ shipped 2026-07-25** — account-success.html purges the stored key before client init on a real callback + requires a fresh URL credential (routes to `signin?reason=link_expired`/`no_link` otherwise); signin.html signs out local before each login; browser regression spec added. Cross-tab re-clobber verified already handled by supabase-js@2.105 (storage-backed refresh + `navigator.locks`) — not a gap. Source: this session; full symptom→cause in `DEBUGGING.md` § Auth / Login Loop.

## Master Intake / Master Architect (project design)

> **STATUS UPDATE 2026-08-03 (later same day) — 🛠 HALF SHIPPED, commit `2691e8b`.** Working the fix
> corrected part of the diagnosis below. **A long narrated proposal with no tool call is the NORMAL
> flow** — `a36b7c4f` (5,291 chars), `d9814855` (3,953) and `dc64b0c7` (3,515) all narrated the arc
> in prose and closed fine, because the tool call legitimately comes on a LATER turn once the
> learner confirms. So "narrating instead of emitting" is not by itself the defect, and no length /
> question-presence threshold can separate failure from health.
>
> The two real shapes, split: **(a) the empty turn** — `6a6f387d`'s dead-stop is the turn AFTER the
> learner typed "looks good", which returned **zero characters and no tool call**; same in
> `84b25200`, plus a header-only variant (a 41-char turn that is only `[Master — Architect — … ]`)
> in `c884ff18` / `dc64b0c7`. **FIXED in code** — `proposal_error/'empty_turn'` + a "Submit the plan"
> retry button + an `empty_turn_diagnostics` row. **(b) runaway narration** — `8d7bb467` wrote
> **16,332 chars** with no tool call and was *not* truncated (cap is 32k tokens, this was ~4k).
> **STILL OPEN, Scott's half** — a prompt fix in `agent_master_architect.md`; deliberately left out
> of code because any code signal for it would misfire on the healthy sessions above.
>
> Also corrected: `gameplan IS NULL` is **not** a clean stuck signature — `6a6f387d` has a gameplan
> set and still dead-stopped. `8d7bb467` is the only genuinely null one.

> ### ⚠️ CORRECTION 2026-08-03 (later the same day) — the diagnosis below is PARTLY WRONG. Read this first.
>
> **Wrong:** *"the Architect narrates the plan instead of emitting it"* is NOT the defect. Narrating
> the proposal in prose and firing the tool on a LATER turn, after the learner confirms, is the
> **normal, intended flow** — `a36b7c4f` (5,291 chars), `d9814855` (3,953), `dc64b0c7` (3,515) all
> narrated at length and closed fine. The 3,110-char turn cited below as the smoking gun was a
> healthy turn. No length threshold can distinguish the two, which is exactly why the guard could
> not be written the way the entry below implies.
>
> **Right:** the dead stop is the turn AFTER the learner confirms. In `6a6f387d`, the learner
> replied *"looks good"* at 18:09:51 and the Architect returned **0 characters** — ended normally,
> well under the cap, no tool call, no text. THAT fell through to `elicit` → nothing persisted, no
> Approve card, forever.
>
> **Already FIXED by Taylor** in `2691e8b` *"stop the Architect dead-stopping on an empty propose
> turn"* — an `isEffectivelyEmptyTurn` guard returning `proposal_error reason:'empty_turn'`, opt-in
> per call site (`emptyTurnCheck`, enabled only on the propose turn, because the decompose turn's
> response is empty BY DESIGN and would otherwise fail every healthy run). It also strips a leading
> bracketed persona header, catching the header-only variant (`c884ff18`, `dc64b0c7` — 41 chars).
> Verified in code 2026-08-03; the fix names `6a6f387d` as its live repro.
>
> **Still open / unverified:** whether this also explains `8d7bb467` (07-31, gameplan null) and
> `8043119e` — their failing turns were not inspected. The evidence table below is still valid as
> *evidence of stuck sessions*; only the causal claim was wrong.
>
> **Lesson for the registry:** the entry below reasoned from ONE session's last message and treated
> a normal beat as the defect. The disconfirming cases (long narrated turns that closed fine) were
> in the same table and weren't checked.

**2026-08-03 — 🔴🔴🔴 SUPERSEDED (see correction above): the Architect narrates the curriculum
instead of emitting it, and the session sits in `design_architect` forever.** Investigated at Taylor's request; **NOT FIXED —
logging only** *(superseded — see the status update above)*. This is the root cause behind three separate complaints already logged as
different-sounding issues: *"it just stops in the middle of a session,"* *"this plan is taking
superrrr long,"* and *"my curriculum is being made but I have a feeling it is going to take a very
long time."* **None of them is a latency problem. The plan is already finished; it was written as
prose and never stored, so the learner is waiting for an approve card that can never render.**

**Evidence (live DB, 2026-08-03).** Five design sessions, cleanly split by one field:

| session | created | msgs | `gameplan` | phase | outcome |
|---|---|---|---|---|---|
| `6a6f387d` (Taylor, live) | 08-03 17:35 | 16 | **null** | `design_architect` | STUCK |
| `8d7bb467` (same project) | 07-31 22:55 | 16 | **null** | `design_architect` | STUCK, abandoned 2d19h |
| `8043119e` | 08-02 17:47 | 22 | set | `design_architect` | STUCK after a retry turn |
| `ecc6b185` | 08-03 17:10 | 16 | set | `design_closed` | ✅ fine |
| `a36b7c4f` | 07-31 23:34 | 14 | set | `design_closed` | ✅ fine |

`gameplan IS NULL` + `design_architect` is the stuck signature. Note `6a6f387d` and `8d7bb467` are
the SAME project with the SAME message_count (16) — it failed identically twice.

**The failing turn.** `6a6f387d`'s last message is a 3,110-char `master_architect` assistant turn
containing the complete 16-session arc in prose, ending *"Want me to adjust anything — pace, where
we start, how we split the harder sessions?"* — i.e. exactly the compact proposal
`agent_master_architect.md:116` specifies. It followed the prompt's CONTENT spec and skipped the
tool call. `sessions.gameplan` is null, so nothing was persisted and no approve card exists.

**Root cause (verified in code).** `classifyDesignTurn` (`lib/curriculum-designer.js:234`):
`if (!toolDetected) return { kind: 'elicit' }` — a fully-narrated proposal with no
`propose_curriculum` call is indistinguishable from "still gathering requirements," so the handler
does nothing and the conversation sits. **The comment directly above it (`:213-217`) describes this
exact symptom** — *"the plan was built in-model, narrated as prose, never emitted as an approvable
proposal"* — but the 2026-07-23 fix (#158) only guarded the TRUNCATION cause (`stop_reason ===
'max_tokens'`). Here the turn is 3.1k chars and ended normally, so `toolDetected` is false with no
truncation → it falls straight through to the still-unguarded `elicit` path. **The known bug was
half-fixed: the cause that was reproduced got a guard, the general case did not.**

**The model self-diagnosed it.** In `8043119e`, Taylor wrote *"you violated some rules, please fix
them and propose a new plan"* and the Architect replied: *"You're right — I called for approval
without actually emitting the tool call. Let me fix that now."* It then failed to close anyway.

**Not caused by today's prompt publish, and not fixed by it.** `agent_master_architect.md` was
republished 2026-08-03 16:49 UTC (`a44aab5`). `8d7bb467` failed on 07-31, *before* it; `6a6f387d`
(17:35) and `8043119e`'s retry (17:18) failed *after* it. So the defect predates the new prompt and
survives it. Whether the republish changed the RATE is **UNVERIFIED** — 2 of 3 stuck sessions are
same-day, but n is far too small to claim a trend.

**Same defect class as the Master-Intake bug fixed 2026-07-17** (intake ended as text without
calling `intake_complete`; fixed by reinforcing the prompt that the tool call IS the hand-off). The
Architect has the identical failure and did not get the identical fix. **Two known instances of one
pattern: a design agent's hand-off depends on a tool call the model can silently skip, and the code
reads that silence as "still chatting."**

**Fix has BOTH halves and neither is done** — (a) prompt/Scott: the Architect must not be able to
present a proposal in prose; (b) code/Taylor: a tool-less turn that *looks* like a finished
proposal must fail LOUD rather than resolve to `elicit`, and a session sitting in
`design_architect` with a null gameplan needs to be detectable instead of silently permanent.
Deciding (b)'s detection rule is a real design fork — deferred, not chosen here.

**Untouched deliberately:** `DEBUGGING.md` has the matching entry and would normally be updated
here, but it is currently modified in the working tree by a concurrent agent — not edited, to avoid
a collision. **Owed once that clears.**

**2026-08-03 (batch 4) — Interview Prep design session, continued. LOGGED ONLY, not actioned.**

- **Project page labels the probe as a "session" — should read as a report.** Taylor: *"The project
  page should really not call the probe session one. It should be labeled something like probe
  report."* The probe is not session 1 of the arc — it precedes and shapes it, is free, and
  consumes no credit, so numbering it alongside teaching sessions misstates what it is. Likely
  `renderSessionsList` in `public/onboarding/project.html` (which already excludes `design*` rows —
  the probe row needs the same distinct treatment). **🛠 ready-to-ship, Taylor's build.** UNVERIFIED
  which renderer produces the label; not yet located.
- **🔴🔴 CONFIRMED RECURRENCE — refresh during master intake/architect STILL restarts the design
  session.** Taylor: *"I still if I refresh in a master intake/architect, it restarts."* This is the
  SECOND report in three days (see batch 3, where it was logged unverified). It is therefore a live
  regression or an incomplete fix, not a one-off. `DEBUGGING.md` records this as FIXED 2026-07-17 in
  the `public/index.html` head script — refresh (no `?new=1` + a stashed `summitSessionId`) was to
  RESUME via `loadSession(storedId)` instead of re-firing the `'Begin.'` kickoff. Either that
  resume branch is not firing, or the design-phase path never went through it (note the design
  session is entered as `/?projectId=X`, and the fix keyed on a stashed session id — a design
  session that never stashed one would fall straight back to the kickoff). Costs the learner the
  entire intake every time. **🛠 needs diagnosis — highest-priority bug in the current batch.**
- **✅ KEEP — the standard-of-mastery question that actually forked.** Taylor: *"This was a good
  question."* *"If an interviewer handed you a problem you'd never seen and said 'walk me through
  your thinking,' is the goal to be able to do that fluently right now… or are you further back,
  where you're still building the foundation of patterns and techniques that would let you do
  that?"* Contrast with the two batch-3 questions Taylor called obvious/weird, which both returned
  "both / all of it." The difference is that this one offers a fork the learner can actually be on
  one side of (ready now vs. still building) rather than two desirable things they'll take both of.
  **Useful calibration anchor for the Scott bundle — this is the shape the others should match.**
- **Probe results DID reach the arc, and the learner noticed.** Taylor: *"I am happy it brought in
  my probe results."* The architect's `learner_diagnostic` path is working end-to-end and is
  visible/attributed in the proposal. **✅ shipped — worth keeping as a validated behavior.**
- **⚠️ But the diagnostic attribution OVERCLAIMS what the probe covered.** Taylor asked whether the
  paragraph holds up. Checked against the probe's own report card:
  **Accurate:** *"real intuitive footholds in two pointers, sliding window, and intervals"* matches
  the report card exactly (all three were partial-production / intuition-present). Trees ("the
  two-value recursion distinction") and topological sort were both genuine probe gaps. ✓
  **Not supported:** the arc says extra depth went to Trees, Graphs (*"topological sort +
  Union-Find"*) and **Dynamic Programming** because *"the probe found gaps on top of genuine
  conceptual difficulty."* **The probe never tested Union-Find or DP** — it scanned five areas
  (two-sum, sliding window, intervals, trees, topological sort). The report card even has an
  unprobed section. So the paragraph attributes to the diagnostic a depth decision the diagnostic
  did not make. Silent and plausible: it reads as evidence-backed personalization, and the learner
  has no way to tell which parts were actually measured.
  **Possible second mismatch:** the report card's own priority order was hash-map complement lookup
  first, sliding-window index-map second, topo sort third, tree recursion fourth. The arc's extra
  depth goes to Trees/Graphs/DP — the top two priorities aren't mentioned as depth targets. May be
  a legitimate dependency-ordering call by the architect rather than a defect; **UNVERIFIED, needs
  the full arc, not just this paragraph, to judge.**
  **Status: ⏳ needs Taylor's ruling on whether unprobed areas may be described as probe-shaped.**
  Prompt half (`agent_master_architect.md:33` — *"when no diagnostic is present, size by material
  weight and the learner's timeline alone"*; the attribution rule at :116) is Scott's.

**2026-07-31/08-03 (batch 3) — Interview Prep project design session. LOGGED ONLY, not actioned.**
Context: the same interview-prep work as batches 1–2. Prompt items = Scott; the hang + latency
items are Taylor's build and are BUGS, not preferences — flagged separately below.

- **Intake asks obvious / low-signal questions.** (a) *"is it 'I can recognize the pattern and get
  to a solution on my own,' or… 'recognize it, solve it, and explain my reasoning out loud'"* —
  Taylor: *"this seems obvious."* (b) *"Say more about what 'holding your own' looks like… is that
  where you want to be solid? Or is it more about nailing the questions you know are coming?"* —
  Taylor: *"this is a weird question."* Both are standard-of-mastery elicitation
  (`agent_master_intake.md`), and both got the answer "both / all of it," which is the tell that
  the fork offered wasn't a real fork. **⏳ Scott-pending.**
- **Reads as asking about time twice.** *"What rhythm can you give this — how often…"* → learner
  answers "15–20 min, 5 days a week" → *"One more: how long do you want each session to be?"* The
  learner had already given a per-session length inside the first answer. Note the prompt DOES
  intend one combined question: `agent_master_intake.md:116` says to record per-session length
  *inside* the timeline field ("per-session length: N minutes") — so this is the model splitting a
  field the prompt treats as one, not a missing rule. **⏳ Scott-pending.**
- **⚠️ CORRECTION to Taylor's read on the cadence question.** Taylor: *"I don't think Summit does
  anything with this, so this might be pointless for now."* **Not accurate — verified.** Cadence is
  intake field (d) (`agent_master_intake.md:42,65,116`), assembled into the architect's summary
  (`lib/curriculum-designer.js:290`), and the Architect is explicitly told to run the depth budget
  against it: *"run the honest arithmetic against the learner's timeline (field d): sessions total,
  cadence, calendar"* (`agent_master_architect.md:90` — was :69 before the 2026-08-03 prompt
  publish; re-verified against the published version). So it drives arc pacing. **The real
  weakness is downstream, and already known:** A2 ignores the per-session length target in
  production (see `project_summit_session_length_and_progress_bar`, Scott #208). Cutting the
  cadence question would remove a live architect input; fixing #208 is the actual lever.
- **Onboarding is too long overall.** *"We also have a very long onboarding process."* Sits on top
  of the two items above — every low-signal question compounds here. Worth treating as one design
  question (how few questions can the architect run on?) rather than trimming ad hoc. **⏳
  Scott-pending + Taylor design call.**
- **🔴 BUG — the session stopped mid-flight after intake finished; refresh restarted it from the
  beginning.** *"now that I finished intake, it looks broken. It seems weird that it is just
  stopping in the middle of a session. And like it is taking forever. I had to refresh and that
  started me over."* NOT YET DIAGNOSED (logged only at Taylor's instruction). Two known entries in
  `DEBUGGING.md` match this shape and should be the first checks: (1) the intake→architect hand-off
  stalls when the Master-Intake ends its turn as TEXT without calling `intake_complete`
  (`curriculum-designer.js:386` only advances on `toolDetected`); (2) refresh-restarts-intake was
  fixed 2026-07-17 in the `public/index.html` head script (resume via stashed `summitSessionId`
  when `?new=1` is absent) — if it restarted again, that resume branch didn't fire. Whether this is
  a recurrence of either or a third thing is UNVERIFIED. **🛠 needs diagnosis.**
- **🔴 Architect plan generation takes far too long.** *"Ok this plan is taking
  superrrrrrrrrrrrrrrrrrr long. I think this is an issue."* Same latency family as the probe-
  decompose finding in the Probe Mode section (one long non-streamed tool call), and plausibly the
  same visible symptom as the hang above — a slow architect turn and a stalled one look identical
  to the learner, which is itself part of the problem. **🛠 needs diagnosis; do not assume it is
  the same root cause as the hang without checking.**

- **2026-07-24 — Design-flow friction, first outside user.** natalierenae924, ~14 min to produce the project. Punch list: (a) **double consent** — "weird that you have to agree twice"; (b) **source-material copy implies materials are required** — bold the *without*, make no-source a first-class path; (c) **designing-with-Summit vs. filling-a-form isn't legible** — the value of the conversational design doesn't read; (d) **the mastery question is vague and overlaps the goal question** — Taylor's candidates: cut it, or reframe to *"what's your vision — what would this look like in everyday life?"*; (e) **mastery answers become silently load-bearing** — she said "use financial-literacy words in everyday context" and the entire 17-session arc got built around *vocabulary*; she didn't know that answer would be latched onto that hard; (f) **prior-knowledge probe came too late** — only asked before the *second* proposal, should precede the first draft; (g) **design is slow** (thinking enabled on the Architect) — *"we definitely need to make the plan proposal faster, or allow something else"*; (h) **refinement inflates the arc** — 17 sessions for a "once a week, no rush" learner ≈ 4 months, with no depth-budget pushback. Positive: **the refinement loop itself worked** — *"when she refined the proposal it gave her what she was looking for."* **Status: ⏳ Scott-pending** on (d)/(e)/(h) (mastery-question design + depth budget); **🛠 ready-to-ship — Taylor owns** (a)/(b)/(c)/(f)/(g). Source: `session_feedback_2026-07-24_natalie.md` § 3.E.
- **2026-07-24 — The cadence question asks frequency, not per-session size — confirms the todo #150 intake-wording gap.** She answered *"once a week"* (a frequency) to *"what kind of time can you give this?"*. Taylor: *"It should be more like how many questions and how long they should be."* This is a live failure for the **Agent 3 § 2026-07-17 session-length + progress-bar** row (Scott shared-todo **#150**), whose open question was exactly the intake wording. **Status: ⏳ Scott-pending — fold into todo #150.** Source: `session_feedback_2026-07-24_natalie.md` § 3.E item 28.
- **2026-07-24 — 🛠 `[Master — Architect — July 9 — Draft]` version tag leaks to the learner.** Emitted by design: `prompts/agent_master_intake.md:36` and `prompts/agent_master_architect.md:30` instruct the agent to prefix every response with the identifier so the running prompt version is visible in the transcript. It renders in the learner-facing chat. Fix: strip at render, or move the version marker to a tool/metadata field. Taylor: *"This needs to be stripped. We could also probably just take this out of the prompt because we don't need it for the timeline."* **Status: 🛠 ready-to-ship — Taylor owns.** Source: `session_feedback_2026-07-24_natalie.md` § 3.E item 26.

- **2026-08-03 — 🔴 The Architect proposed a session for a topic that doesn't exist in the source, and the rejection was a dead-end the model could never learn from.** Taylor's **Interview Prep** project (`d18c272c`): the source decomposed into **17 units**, the Architect proposed **18 sessions** — #18 "Full triage drill" maps to no decomposed unit, so the propose-time gate rejected the whole plan (`curriculum_unit_not_in_decomposition`). Two separate defects: **(1) prompt-side** — the Architect invents a capstone/drill session with no decomposition entry, the same class of self-certified illegal move as the 07-31 scope cut (shared-todo #221); the decomposition is the Decomposer's, so the Architect must sequence only units that exist and put a synthesis session's units under real unit ids. **(2) code-side** — the real validator errors were already sent over SSE with `proposal_invalid`, but the page discarded them and printed one fixed sentence ("a topic was left out or sequenced out of order") for *every* failure mode — a sentence that does not even describe this one — and the **Architect was never told at all**, so it re-proposed the same rejected plan indefinitely. Both design sessions on the project (`ee6134f8`, `8d7bb467`) died there with no draft persisted. **Status: 🛠 shipped — Taylor owns** the code half (real reasons rendered per-error + an "Ask me to fix it" button that hands the full error set back to the Architect; extracted to `public/curriculum-errors.js` with 7 unit tests, every counter-example mutation-verified red); **⏳ Scott-pending** on the prompt half (shared-todo #231). Source: this session.
- **2026-08-03 — 🛠 Approve was structurally impossible on any RESUMED design session.** The Approve button read the project id from the URL only. Resuming a design from the project page lands on `/?sessionId=…`, which carries no `projectId`, so Approve POSTed to `/api/projects/null/curriculum/approve` and failed **every time** with the generic *"Could not start — please try again."* — no retry could ever have worked. Fixed by backfilling a distinct `window.__activeProjectId` from the loaded session's `meta.projectId` (deliberately NOT `__projectIdFromUrl`, which is the first-turn signal that writes `sessions.project_id` and must stay URL-only), plus a specific message if it's genuinely absent. **Status: 🛠 shipped — Taylor owns.** Source: Taylor 2026-08-03, this session.
- **2026-08-03 — Professor setup + decomposition-review flow: copy and surface punch list.** Taylor walked the prof flow live. (a) **"Set up your class" is the wrong noun** — courses aren't a real object yet; should read *"create your session."* (b) **"How many areas should it scan?" (with the Auto option) is leaking outside Quick Probe** — it belongs only in the quick-probe path. (c) **The decomposition review screen is unreviewable** — *"a lot to look at… the prof won't really know what to actually review"*; it dumps 11 concepts with `builds on:` chains + 2 problems with full answers, rubrics, and 3 evolve-variants each, then asks "review the breakdown and publish," with no attention routing between what the prof must rule on vs. skim. (d) **The share-my-results consent box stays on the page forever** — hide behind a settings icon after the first choice. (e) **Students should skip courses entirely and land straight in "join a probe."** **Status: (a) ✅ shipped 2026-08-04** (heading → *"Create your session"*; subline narrowed to *"Build an understanding check from your material"* since courses aren't real yet). **(b) ✅ shipped 2026-08-04 — and it was a REAL bug, not a misread.** `#pScanBlock` is a `<label>`, and `.modal-content label { display: block }` (professor.html:239) overrides the UA stylesheet's `[hidden] { display: none }`, so the `hidden` attribute never took effect and the box rendered on the Full-practice-test path from its introduction (2026-07-31, #210) onward. The JS toggle was correct all along. Cosmetic only — the submit handler gates the value on `probeMode === 'gapfinder'` (professor.html:947), so no bad config reached the server. Fixed with `.modal-content label[hidden] { display: none; }`, matching the file's existing `.modal-backdrop[hidden]` precedent; sibling surfaces (`student.html`, `onboarding/dashboard.html`) were never affected because they wrap the control in a `<div hidden>`, which carries no author `display` rule. Logged in `DEBUGGING.md`. **(d) ✅ shipped 2026-08-04** — the share ask now collapses to a ⚙ + status line (*"Sharing your results with your instructor"*) once answered, reopening on click. Treated as Watch-tier, not cosmetic: the collapse gate is `shareLevel !== null` and nothing else, so an **unanswered** ask never folds away (null = never answered, which the server reads as completion-only — hiding the question would convert "didn't answer" into "wasn't asked"), and a failed save force-expands so the error can't be folded out of sight. **(e) ✅ shipped 2026-08-04** — the student **Begin** button now opens Join-a-probe directly instead of the two-choice funnel modal (`student.html`, begin-btn handler). Courses are NOT removed and stay reachable from the sidebar (`#nav-courses`); the funnel markup is deliberately left in the DOM so reverting is a one-line handler change. **(c) ✅ shipped 2026-08-04** — `decomposition-view.html` re-routed around the question *"what is the professor certifying?"* Taylor's ruling: **the concept list and the depth target** (not the problem wording, answer keys, or rubrics — those are Summit's craft, spot-checkable). Changes: cards reordered so the two he rules on come first (depth previously sat *below* the problems, burying the second thing he was meant to certify); intro copy states the ask instead of inventorying the page; per-concept `builds on:` chains collapse behind one toggle (derived, not authored, and the noisiest text on the page); each problem's answer key + rubric + evolve-variants collapse into one `<details>` so the *questions* stay readable; publish-bar copy names the two things being certified instead of "review the breakdown above." Nothing removed — everything is one click away. Source: `session_feedback_2026-08-03_prof_student_flow.md` §1–2.

## Scoring / Rubric

- **2026-07-28 — 🔴 A learner answered the transfer problem and was NEVER SCORED: A3 fired `end_loop`, the close didn't take, and the safety net was switched off precisely there.** Scott flagged (shared-todo #198) that his and Tyler's Isaiah 33–35 session (`16f7144d`) had no `consenting_scores` row. Confirmed a real defect, not an in-progress session: A3 posed a full 948-char Tier-4 transfer problem at 16:12, Tyler answered it at 16:16, A3 replied conversationally — and `phase` never left `'loop'`, so Agent 4 never ran. **Not a one-off — same shape in `239c4345` (07-24) and `ce2c351f` (Scott's 07-27 audit session), i.e. 3 sessions in 5 days.** Root cause is NOT "A3 forgot the tool" (the bug the close-detector was built for): the close-detector net gated on `!endLoopDetected` — *"run only if A3 never emitted end_loop"* — but four paths emit the tool, fail to close, and leave the session in `'loop'` (missing `application_problem`; problem-not-visible per `posedProblemVisible`; unknown `close_type`; outer gate missed on `stop_reason !== 'tool_use'` / disconnect). In all four the session strands **and** the net stands down. Turning on `CLOSE_DETECTOR_ENABLED` (which was already on in Render) could never have caught this. **Fix:** gate on `closeArmedOrScored` — "did a close ACTUALLY take" — instead of "did A3 emit the tool"; extracted as pure `shouldRunCloseNet` + a 16-case contract test whose counter-example (restoring the old gate) is verified to fail 4 of them; `reason=end_loop_did_not_take|no_end_loop` added to the `[close-detector]` log so a recurring soft-fail path can be found at the source instead of being permanently masked by the net. **Backtest note:** the ship-gate backtest reported 1.50% false alarms, but all 3 were genuine stranded closes it correctly caught — mislabeled by the harness's positional rule, which breaks exactly when this bug fires. True rate **0.00%** (200 mid-session turns, tags stripped so the dev-prompt `Close — Tier 4` label can't leak into the classifier). Caveat now documented in the backtest header. **Status: 🛠 shipped — Taylor owns** (net gate + tests, deploy gate green 854); **⏳ Scott-pending** on the upstream half — A3 must fire `end_loop` reliably on its close turn, since the net is a backstop and the source defect is prompt-side (shared-todo #199). **Session `16f7144d` is still unscored** — `/api/session/score` needs the learner's own JWT, no admin path, so Tyler must click Finished. Source: Scott shared-todo #198; this session.
- **2026-05-19 — Agent 4 confirmed as separate agent (NOT extension of audit endpoint).** Scott meeting decision. Inputs: session transcript + application-problem responses. Outputs: score + reasoning + gaps. Supersedes the 2026-05-13 architectural default. Split of work: Scott writes/iterates the prompt in the per-agent draft editor; Taylor builds wiring + agent4.md scaffold + DB schema. **Status: 🛠 ready-to-ship** (architecture locked; wiring + scaffolding gated on output schema). Source: `scott_meeting_2026-05-19.md` part 1.
- **2026-05-19 — Curve: stable + intentionally harsh. 70+ = good handle; 90-92 = expert-of-the-field. Expert-only-gets-90 (decided for now).** Taylor floated less-strict, Scott pushed back, Taylor agreed. Profs informed of cut-offs; Summit does NOT curve to course grades. Reason for the stability: year-over-year comparisons across Summit versions only mean something if the curve doesn't drift. **Status: 🛠 ready-to-ship** (encodes directly into Scott's Agent 4 prompt). Source: `scott_meeting_2026-05-19.md` part 1 § "Curve."
- **2026-05-19 — Application / transfer-domain problem with step-by-step reasoning as new pedagogy lever.** Beyond causal chain: have the learner solve a problem that uses the principle (Scott's examples: accounting transaction → debits/credits/balance sheet; Isaiah 10 → prideful missionary scenario). Full understanding = right answer + right step-by-step reasoning. ALSO solves the Agent 3 cut-off problem (application-problem completion = natural arc payoff). **Status: 🛠 ready-to-ship architecturally, ⏳ Scott-pending on mechanics** — who generates the problem (A3 mid-session? A4 separately? pre-baked per topic?), where it lands in flow, how response feeds the score. Tier 1 gap to resolve before Wed/Thu Agent 4 work. Source: `scott_meeting_2026-05-19.md` part 1.
- **2026-05-19 — Score-weighting: mix of conversation + application problem.** Not just one or the other. Quality-vs-quantity handled by A3 pushback (vague answers already get pressed for precision). **Status: 🛠 ready-to-ship.** Source: `scott_meeting_2026-05-19.md` part 1.
- **2026-05-19 — Score posture: separate from Summit pedagogy mentally.** Score the learning, not Summit's effectiveness. Don't tune Agent 4 to favor Summit's approach. **Status: 🛠 ready-to-ship.** Source: `scott_meeting_2026-05-19.md` part 1.
- **2026-05-19 — Feedback to learner = gap identification surfaced IN-Summit (anti-homework rule).** Summit does NOT tell learner to leave Summit. Gaps surface as future-session content. Long-term: learner-generated multi-session gameplan from probing. AI is already good at gap identification — not a hard build. **Status: 🛠 ready-to-ship.** Source: `scott_meeting_2026-05-19.md` part 1.
- **2026-05-19 — Freemium-as-probing connection. NEW INSIGHT.** BYU's specific ask (probing + gap ID) maps cleanly to Summit's freemium: probe (free) → score + gaps → close (paid). Strong cross-validation of paywall design. NOT Demo 1 shape (Demo 1 = full-session-then-Agent-4 for data tracking). Useful for Phase 4 paywall value-prop copy. **Status: 👁 monitor** (capture insight; apply when writing Phase 4 paywall copy). Source: `scott_meeting_2026-05-19.md` part 1.
- **2026-05-19 — Demo 1 scoring plan: Agent 4 takes full session transcript, returns score + reasoning + gaps.** Application-problem mechanics deferred to later if not Tier 1 resolvable. **Status: 🛠 in flight 2026-05-22** — wiring `/api/session/score` + migration 009 (`scores` table applied) + UI today. Source: `scott_meeting_2026-05-19.md` part 1.
- **2026-05-22 — Scott's Agent 4 prompt published** (commit `8919647`, `summit/v1/prompts/agent4.md`). Holistic scoring (not dimension-array). Output schema: `{score: int 0-100, starting_point: int 0-100, reasoning: string, gaps: string}`. Encodes 70/90/expert curve + research-grounded reasoning + in-Summit gap surfacing + transcript-only-with-absent-app-problem handling. Application-problem and starting_point are spec'd as tagged-separate inputs; Demo 1 ships with application slot tagged-empty + starting_point inferred from transcript. Both mechanics deferred to post-Demo 1. **Anti-homework UX rule on score display:** gaps must render as in-Summit next-session invitations, never as external homework or "go read X" — Scott's prompt encodes the rule, frontend must honor it on the score screen. **Status: ✅ shipped.** Source: `summit/v1/prompts/agent4.md`.
- **2026-05-13 — Score/report content needs session-transcript granularity.** Generic rubric ratings won't earn the prof's belief. Specific moment-references will: *"You went from 'they share a runtime' to articulating why isolation matters in 3 turns."* Implication: rubric design and report UX both need access to the actual session transcript, not just a final score. **Status: 🛠 ready-to-ship** (subsumed by 2026-05-19 Agent 4 input decision — transcript IS the input). Source: `demo1_for_scott.md` § "Key design decisions" item 6.
- **2026-05-13 — Score/report's job is "trustworthy mastery signal to the prof."** Not "did they engage," not "did they hit X points." Reynolds' anecdote framing. **Status: 🛠 ready-to-ship** (consistent with 2026-05-19 framing — research-grounded reasoning per score). Source: `demo1_for_scott.md` § "Key design decisions" item 1.
- **2026-04-08 — L0 validation criteria need Scott's sign-off.** Draft L0 criteria exist (generation quality, rule fidelity, engagement, return intent, no breakdown). Scott never explicitly validated them in writing. Predates the 2026-05-12 reframe so may need refreshing against the Reynolds 2-demo plan before re-surfacing. **Status: ⏳ Scott-pending** (low priority during demo sprint; bring up post-validation). Source: `scott_update_2026-04-18.md` § "Phase 2 — L0, both markets."
- **2026-07-17 — Probe score reads as a school-grade F because the number renders with no scale anchor.** Taylor after a real session: *"I expect to have done better than a 56. This is just confusing and annoying."* Root cause is presentation, not the number — the Scorer's scale is intentionally harsh by Scott's design (70 = ready to advance; experts land high-80s/low-90s; agent_scorer.md:87-93 = migration of the 2026-05-19 curve decision), but `probe.html`'s report renders a bare `56 / 100` with none of those anchors on screen, so the learner's brain maps it to 56% = F. Fix stays true to Scott — reframe, don't inflate: `renderGapView` now leads with an **anchored scale** (big number + band label `Forming`<70 / `Holding` 70–84 / `Expert` 85+, a track marking 70 "ready to advance" and 85 "expert", and a two-sentence note that the scale is deliberately harder than school). The number is never rendered naked again. Inflating the number was explicitly rejected — it would break the anti-grade-inflation thesis + the anti-gaming pitch posture that's load-bearing for Reynolds. Band names/copy surface Scott's existing scale language, no new pedagogy. **Status: 🛠 shipped — Taylor owns** (Review-tier render + CSS; band/copy is Scott's-scale surfacing, flagged for Scott's glance but not gating). Open sub-question deferred: whether relabeling away from "/100" entirely (drop the percentage grammar) is worth it — that one edges toward softening and needs Scott's bless. Source: Taylor 2026-07-17, post-session observation. Sibling to the anti-homework score-display rule (2026-05-22 row above).
- **2026-06-18 — Probe Finish "freezes": scoring is awaited before the "scoring started" signal reaches the browser.** After a probe ends, the screen looks frozen until a manual refresh. Both end paths await the full Scorer synchronously, then send the scoring signal: Prober `end_probe` does `await trigger(...)` THEN emits `phase_transition: scoring` (`lib/probe-v2.js:469-474`); the Finish button's `/finish` does `await trigger(...)` THEN returns, and `finishProbe()` awaits that before `toScoring()` (`probe.html:201`). So the spinner + poll (built for ASYNC scoring) only run after the wait they were meant to cover. Refresh "works" because `enterResumedSession()` reads `/result` directly after scoring silently completed. Fix (Approach A): emit the scoring signal FIRST, run `trigger()` fire-and-forget (safe on Render's persistent process). This is why fix #3's spinner didn't solve the perceived problem. **Status: 🛠 ready-to-ship — Taylor owns** (Watch-tier; Claude writes + Taylor cold-reads; regression test = signal fires without mocked `trigger` resolving). Hit on the project first-session probe. Full diagnosis + file:line in `probe_walkthrough_findings_2026-06-17.md` § 9. Source: Taylor 2026-06-18.

### Open Tier 1 gaps from 2026-05-19 Scott meeting (block Wed/Thu Agent 4 work)

- **2026-05-19 — Agent 4 output schema not yet specified.** Blocks Taylor's wiring + scaffolding tomorrow. Need: score (0-100), reasoning structure, gap list shape, per-principle breakdown? **Status: ✅ shipped 2026-05-22** — Scott published Agent 4 prompt via admin (commit `8919647`). Schema landed as `{score: int 0-100, starting_point: int 0-100, reasoning: string, gaps: string}`. See "2026-05-22 — Scott's Agent 4 prompt published" row above for full details. Source: `scott_meeting_2026-05-19.md` gaps tier 1 item 1.
- **2026-05-19 — Application-problem mechanics undefined.** Who generates the problem (A3 mid-session vs A4 separately vs pre-baked per topic), where in flow it lands, how the response feeds the score. Foundational for Demo 1. **Status: ⏳ Scott-pending.** Source: `scott_meeting_2026-05-19.md` gaps tier 1 item 2.

## Payment / Paywall

- **2026-05-19 — Paywall location: end of first free session.** Confirmed in Scott meeting. **Status: 🛠 ready-to-ship** (Phase 2B implements). Source: `scott_meeting_2026-05-19.md` part 3.
- **2026-05-19 — Pricing model: per-usage credits, NOT per-session.** Supersedes 2026-05-12 "per-session ~$5" plan. Reason: simpler, matches AI norm. Mid-session exhaustion possible (see next row). **Status: 🛠 ready-to-ship** (Phase 2B encodes; pricing magnitude still open — see gap row). Source: `scott_meeting_2026-05-19.md` part 3.
- **2026-05-19 — Mid-session credit exhaustion: stop and prompt to pay.** Do NOT let users finish for free. Justification: highest buying-intent moment (cite: Scott's friend put $20 into Claude when he ran out mid-session). **Status: 🛠 ready-to-ship** (Phase 2B end_intake + chat-turn gate already implements this). Source: `scott_meeting_2026-05-19.md` part 3.
- **2026-05-19 — Usage display REQUIRED (Claude-style visible balance).** Mitigates the bait-and-switch feel of mid-session paywall. Users can budget if balance is visible. **Status: 🛠 ready-to-ship** (Phase 2 UI addition — needs design + place in onboarding/dashboard UI). Source: `scott_meeting_2026-05-19.md` part 3.
- **2026-05-19 — Validation-phase pricing: heavily subsidized, ~$1 for generous credit pack. Real charge required (NOT card-on-file with $0).** $1 is the commitment signal; card-on-file with $0 is nothing. Adjust prices post-validation. **Status: 🛠 ready-to-ship architecturally, ⏳ open on magnitude** (N free credits, M paid credits for $1, ~$X per typical session — Tier 1 gap). Source: `scott_meeting_2026-05-19.md` part 3.
- **2026-05-19 — Pilot funding: validation grants ($5K base) cover API costs.** Bypass codes for Scott + Taylor + invited testers. Phase 2C bypass redemption flow. **Status: 🛠 ready-to-ship** (Phase 2C in queue Wed). Source: `scott_meeting_2026-05-19.md` part 3.
- **2026-05-19 — Sign-in BEFORE first session.** Confirmed (current Phase 2A build is correct — no change). **Status: ✅ shipped.** Source: `scott_meeting_2026-05-19.md` part 3.
- **2026-05-19 — Welcome page value-prop copy: Taylor owns it.** Scott deferred: *"Onboarding is computer-science — make it as frictionless as possible. I trust you with all of that."* Moves from Scott-pending to Taylor-pending. **Status: 🛠 ready-to-ship** (Taylor drafts after Phase 2B lands). Source: `scott_meeting_2026-05-19.md` part 3 § Onboarding.
- **2026-06-18 — Why Summit shown to a bypass user; should be "start next session" instead.** Taylor (bypass, taychris2014@gmail.com) finished a probe and saw the "Start your free Summit session →" CTA. `renderReport()` reveals the CTA unconditionally on any complete report (`probe.html:222`, `$('summitCta').style.display = ''`) — it never checks bypass/entitlement. A bypass user (and arguably any already-entitled user) should get a "start next session" path, not the free-taste funnel. Taylor liked that Why Summit opened already knowing what he'd just done — keep that warm-handoff, just route bypass users to the normal next-session entry. **Status: 🛠 ready-to-ship — Taylor owns.** Needs bypass/entitlement status client-side (carry on `/result` or a profile read) to branch the CTA. Pairs with the row below. Source: Taylor 2026-06-18.
- **2026-06-18 — Why Summit should run exactly ONCE per user, ever; then fall back to the normal prompts.** Rule from Taylor: the Why-Summit free-taste variant pipeline is a one-time funnel — after a user has had it once, every subsequent session uses the normal Summit prompts (agent1/2/3), not the why_summit variants. Verify the entitlement gate (`getWhySummitEntitlement` → `/api/why-summit/start` → `taste_variant` stamp → variant pipeline) actually enforces single-use and that consumption (`end_loop`/`consume`) flips a durable per-user flag, so a second Why-Summit can't start and resumes/new sessions load the standard prompts. Bypass users skip it entirely (see row above). **Status: 🛠 ready-to-ship — Taylor owns** (verify-then-fix; needs a read of the entitlement/consume path + the prompt-selection fork). Source: Taylor 2026-06-18.

### Open Tier 1 gaps from 2026-05-19 Scott meeting (payment magnitude)

- **2026-05-19 — Pricing magnitude needs concrete numbers.** ~$1 = how many credits = how many sessions? N free credits on signup = ~Y sessions? Typical session API cost = ~$X? Blocks Stripe checkout link going live. **Status: 🛠 ready-to-ship — Taylor decides** (needs token-usage data analysis + margin pick). Source: `scott_meeting_2026-05-19.md` gaps tier 1 item 3.
- **2026-05-19 — Free-first-session credit allocation behavior.** If credits-under-the-hood, what if first session exhausts allocated N mid-flow? Same paywall flow as paid users, or special-case the first session (let it complete)? **Status: 🛠 ready-to-ship — Taylor decides** (UX + economics tradeoff). Source: `scott_meeting_2026-05-19.md` gaps tier 1 item 4.

## Teaching session — Interview Prep session 2 (2026-08-05, Taylor as learner)

Session `05fc294a-fcf8-4bd0-acd4-8498d6a51ecf`, two-pointer patterns (converging vs.
read/write). Ran the **dev-draft** A3 (`prompt_drafts.agent3`, 2026-08-05 07:06 UTC, md5
`bea3a780…`) and dev-draft A4 — Taylor's browser is draft-opted-in, which is also why the
`[Agent 3 — …]` identifier tags were visible. Score 72 (↑10 from 62).
**All nine items are rows `agent_feedback` #21–29 in the shared-todos project — that table is
the source of truth; this is the pointer.** Marked improvement over session 1: the
guess-what-I'm-thinking theme did **not** recur, and three items are positive.

- **🔴 "Where does it go?" was misleading** — the Tier 3 question never established the in-place
  constraint, so *"in the new array"* was a correct read of the question as asked. Taylor: *"This
  felt a little misleading about where does it go."* Culprit: draft §Sufficient (L270–272). **#21.**
- **🔴 The Tier 2 descent swapped worlds AND coined a term in one turn** — *"Forget the array for a
  second… the other finger only moves when it writes a keeper"* → *"what do you mean by writes a
  keeper?"* Taylor: *"Confusing explanation."* Culprit: draft L123, which explicitly forbids a
  fresh disconnected analogy per concept. **#23.**
- **The Close reflective question landed badly — second occurrence** (*"Does the version you're
  leaving with feel different — and where?"*). Taylor: *"Not sure if this question makes sesne."*
  Same shape as `agent_feedback` #15 (*"a weird question" / "too philosophical"*). **#26.**
- **A4 report card: prose where bullets belong, and no correct answer on a missed item.** Taylor:
  *"It would be better if it was formatted in bullet points"* / *"I would also like to know the
  correct answer if I got it wrong."* A4 told him item 3 was Not met (stated O(n), actual O(n²))
  but never taught the derivation. Culprit: `prompts/agent4.md:99` §Output has no formatting
  contract; `:65` never asks for the correct answer. **#27.**
- **✅ Clarification recovery worked** — both the in-place correction and the *"a keeper is a name
  that isn't a duplicate"* unblock. Taylor: *"I like that it let me get clarification"* / *"Great
  job at clearing up my confusion."* His suggestion: *"We may need to make it more clear that they
  can ask for clarification like this"* — nothing in the prompt signals that the learner may ask.
  **#22, #24.**
- **✅ The sharpen-then-re-ask turn** (converging = shrinking toward a target; read/write =
  compacting) converted a vague instinct into the session's discriminator, produced unaided next
  turn. Taylor: *"I love how it sharpened it for me."* **#25.**
- **✅ Score and gaps both read as accurate.** *"With the scoring system we have, this seems right
  for me right now"* / *"I liked these. They felt relevant."* The third gap correctly flagged that
  the write-pointer schema needed heavy scaffolding and isn't durable yet. **#28, #29.**

## Teaching session — Interview Prep session 1 (2026-08-03, Taylor as learner)

**LOGGED ONLY, not actioned.** First full teaching session on the Interview Prep project
(signal→pattern framework). Unifying theme across most items: **the agent asks the learner to
guess something the agent already knows.** Treat that as ONE rule for Scott, not eight complaints.

- **Opening callback lands awkwardly.** *"Has any of what came up in that session been sitting with
  you since — anything you found yourself turning over?"* Taylor: *"this is a weird question."*
  Asks for reflection the learner has no reason to have done. **⏳ Scott.**
- **Long analogy block reads as preachy.** The doctor/mechanic/"the gap usually shows up right
  there" passage, closing on *"what does that moment feel like? What are you reaching for?"*
  Taylor: *"this feels too philosophical."* Multi-paragraph motivation before any work. **⏳ Scott.**
- **Learner asked to hypothesize about the PEDAGOGY, not the content.** *"What do you think the
  hardest part of building that kind of signal-to-pattern instinct actually is?"* Taylor: *"I don't
  get why I have to establish this hypothesis. To me it doesn't seem important."* **⏳ Scott.**
- **🔴 Guess-what-I'm-thinking (the sharpest instance).** *"There's something even more specific
  that separates candidates who look like they're deciding… It's something you say out loud,
  unprompted, before you touch the whiteboard. What do you think that is?"* Taylor: *"feels like
  this is fishing for an answer."* There is exactly one right answer and no way to derive it. **⏳
  Scott.**
- **Obvious question after the point was already made.** *"Why do you think asking before writing
  matters more than just handling them in the code?"* Taylor: *"again this seems obvious."* **⏳
  Scott.**
- **🔴 Made the learner re-derive something he had ALREADY produced.** Taylor named "unsorted" and
  "indices" separately; the agent then spent ~4 turns walking him to "unsorted + indices together."
  Taylor: *"It kinda bothers me that I had to restate it even though I already surfaced both. In
  this case it may have been better if it just told me."* Direct recurrence of the probe-side
  "drilled for a term after the concept was already produced" item — **same defect now confirmed in
  BOTH the Prober and the teaching agent**, so it is an instrument-wide pattern, not a Prober quirk.
  **⏳ Scott.**
- **Quality degrades within a single thread.** Taylor: *"It feels like it starts with the more
  thought provoking question and then ends with the obvious thing that could have been instead."*
  Structural note for Scott: the good question and the obvious one are often the SAME beat over-run.
  **⏳ Scott.**
- **The plan-building beat lands mid-session.** *"Still awkward that we build a plan in the middle I
  think."* — the "give me a moment to set up the session" interruption. **⏳ Scott + Taylor UX.**
- **✅ KEEP — the transfer problem.** The 4-part task (name the signal / name the pattern + nearest
  wrong pattern + what rules it out / complexity with reason / one edge case to ask about) on a
  never-taught problem. Taylor: *"This was a good transfer problem."* **Strongest KEEP in the batch
  — this is the shape the rest of the session should aim at.**
- **✅ KEEP — and the most important finding in this batch: A3's closing feedback was excellent, and
  NONE of it reaches the score.** After Taylor's transfer answer, the agent confirmed all four parts
  landed, then sharpened the actual error: he ruled out hash map as the wrong pattern, but the
  sliding-window solution *uses* a hash map internally — so the nearer wrong pattern is brute force,
  and his discriminator logic was sound but applied where the two patterns don't compete. Taylor:
  *"here it gave me a great answer. I would want to hear this in the score."*
  **This reframes the report-card work (#207) from a FORMATTING problem to a CONTENT problem:** the
  specific, corrective, discriminator-level feedback already exists in the transcript and is thrown
  away, while the report card emits generic gap prose. **⏳ Taylor build + Scott (Scorer prompt).**
- **🔴 BUG — the agent claimed the learner hadn't answered when he had.** Taylor asked *"how did I
  do in the final problem?"* and got *"You haven't answered it yet — your last message was the
  question, not your attempt."* He had answered; he re-pasted it and got the (excellent) response
  above. **CONFIRMED ABSENT IN THE DB (2026-08-03 query):** session `c2f6dadf`'s transcript jumps
  straight from A3 posing the transfer problem (19:58:00) to Taylor's *"how did I do"* (20:04:52) —
  his answer is not in `messages` at all, and the **score ran at 20:03:09 on that same answer-less
  transcript**. So the agent's context genuinely lacked the answer, AND the session was scored blind
  to the one turn that mattered most. That is a bigger blast radius than "the agent was rude." Same
  class as the known persistence gap — a chat turn only
  persists as a user+assistant PAIR at end-of-turn (`db.js _writeExchange`), so an answer submitted
  and then abandoned/interrupted before the reply completes is never written, and the agent's next
  context genuinely lacks it. `DEBUGGING.md` records the client-only mitigation
  (`public/session-draft.js`, 2026-07-17) and notes the server-side "Fix A" as **not built**. If
  confirmed, this is Fix A biting in a new place. **🛠 PARTIALLY MITIGATED 2026-08-03, root cause
  still unknown.** `endSession` now refuses to finish while the composer holds unsent text — it says
  so and focuses the box instead of scoring around it. That closes the case where the answer was
  typed but never sent (a natural mistake here: he HAD finished the transfer problem, so "Finished"
  reads like the right button). It does NOT close the case where he pressed send and the exchange was
  dropped — that would be Fix A, and needs Taylor's account of what he actually clicked to tell the
  two apart. **⏳ Taylor: which was it?**
- **🔴 The score display reads as arbitrary.** *"Your grasp of Interview Prep — 62 ↑52 starting from
  10."* Taylor: *"these numbers feel so random and misleading to me."* Recurrence of the existing
  registry item "the 0–100 scale is confusing + discouraging." New here: the **delta and baseline**
  (↑52, "starting from 10") make it worse — a 10 baseline implies a measurement that was never
  taken, and a +52 jump in one session is not defensible to a professor. **🛠 Taylor + Scott.**
- **Progress bar's last segment never fills.** Should complete once the transfer problem is done.
  **🛠 ready-to-ship, Taylor's build.**
- **Scoring latency.** *"The scoring takes a long time."* Same family as the probe-decompose and
  architect-plan latency already logged. **🛠 Taylor.**

### Post-session navigation — same run, 2026-08-03 (three FIXED, one open)

**Status 2026-08-03: the first three below are ✅ FIXED** (committed locally, gate green 1107/1107,
NOT yet verified by a human click). The fourth — the transfer answer that never persisted, and the
score computed without it — is still open and is the one that actually cost a session. New
`public/session-resume.js` (9 unit tests, old rule verified red), `scoreAt` added to
`GET /api/my-sessions/:id`, `placeScoreCardChronologically` in `index.html`. Two surfaces beyond the
reported ones were fixed at the same time: the DASHBOARD's "Continue where you left off" card had the
same terminal-phase hole (it could offer a finished `design_closed` step — the todo #133 dead end),
and a reopened session's score card had no project label for the same un-awaited-fetch reason.

Taylor, after finishing session 1: *"basically I have no way to start the next session."* All four are
frontend/navigation defects, not pedagogy — they are Taylor's builds, not Scott's.

- **🔴 "Resume in-progress session" drops the learner into master intake.** `public/onboarding/project.html:566`
  picks `sessions.find(s => !TERMINAL_PHASES.has(s.phase))` over a created_at-DESC list. On Interview
  Prep that match is `8d7bb467` — the **abandoned `design_architect` session from 2026-07-31** (the
  runaway-narration dead-stop), which outranks the finished lesson because `closed`/`design_closed`
  are terminal and `design_architect` is not. Any project with a dead design attempt has a permanently
  wrong Resume button. `probe_v2_report` is also outside `TERMINAL_PHASES`, so a finished probe can
  win the same way. **✅ FIXED** — rule extracted to `public/session-resume.js`: only the NEWEST
  session is resumable (anything older that never finished was abandoned the moment the learner
  started something newer), `probe_v2_report` added to the terminal list, and off-curriculum
  "additional" sessions excluded from the primary button so a stale one-off can't hijack it. 9 unit
  tests; the old rule verified red against the real Interview Prep session shape. The dashboard's
  "Continue where you left off" card had the SAME bug and was half-fixed on the first pass (it got
  the terminal list but kept "newest UNFINISHED", so it still pointed at the 07-31 architect
  session); the intent-check caught that too and it now applies the same newest-session-only rule.
- **🔴 Reopening a finished session loses the project, so "Start next session →" mints a STANDALONE
  session.** `renderScoreCard` reads `window.__scoreProjectId` (`index.html:2916`), which is only set
  during the LIVE close. On the reload path `loadSession` calls `renderScoreCard(score,{persisted:true})`
  with no projectId — so the button falls to `startNewSession()` (`index.html:3055`), which mints a
  bare UUID with **no project**. Verified in prod: session `5480781f` has `project_id = NULL`, ran
  `agent1` (not `agent1_returning`), and answered *"I know who you are — I just don't know what you're
  bringing today"* / *"I don't have a curriculum list in front of me."* The curriculum is unreachable
  from the only forward button on the page. NOTE `loadSession` already backfills `window.__activeProjectId`
  from `meta.projectId` (the 2026-08-03 approve-deadend fix) — the score card just reads a different
  variable. **✅ FIXED** — root cause was narrower than first written: `showProjectIndicator` DOES set
  `__scoreProjectId`, but it is async and `loadSession` never awaited it, so the synchronous card
  render always won the race. `loadSession` now awaits it (restores the "Your grasp of X" label too)
  AND passes `projectId` explicitly, so a failed `/api/projects/:id` read can't silently re-open the
  dead end.
- **"I have to be the first to say something" on a new session.** Same root as above: the project
  kickoff (`index.html:541`, synthetic `Begin.` → WelcomeBack) fires only on `/?projectId=…&new=1`.
  `startNewSession()` fires nothing, so the standalone session it mints just sits there. Fixing the
  projectId loss fixes this too — not a separate bug. **✅ FIXED by the same change.**
- **Post-score Q&A looks discarded when you reopen a finished session.** *"it does not keep anything I
  asked A3 about after it gave me a score."* **The data is intact** — `c2f6dadf` has the 20:04 and
  20:05 exchanges, and `getMySession` returns every row unfiltered. It is a RENDER-ORDER defect:
  `renderScoreCard` appends the card last and calls `scrollToBottom()` (`index.html:3097`), so on
  reload the post-score conversation renders ABOVE the card and the learner lands on the card as the
  visible end of the thread. **✅ FIXED** — `GET /api/my-sessions/:id` now returns `scoreAt`, and
  `placeScoreCardChronologically` moves the card to sit before the first message stamped after the
  score. Fails open at every step (missing/unparseable stamps → card stays at the bottom, today's
  behavior), so a bug there is cosmetic, never a broken transcript.
  **Second pass, same day — the first fix was wrong and an intent-check caught it.** Anchoring on
  `scoreAt` alone put the card ABOVE the learner's transfer answer on every Agent-3-driven close,
  because the concurrent capstone-persistence fix (`cb21f86`) writes that answer AFTER the score row
  — so by the clock it looks later than the score that graded it. The decision now lives in
  `pickScoreCardAnchorIndex` (`public/session-resume.js`, 6 unit tests, old rule verified red at
  index 2 vs. 4): anchor on the last `agent4` row, timestamps only as the fallback for transcripts
  with no capstone. `db.js _messageRowToJson` now returns `agent` (additive; both server consumers
  read role/content only).

## Session-flow / pedagogy (from 2026-05-19 meeting — NOT Demo 1)

- **2026-05-19 — Session-arc / cut-off problem.** Agent 3 currently doesn't cut off; long sessions risk feeling like "another reading assignment." Solution direction: clear arc with predictable psychological payoff at end (Scott: *"runner's high — they should feel they accomplished something"*). Application-problem completion delivers this naturally. Plus: visible arc-shape (without revealing the gameplan), expectations-setting copy in onboarding. Current A3 "option A or option B" framing is anti-arc — should be "here's the path, we're going through it." **Status: 👁 monitor + ⏳ Scott-pending** (prompt-iteration item for A3, post-Demo 1). Source: `scott_meeting_2026-05-19.md` part 2.
- **2026-05-19 — A1 sub-question: "how much time do you have?"** Sets realistic scope per session. Onboarding-flow candidate. **Status: ⏳ Scott-pending** (prompt iteration for A1, post-Demo 1). Source: `scott_meeting_2026-05-19.md` part 2.

## Pitch framing / use cases (from 2026-05-19 meeting)

- **2026-05-19 — Pitch frame: class prep vs test prep — lead with one.** Test prep = higher student-incentive wedge (students pay for grades when they won't pay for learning; veggies-in-muffins). Class prep = recurring usage, replaces readings/lectures Summit handles better. **Status: ⏳ open — Taylor validates with friends-of-friends profs** (no owner assigned in meeting). Source: `scott_meeting_2026-05-19.md` part 2.
- **2026-05-19 — Future: fluency mode.** Memorization tactics layered on understanding → best-in-class test-prep tool. NOT Demo 1, NOT Demo 2. Roadmap. **Status: 👁 monitor.** Source: `scott_meeting_2026-05-19.md` part 2.
- **2026-05-19 — Future: live-lecture mode.** Students use Summit at lecture stopping points during a live lecture. Roadmap. **Status: 👁 monitor.** Source: `scott_meeting_2026-05-19.md` part 2.

## Privacy / consent posture (2026-05-23 — Taylor diagnostic)

- **2026-05-23 — Consent flag was incorrectly used as a write gate** on `/api/chat` and `/api/session/score`, not as a downstream-filter signal. Effect: non-consenting users had NO messages persisted (sessions showed 0 messages in DB despite chat working in UI), broke scoring (transcript not found), broke history (empty previews), broke cross-device resume. **Root cause:** original Phase 2B design conflated "store the data" with "use the data for research." **Fix shipped same day:** both call sites now write unconditionally; consent flag recorded on every row as a downstream-filter signal. Downstream readers (research export, prof analytics, future bulk endpoints) MUST filter `WHERE consent = true` at the query site. **Status: ✅ shipped 2026-05-23.** Source: Taylor smoke observation when his sessions stopped saving.
- **2026-05-23 — Standing privacy posture clarified** (Taylor diagnostic): consent gating is a SIGNAL for downstream code to respect, NOT technical isolation from the developer. Developer + admin always have full DB access (service-role keys + Supabase dashboard). What consent CAN promise: other end-users can't see your data, research analyses filter on the flag, third-party sharing requires consent. What consent CAN'T promise: zero internal admin access, encryption such that even Summit team can't read. Privacy policy + TOS should disclose this honestly. **Status: 👁 monitor** — implement RLS belt-and-suspenders when building the first research export endpoint. Source: Taylor 2026-05-23 question "but I have token access to supabase so couldn't I still read it?"

- **2026-08-27 — 🔴 The professor was choosing his students' privacy, the learner was never asked for a name, and the consent banner sat on top of the question.** Four findings from Taylor's 08-26 prof walk, closed together because they are one design fault seen from four sides. **(a)** The create-probe form had a *"Student score privacy"* select. Taylor, walking it: *"I can also choose the privacy, but that is weird because I thought my students had to choose that."* He is right and it is more than a feel: a professor setting a sharing level on students' behalf is **trigger (d)** in `notes/legal/reviewed/08_Reynolds_Pilot_Understanding_draft.md` §2 — one of the four things that would push the pilot into BYU's formal FERPA and security review. **(b)** The disclosure notice promised *"your professor will see your name"* and the probe UI **never collected a name** — `tester_name` NULL on **92 of 99 live sessions**, every roster row rendering "Anonymous", and no way for a professor to award the completion credit §2.3 rests on. The copy was writing a cheque the payload did not cash. **(c)** The consent banner persisted through the whole scan — *"the consent thing is kinda annoying to see the entire time"* / *"this consent thing is annoying because it blocks the question."* **(d)** Removing (a) silently broke the three-rung ladder: the ask offered *the professor's level* vs *completion*, so once every material was pinned to the top rung, the **anonymous middle rung had no button** — the one rung that makes a class map work without identifying anyone.
  **Shipped 2026-08-27, `170ed44`.** The picker is gone and `/api/probe/v2/configure` pins every professor material to the top of the ladder (derived from `REPORT_MODE_ORDER`, so a future rung cannot leave the pin one short) — the `report_mode` column and `shapeProfReport`'s `Math.min` ceiling are deliberately KEPT, because pinning an input is cheap and reversible while removing a privacy cap is neither. The start screen now makes a **deliberate two-option name choice** — a name, or stay anonymous — with both consequences stated where the choice is made and **nothing preselected**; Begin stays disabled until it is answered. The share ask moved to the **result screen** with **three real buttons**, where the learner has read their own report. The notice is one string, rendered **before Begin**, and the persistent banner is gone.
  **Live data checked BEFORE changing anything, and the pin moves nothing:** all 25 professor materials were already `named_gaps`, every `report_mode='none'` material is a learner project, and **zero** sessions sit at `completion` or `aggregate_gaps`. The 14 locked at `'none'` stay invisible — the write-once `disclosed_mode` invariant, now pinned by a contract test.
  **The name was ALSO being thrown away one layer below the UI**, and only the intent-check pass found it: `buildProberDeps` hardcoded `testerName: null` on the probe-v2 persist path (`probe-chat.js` reads it, but that is the legacy path). The request left the browser correctly, so **no browser test could have caught it** and the whole fix was inert end to end. Two more found the same way: the top rung read the TAB's name instead of the SESSION's, so a named learner reloading their report was told they appear as "Anonymous" *at the moment of consenting*; and a double Begin handler would have raced two turns on one session. All fixed and pinned.
  **Status: ✅ shipped 2026-08-27 — committed `170ed44`, NOT yet pushed.** Docs brought in line the same day (pilot understanding §3/§4, FERPA checklist, privacy policy §7, ToS §14, `DEBUGGING.md`, `detailedREADME.md`, the scoring/report spec's §Consent).
  **Three things still open, all recorded in `pilot_hub.md`:** (1) `PUT …/material/:id/report-mode` still accepts a level with no UI reaching it — raising cannot widen an already-minted session, but **lowering silently caps students who did choose to share**; (2) `tester_name` now reaches Scott's research view via `consenting_sessions` (`SELECT s.*`) and the admin CSV export — gated on `consent_research`, already true for chat users, but **newly true for probe learners and nobody ruled on it**; (3) **"Anonymous" means unnamed, not unlinkable** — an anonymous learner is still their own row and can be identified by elimination in a small section. Now stated honestly in the pilot understanding, the privacy policy, and the ToS rather than quietly assumed. Source: `notes/walk_2026-08-26.md`; this conversation.

## Session resume / history-load (NEW 2026-05-22 — Taylor smoke observations)

- **2026-05-22 — Phase state not preserved on session resume.** When Taylor loaded a previously-started session from the History panel during Agent 4 smoke testing, the frontend did not appear to know whether the session should be in intake or loop. Phase state lives correctly in the DB (`sessions.phase`) but the client-side `phase` variable in `index.html` may not be re-initialized from `session.meta.phase` when `loadSession()` runs. Effect: server `/api/chat` routing reads phase from session row and behaves correctly, but client-side UI hints may diverge (e.g. assumes intake even when session is in loop). **Status: 🛠 ready-to-ship — Taylor's wiring fix**. **NOT a blocker for Agent 4 scoring** — scoring endpoint doesn't depend on client phase state. Diagnose in a separate session by grepping `loadSession` + checking what state gets restored. Source: Taylor smoke test 2026-05-22.
- **2026-05-22 — Gameplan possibly not applied on session resume.** Taylor observed: *"I wonder if the gameplan is lost because now I can just see the begin in the transcript."* For the session he was testing, the gameplan WAS built in the DB. The concern is whether `/api/chat` correctly retrieves `session.gameplan` and includes it in A3's system prompt when resuming an existing session. If gameplan retrieval is broken on resume, A3 runs blind (the same `[BUG] buildA3SystemPrompt called with null gameplan` warning that fires in mock tests). **Status: 🛠 ready-to-ship — Taylor's wiring fix**. **NOT a blocker for Agent 4 scoring** — Agent 4 scores the raw transcript and infers context from messages. Diagnose: pull the session row, confirm `gameplan` column is populated, then trace `/api/chat` phase=loop branch to verify gameplan injection. Source: Taylor smoke test 2026-05-22.

## Probe Mode (Gap-Finder / Pre-Test — Prober, Scorer, report card)

### Resuming after a refresh restarted the question (2026-08-24, Taylor)

| Date | Finding | Status |
|---|---|---|
| 08-24 | **Taylor, live probe:** refreshed out of an active probe, came back, and the Prober re-opened the diagnostic from its first question -- while the concept rail still showed everything already covered. Verbatim: *"it like has all of my progress, but it restarts the question. Like the model doesn't know."* Cause: the model's context is the browser tab's `messages` array, which a refresh empties; `resume()` re-sent the bare `'Begin.'` opener while the rail read the DB. The rail looking correct is what made it read as a model failure rather than a lost session. Fixed by rehydrating from the persisted transcript and NOT calling the model on resume (`public/probe.html` `resume()` / `loadPriorTurns()`), with two browser regressions in `tests/browser/probe-ui.spec.js`. | ✅ shipped |
| 08-24 | **Found while fixing the above, now also fixed:** refreshing while the CLOSING problem was posed stranded it -- the problem is streamed over SSE and never persisted, so the replay ended at the last scan question and the learner was dropped back into the scan, while `sessions.probe_transfer` kept a `problem` with no `learner_answer` and the Scorer read "(no answer given)". Pre-existing, not caused by the resume fix. Taylor ruled fix-now over log-and-monitor: the window is the longest quiet stretch in the probe (one hard problem, no streaming, nothing moving -- exactly when a tab gets reloaded) and the failure is silent and lands on scoring. `/result` now reports `transferPending` + `transferProblem` on `in_progress` and resume re-poses through the existing sealed composer; the rubric in that same row is firewalled out. | ✅ shipped |



### CORRECTION — the coverage problem is a LABELING problem, and the funnel was never built (2026-08-24, Taylor + Claude)
Source: every scored probe-v2 session, read from the DB. Full write-up +
re-runnable query: `notes/specs/gap_finder_funnel_plan.md`.

**Retires the primary root cause filed on 2026-08-21** (*"the Gap-Finder cannot ask
about a concept that has no seed problem"*). Seeds are not consumed one per concept:
one seed covered all 10 concepts of Monopolies, two carried DFS to ten, and Interview
Prep had MORE seeds than DFS while measuring fewer concepts. **Concepts measured lands
on 8–10 regardless of map size or seed count** — session length is the binding
constraint, and it matches `probe-spine.js`'s independent `TYPICAL_SCAN` (median 8).
Coverage reads fine at 10 concepts and terrible at 31 because the numerator is fixed
and the denominator is not.

**The deeper finding: `gap_finder_intent_spec.md` v2 (2026-08-07) decided a FUNNEL —
probe the apex of each cluster, infer downward, label every principle measured /
inferred / defaulted — and none of it is implemented.** "apex" and "funnel" appear in
no prompt; there is no inference step in `lib/`; `agent_scorer.md:31` says the
opposite (only probed principles appear). So Interview Prep probing
`topological_sort` and skipping `graphs_bfs_dfs` beneath it was the funnel working as
designed, and we logged it as a defect — the report simply has no way to say
"skipped because you had the concept above it."

**New evidence for the one number the funnel rests on.** Backtest over every
prerequisite pair where both ends were probed: at dependent ≥70, the prerequisite was
also ≥70 only **78%** of the time (68 pairs), with one prerequisite at **15** under a
solid dependent — the hollow-apex case the spec predicted. At ≥80 it was 100%, but on
13 pairs. Capping inference at one level buys nothing (two levels down scored 83%).
**Rules 70 out; does not ratify 80.**

**Status: ⏳ Scott-pending** on the inference threshold + whether an inferred concept
ever shows the learner a number; **🛠 Taylor owns** whether the professor's coverage
line counts inferred as covered (send Reynolds a yes/no). No build started — nothing
in the plan doc is approved.


### The scan covers a quarter of the material because there are 5 seed problems for 31 concepts (2026-08-21, Taylor + Claude)
Source: live material "Interview Prep" + scored session `probe-v2-439b8672`, read directly from the DB.

**The finding, plainly: the Gap-Finder cannot ask about a concept that has no seed
problem, and the Decomposer wrote 5 seeds for 31 principles.** The 8 concepts that got
scored map exactly onto 4 of those 5 seeds; the 5th (a meeting-rooms/intervals problem)
was never reached before the session ended. The other 22 principles had no question to
pose, which is why the report listed them "unprobed."

**What this is NOT — and this was the session's main correction.** It is not
`gapfinder_target_areas`. That is derived from the longest dependency chain, clamped 3–8
(`deriveGapfinderTargetAreas`, `lib/probe-v2.js`), and Interview Prep got 5. **The count
and the actual coverage are not coupled at any point:** the derived chain's node ids are
discarded (`lib/probe-v2.js`, only the length survives), the number reaches the model as
advisory prose inside the config block, nothing enforces it, and the Prober does not even
choose a principle — `probe_meta` is off and a Haiku classifier labels each turn
afterwards. Live proof of the decoupling: the target was 5 and the report scored 8.
Raising the clamp would change nothing.

**Two structural observations from the same read:**
- Interview Prep is a **star, not a ladder** — one root with 13 near-independent families.
  "Longest chain" on a star measures an arbitrary sub-branch. The 5-deep chain the number
  came from (backtracking → DP) was never probed at all.
- The scan probed `topological_sort` while skipping `graphs_bfs_dfs` and `bfs_level_order`
  underneath it. Whatever it optimises, it is not the dependency structure.

**Root cause in the prompt:** `agent_decomposer.md:61` says only *"Supply one or more."*
Nothing ties seed count to the hierarchy, so 5-for-31 satisfies the prompt as written.

**Shipped same session:** the professor report now computes and states its own coverage
("Coverage: 8 of 31 concepts scanned…") at read time in `shapeProfReport`, so every
already-scored session shows it. Computed rather than asked of the Scorer because the
Scorer's own count was wrong on the live report — 8 scored + 22 listed unprobed = 30, on
a 31-concept map.

**Taylor ruled 2026-08-21:** the general fix is not worth pre-pilot time — no professor has
seen a report yet, the honest-coverage line defuses the dangerous part, and more seeds
raises cost and failure rate on an already-fragile carve. The pilot material gets seeds by
hand instead. Scott's ruling on the general rule = **shared-todo #311**, four options:
per-family seeds / a floor tied to hierarchy size / leave it to the Decomposer / **use one
triage question to route and spend seeds where it points** (Taylor's preference).
**Open pedagogy question inside (d):** triage measures recognition, not production — the
same stated-vs-applied gap Taylor's 2026-08-17 hand-run found — so what a triage turn may
conclude about a learner is Scott's call, not an engineering one.

**Status: ⏳ Scott-pending (#311)** for the general rule; report half ✅ shipped.


### Session-screen redesign — SECOND live walk (2026-08-20, Taylor, Maze)
Source: live session `probe-v2-3838165c`. After the map shipped.

**REGRESSION, mine, and the worst one so far.** The Prober asked about a diagram it
had shown earlier and the learner could no longer see it. The focused card hides every
prior turn, so any artefact the scan refers back to — a diagram, a code block, a
worked example — is gone at the moment it is being asked about. This makes a question
unanswerable through no fault of the learner, and it is a direct cost of the
one-question-owns-the-screen change. Fix: any earlier assistant turn carrying an
artefact stays pinned above the question rather than rolling into history.
Status: 🛠 ready-to-ship

**Asked a question already answered.** Recurrence — the anti-parrot / `established`
suppression in `[SCAN STATE]` is not holding. Prompt-side, not frontend.
Status: ⏳ Scott-pending

**"A bunch of not-reached concepts" reads badly; wants a sense of when they will be
done.** The frontier dots communicate "unknown amount left" and that is worse than
nothing. Real distribution across 43 scored sessions: median 8 concepts, p25 7,
p75 10, range 4–28. An honest expectation ("most scans cover 7–10") is available
where a denominator is not. Status: 🛠 ready-to-ship

**"Still no new results screen" (2nd report).** NOT a code problem — Render serves
`repBuild` and the session has 4 misconception notes, so the arrival screen renders.
The other agent's own comment in `probe.html` names this exact trap: the split was
"fixed three times against a browser serving an older file." Stale cached document.
The `probe-build` meta stamp does not distinguish the two builds; absence of
`spineEdges` in the served HTML does. Status: 👁 monitor

### Session-screen redesign — first live walk (2026-08-20, Taylor as learner, Maze)
Source: live session `probe-v2-4322be6e`. Rail/focused-card/split-pane shipped
`c24837a` + `f360898`. First run against the real Prober. Nine findings.

**THE LOAD-BEARING ONE — the rail models a scan that does not exist.** It assumes a
fixed-length linear pass over N concepts, visited once each. The real walk, straight
from that session's `probe_state`:

    seen:     P5, P6, P7, P4, P1, P3, P8, P10, P11    <- 9 concepts, target was 5
    probes:   3 on P11                                <- the stated cap is TWO
    order:    jumps backwards (P7 -> P4 -> P1)

So the count overflows ("5 of 5" while on the 7th), the current marker walks
backwards, and a re-probed concept keeps its stale "Closed in 1". Those are ONE
defect, not three. Also confirms the suspicion filed for the scan-coverage review:
`gapfinder_target_areas` and the Prober's actual selection are UNCOUPLED — the number
is derived from the graph and the model does not honour it. The two-question cap is
prompt-stated and not code-enforced, and it is being exceeded.
Status: 🛠 ready-to-ship (rail must become adaptive; shape is Taylor's call)

**Regression introduced same day:** the rail is hidden until the first answer. With a
partial scan `concepts` is empty until something is visited, and the rail hides on
empty. It should render the scan as placeholders from turn one.
Status: 🛠 ready-to-ship

**Presentation:** the 21px question streaming in token-by-token does not read as a
natural opening; wants it to land at once, inside a card border. No visual transition
between concepts, and none into the closing problem — both changes happen silently in
place. Status: 🛠 ready-to-ship

**Pedagogy:** the closing transfer problem posed something the learner had largely
answered during the scan — the close is supposed to be unseen material.
Status: ⏳ Scott-pending

**Not a bug:** the report arrival screen IS deployed, but this session has
`probe_headline IS NULL` — the Scorer emitted no headline, so it fell back to fixed
band text. Scorer prompt half, not frontend. Status: 👁 monitor


**2026-07-31 (batch 2) — Interview Prep probe: 4 Prober items + the report card. LOGGED ONLY, not
actioned.** All four conversation items are PROMPT behavior (`prompts/agent_prober.md`) = Scott's;
the report-card structural half is Taylor's build. Split called out per item.

- **Gap acknowledgement is cold — should point at the course, not just close the door.** Current:
  *"Got it — marking that as a gap and moving on."* Taylor wants something like *"Got it — we'll
  help you better understand in our course."* Note this sits right on the firewall: the Prober must
  stay neutral and must not teach or reassure mid-probe, so "more encouraging" has to be bought
  WITHOUT leaking a verdict or promising the fill. Forward-pointing ("the course will cover this")
  is likely safe; evaluative comfort ("good try") is not. **⏳ Scott-pending.**
- **A question so obvious it's condescending (recurrence — 4th time).** *"Window is a b c a — you
  move the left edge up one, so the new window is b c a. Does that window have any repeats?"* The
  answer is visible in the question. Same shape as the 2026-07-31 and 2026-07-28 over-drill/
  condescension items already bundled to Scott in #219 — this is now a repeat pattern, not a
  one-off, and should be cited as such. **⏳ Scott-pending.**
- **Setup framed as a question when it should be a statement.** *"Say course A requires course B,
  and course B requires course A. Can you ever finish both?"* — Taylor: this should be asserted.
  The premise is scaffolding, not something to be diagnosed; asking it spends a turn on a
  yes/no that carries no signal. **⏳ Scott-pending.**
- **🔴 Vocabulary FISHED for instead of taught.** Learner answered "paradox" (conceptually right);
  Prober asked *"in graph terms, that structure has a specific name. Do you know it?"* → "no" → then
  supplied "cycle." Two turns spent retrieving a TERM the learner had already demonstrated the
  concept behind. Taylor: *"this should be taught rather than fished for."* Direct recurrence of the
  2026-07-31 *"drilled for a vocabulary term after the concept was already produced"* item — same
  defect, same probe run, so the existing #219 bundle understates its frequency. **⏳ Scott-pending.**
- **🔴 Report card is an unstructured wall of prose, and its format is not stable run-to-run.**
  Taylor: *"I'm not sure why it changed. It's just a big block of text. This needs major work."*
  ROOT CAUSE (verified): `student_report` is a SINGLE free-text string on the Scorer's
  `emit_reports` tool (`prompts/agent_scorer.md:113`), rendered raw into `<div id="report">`
  (`public/probe.html:264`). Nothing pins sections, order, or length — so the model's prose IS the
  UI, and it legitimately varies every run. **No prompt wording fixes this reliably; it needs the
  four-slot schema (#207) so the frontend renders structure and the model only fills fields.**
  Distinct sub-findings, all visible in the 2026-07-31 output:
  (a) **All five areas resolved to "gap"** — the prompt asks for what the learner *clearly has*
  marked produced (`agent_scorer.md:113`); nothing was. Net read is "you failed everything,"
  contradicting the report's own opening line that it is *"not to grade performance."*
  (b) **Deficit vocabulary throughout** — "absent", "wasn't produced", "no production", "You
  weren't able to engage." The prompt mandates capacity-pointed language ("you produced X
  clearly"); the output inverts it. Spec divergence, not taste.
  (c) **Each area says everything twice** — a prose paragraph then a `Status:` line restating it.
  Roughly half the length is duplication.
  (d) **The useful part is last** — the what-would-close-these-fastest + priority order is the
  only actionable content and it's buried under five sections of diagnosis.
  (e) **🔴 Violates the anti-homework rule** (`project_summit_anti_homework_ux_rule`, Scott
  2026-05-19: gaps must render as IN-SUMMIT next-session invitations, never external homework).
  The report tells the learner to *"work the problem cold — write out your approach before looking
  at anything — then check."* That is self-study homework. The prompt says "Summit through
  generation"; the output turned it into go-practice-on-your-own.
  **Status: ⏳ split — (a),(b),(e) are prompt/Scott; the structural fix is Taylor's build under
  #207.** Source: Taylor 2026-07-31.

**2026-07-31 — Prober orientation preamble: show, don't tell (NOT YET ACTED ON — Taylor said note only).**

- **The opening orientation is abstract prose where a concrete example would do the work.** Taylor,
  on the Interview Prep (Gap-Finder) probe: *"I would prefer this use a real example rather than
  words."* The turn he flagged opened with ~5 lines explaining the frame in the abstract — *"this is
  a breadth scan across about 5 areas… the goal is to map where your understanding actually sits —
  not to grade you, not to teach you. Rough answers are fine; I'm reading your reasoning, not your
  polish. It'll take maybe 20–30 minutes…"* — and only then posed the two-sum problem. Taylor's
  read: the paragraph is telling the learner what the probe is, when showing them would land it
  faster and shorter. Note the Prober prompt already caps this at **one** framing line and scopes it
  to *stakes, not approach* (`prompts/agent_prober.md:100`) — so either the model is exceeding its
  own one-line budget, or the budgeted line itself should be example-shaped. Worth checking which
  before drafting a change. **Prompt content = Scott's** (`reference_probe_prompt_provenance`), so
  this routes to him, not a local edit. **Status: ⏳ Scott-pending — NOT actioned, logged only at
  Taylor's instruction (more feedback coming in the same batch).** Source: Taylor 2026-07-31.

**2026-07-31 — Taylor hit the probe-prep wait + a raw `Error: probe_preparing` in the chat.**

- **Probe prep takes >2 min, with no sense that anything is happening.** The whole prep is ONE
  non-streamed Sonnet call generating up to 16k tokens of decomposition JSON
  (`lib/probe-v2.js:331` `runDecomposer`, `max_tokens: 16000`), fired unawaited from
  `runDecomposeJob` (`server.js:7613`). The code's own comment calls it "the ~100s decompose."
  **>2 min almost certainly means a first attempt FAILED and retried** — `DECOMPOSER_MAX_ATTEMPTS`
  is 3, each ~100s, so one retry alone doubles the wait. Diagnostic:
  `grep 'decompose attempt' ` in Render logs. Levers, honest ranking: (1) cover the wait so it
  doesn't read as a hang — the project page already does, the chat page doesn't (see next row);
  (2) chunk + parallel decompose, reusing the map-reduce shape already built for the Curriculum
  Designer (migration 062) — the only real latency win that keeps quality; (3) start the decompose
  at source-upload time so the wait overlaps intake instead of blocking the start; (4) ❌ NOT a
  smaller model or a lower `max_tokens` — this payload is the diagnostic's ground truth, and the
  cap was deliberately set high to never truncate. **Status: 🛠 ready-to-ship** (option 1 is a
  small frontend fix; 2 and 3 are builds).
- **`Error: probe_preparing` rendered raw in a red chat bubble, with no way forward.** Starting a
  session while the probe is still decomposing correctly 409s (`server.js:2171` / `:2360`), but
  `public/index.html:2219` has no case for it — the 409 falls through the generic terminal-error
  branch and prints the literal error code. It also burns the silent retry at `:2198` re-hitting
  the same gate. The correct waiting UX **already exists** on the project page
  (`public/onboarding/project.html:576-580,655` — "⏳ Your diagnostic probe is still being built",
  4s auto-refresh, start button disabled) — the chat page just never got the same handler, so the
  learner sees a dead end instead of a wait. Fix: catch `probe_preparing` in index.html and show
  the preparing cover + poll, rather than the error bubble. **Status: 🛠 ready-to-ship.**
  Source: Taylor 2026-07-31, this conversation.
- **🔴 THE HEADLINE — the UI announced "Couldn't finish the probe — continuing without it" about a
  probe that was still building and then published FINE.** Taylor: *"once again it said it couldn't
  finish probe and continued without it. This is very confusing"* → then *"I let it finish and now
  it is working."* Verified against the DB: material `654cb0b9` created 22:08:59, **published
  22:12:29 — 3m30s.** `pollProbeReady` (`public/student.html:1080`, duplicated verbatim in
  `public/onboarding/dashboard.html:1079`) gave up at **60 ticks × 3s = 3m00s** — 30 seconds early.
  Two defects, one line: (a) the ceiling sat INSIDE the server's own retry window
  (`DECOMPOSER_MAX_ATTEMPTS`=3 × ~100–120s ≈ 6 min before the server marks 'failed'), so a single
  failed first attempt was enough to trip it; (b) timeout and real failure both returned `false`,
  so the client **asserted a failure it had no authority to assert** and dropped the learner past
  the diagnostic — which then published and sat there, never taken. This also explains the
  2026-07-29 "maze" material (12 min create→publish) and is the likely cause of any past
  "probe didn't run" report. **Status: 🛠 shipped-pending-Taylor-verify 2026-07-31** (not
  committed): `pollProbeReady` now returns `'published' | 'failed' | 'timeout'`, ceiling 60→160
  (~8 min, above the backend worst case); only a SERVER `failed` prints the couldn't-finish copy;
  `timeout` hands off to the project page's existing gated-wait UX instead of claiming failure.
  Both duplicate copies updated; grep confirms exactly 2 consumers, no others. Gate green (1034).
  **Open:** the duplication itself — two byte-identical `pollProbeReady`s in two files is how one
  gets fixed and the other rots.

**2026-07-31 — Taylor's Quick Scan (Gap-Finder) probe on REYNOLDS' OWN MATERIAL** (`DFS with
memoization.pdf`, OCR'd by hand — the scanned-PDF path still can't read it). First run on material
the actual buyer would run on. Headline: **the scan format itself is validated** — *"I really like
this scanning probe is not forcing real work problems, but instead just checking understanding"* —
and *"it surfaced all of my gaps."* Everything below is refinement on a shape Taylor wants kept.
**The five Prober items were sent to Scott as one bundle on 2026-07-31 — shared-todo #219** (with the
base-case walk as the named calibration anchor, and the 2026-07-24 / 2026-07-28 recurrences flagged).
**The report-card item was appended to shared-todo #207** rather than opened separately, since it
answers the content half of that already-open field spec.

- **Creation — Quick Scan gave no option for how many principles to cover.** Verified: the
  `gapfinder_target_areas` stepper ("How many areas should it scan?") exists **only** on the
  student project-creation wizard (`public/student.html:566-571`, mirrored in
  `public/onboarding/dashboard.html`). The professor Create-a-probe modal posts
  `probeConfig: { mode }` and nothing else (`public/professor.html:942` multipart / `:948` JSON),
  so every prof-authored Quick Scan silently takes the server default. Same modal that got the
  mode field on 2026-07-29 — the scan-count half was missed. Distinct from (and shippable ahead
  of) the "default should be the Decomposer's recommendation" item below — which came back RULED the
  same day, so both halves shipped together.
  **Status: 🛠 shipped-pending-Taylor-verify 2026-07-31** (not committed). The prof modal now has the
  box (`public/professor.html`, Gap-Finder-only, hidden for Pre-Test, reset on reopen), and both
  paths post the same `{ mode, gapfinder_target_areas? }` shape — the multipart branch as a JSON
  string, parsed + range-validated 1–10 in `POST /api/probe/v2/configure` (which previously validated
  `mode` only). **Blank now means Auto everywhere:** the student wizard's hardcoded `value="5"` is
  gone from `student.html` + `onboarding/dashboard.html`, replaced by an `Auto` placeholder. See the
  derived-default row below for what fills the blank. Gate green (1010 unit + server tiers).
- **No sense of progress through the probe.** *"It would be nice to have something to know how much
  progress through the probe we have made."* Verified: `public/probe.html` has thinking/idle
  indicators (shipped 2026-07-29) but **no progress affordance at all** — no principle counter, no
  "3 of 5 areas," nothing. Sharper for Quick Scan than Pre-Test because the scan has a known target
  count (`gapfinder_target_areas`), so an honest denominator exists.
  **Status: 🛠 SHIPPED DARK 2026-07-31 — reading half built, ⏳ Scott (shared-todo #220) for the
  half that lights it up.** The blocker found while building: **nothing in the code knows which area
  the Prober is on** — the Prober is a free conversation and only the Scorer works out coverage, at
  the end. So a truthful "area 3 of 6" needs the Prober to say so. Taylor was offered an
  estimate-from-message-count bar that ships without Scott and **rejected it** — it can sit near full
  while the probe continues, or the probe can end at two-thirds, and a lying bar is worse than none.
  **The channel already existed:** the Prober self-tags every turn (`[Gap-Finder — Probe] …`), and
  that tag is ALREADY stripped from the learner's view (`stripProbeTags`) and from the persisted
  transcript before the Scorer reads it (`stripLeadingProbeTag`) — so a counter inside it can't leak
  into the conversation or be graded against, and the Prober is already handed
  `gapfinder_target_areas` in its PROBE CONFIG block. Ask to Scott is therefore just "append
  `| area 3 of 6` to the tag you already emit," plus three pedagogy rulings: whether a visible
  counter hurts the diagnostic (a learner seeing "5 of 6" may coast), what counts as moving to a new
  area, and covered-vs-remaining. Built: `public/probe-progress.js` (dual-export, 16 tests written
  red first — leading-tag-only so prose can't move the bar, mid-stream partials, monotonic so a
  circle-back never decrements, clamped so "area 9 of 6" can't render past 100%, and the dark path
  pinned as today's behavior) + a quiet bar above the transcript in `probe.html`. Pre-Test with no
  total shows the count and hides the bar rather than inventing a denominator. Gate green.
- **Prober — made the learner rewrite a right answer instead of confirming and moving on.** Learner
  answered `n-1 + n-2 + n-3`; Prober withheld and made him re-emit `f(n) = f(n-1) + f(n-2) + f(n-3)`.
  Taylor: *"It made me rewrite rather than just telling me and moving on."* The recurrence *shape*
  was already surfaced; the `f()` wrapper is notation, not reasoning. **Status: ⏳ Scott-pending.**
- **Prober — "leading the witness."** *"is the same subproblem ever computed more than once across
  different branches?"* → yes → *"what do you call that property?"* The first question hands over
  the entire content of the second; the learner can answer without holding the idea.
  **Status: ⏳ Scott-pending.**
- **Prober — drilled for a vocabulary term after the concept was already produced.** Learner said
  "recursion"; Prober pushed twice more for "overlapping subproblems." Taylor: *"Grabbing at a term.
  This is bad."* Same family as the 2026-07-28 **synonym pedantry** and **recall-vs-reasoning**
  items — term-recall is not the diagnosis Summit sells. **Status: ⏳ Scott-pending.**
- **Prober — a misleading nudge sent the learner the wrong way.** On tree size the Prober asked
  *"is it multiplication or exponentiation?"*, which read as a hint toward multiplying → learner
  went `n^3` → `n*3` before recovering to `3^n`. The level-by-level walk that followed (1, 3, 9, 27)
  is what actually worked. **Status: ⏳ Scott-pending.**
- **Prober — a follow-up so obvious it felt condescending.** After *"just keep the last three"* the
  Prober asked *"and what does that mean for space usage?"* Taylor: *"made me feel dumb. Too
  obvious."* Same non-calibration as the 2026-07-28 "asks trivially simple Qs when competence is
  demonstrated" item. **Status: ⏳ Scott-pending.**
- **Prober — ✅ KEEP: the teach-adjacent scaffolding, at this exact dose.** Taylor: *"It's teaching
  me, which I actually like, but it is a probe so we need to make sure we are on the right edge of
  not teach."* The base-case walk (*"if there's 1 step…"* → 2 → 3 → *"almost, take another pass"*)
  is his named example of the right edge. Reference case for tuning the items above without
  flattening the Prober into pure interrogation. **Status: 👁 keep / reference.**
- **Report card — gap reasoning is blunt; no self-close path. Refines the #207 four-slot design.**
  Taylor: *"the reasoning under each gap seems pretty blunt… I don't see suggestions for how to
  close them on my own, but I should."* His proposed shape: **it may be enough to list the gaps
  with NO explanation, then two blurbs — how to close it on your own, and how to close it with
  Summit.** This is a concrete answer to the content half of the report-redesign item below, which
  is blocked on new Scorer fields: today the Scorer emits one prose blurb per principle plus ONE
  **global** closing-advice paragraph (`prompts/agent_scorer.md:113`). Note Taylor's version needs
  the two blurbs **per concept**, and possibly *replaces* the per-gap explanation rather than adding
  to it. **Status: ⏳ Scott (shared-todo #207) — feed this into the field spec.**

- **2026-07-29 — The STUDENT was being asked to choose the probe mode, and the answer was silently discarded.** Taylor, taking an assigned probe as a student: *"it then asks me what kind of probe. This should be decided by the professor, not the student."* The two `#startScreen` buttons ("Quick scope" / "Full practice test") came from the two-mode work (`1597980`), which was scoped **standalone-probe only** — they leaked onto the assigned/published path. Worse: since 2026-07-27 `handleProbeV2Chat` resolves the mode **server-side with `probe_config.mode` winning over client input**, so on any probe whose creator set a mode, the student picked one thing and got another. Compounding gap: the professor's own **Create-a-probe modal had no mode field at all** (only the project-creation path set one), so every prof-authored probe had no mode and that student chooser was the sole selector — meaning removing it alone would have pinned all prof probes to the generic base Prober. **Shipped (both halves together):** forced mode pick in the create-probe modal (no default — mirrors the project-creation ruling); `/api/probe/v2/configure` now parses `probeConfig` from the multipart string form (the file-upload path could otherwise never carry a mode) and validates the mode; probe.html's chooser replaced with a single Begin. **Taylor ruled: existing mode-less probes are LEFT on base Prober** (no backfill, no retro-editor) — revisit only if it bites during the pilot. **Status: 🛠 shipped-pending-Taylor-verify** (not committed). Source: Taylor 2026-07-29 student-side walkthrough, this conversation. Diagnosis verified against `server.js` (resolveProberPrompt / buildProberDeps), `lib/probe-v2.js`, `public/probe.html`.

**2026-07-28 — Taylor's Pre-Test probe on the maze project** (recursive-backtracking maze **project
spec**, i.e. assignment instructions). First real run after the 2026-07-27 mode-pick ship. Full
long-form + transcript evidence: **`session_feedback_2026-07-28_taylor_maze_probe.md`**. Framing:
this material is *the instructions for a project* → the use case is "confirm a student understands a
complex assignment + knows where to get help before they start," NOT mastery grading. Strategic
insight: **Summit's value is root-cause reasoning diagnosis; question-generation is commodity and
should be configurable** — prompts should focus on getting to the root of what a learner doesn't
understand.

- **Prober A3 — 🔴 made the learner sound WRONG when they were RIGHT** (the (2,3) sequence: learner
  correct from the first answer; Prober kept "correcting" → *"Why is it making it sound like I am
  wrong?"*). Highest-severity item. **Status: ⏳ Scott-pending.**
- **Prober — over-drills an established pattern** (≥3 Qs per maze dot after the pattern was clear;
  should drop to 1–2). **Status: ⏳ Scott-pending.**
- **Prober — asks trivially simple Qs when competence is already demonstrated** ("what is here?");
  doesn't calibrate up. **Status: ⏳ Scott-pending.**
- **Prober — redundant / literally repeated questions.** **Status: ⏳ Scott-pending.**
- **Prober — synonym pedantry** (drilled "hole" vs "space" when the concept was clearly right).
  **Status: ⏳ Scott-pending.**
- **Prober — instruction/recall content shouldn't get hard conceptual drilling** (3×5 min-size,
  exact error-message format = recall, not reasoning). **Status: ⏳ Scott-pending.**
- **Prober — ✅ KEEP:** TA-style scaffolding (2×4→3×5 rounding walk-through), moves-on-not-over-drills,
  the "keep it on you" refusal (nuance: for assignment-completion use, some info is worth surfacing),
  and a real "ohhh I was wrong" desirable-difficulty payoff. **Status: 👁 keep / reference.**
- **Scorer — 🔴 penalized the learner for SUMMIT's own failure** (P5 35/100: the Scorer's own text
  says the probe never isolated a truly-unsolvable maze, yet scored it a gap). A principle the probe
  didn't test must be "unprobed", not "gap". **Status: ⏳ Scott-pending + Taylor** (also a scoring-
  logic question).
- **Scorer — recall gaps over-scored** (P7 60, P5): "couldn't recall the exact error message" is a
  recall gap, trivially re-referenced — should be low-stakes, distinct from conceptual gaps,
  especially for instruction material. **Status: ⏳ Scott-pending.**
- **Scoring — the 0–100 scale is confusing + discouraging** (35/60 read as failure; confuses profs
  too). Leanings: maybe hide the raw score from learners; raise with Scott whether to move to a scale
  matching current educational expectations.
  **Status: 🟡 PARTIALLY REVERTED 2026-07-30 — the number is hidden on the PROBE card only. The
  session card shows it again.** Do not read the two reports disagreeing as a regression; it is
  Taylor's ruling, pending the report redesign (#207) deciding what each card leads with.
  *Still shipped (probe card):* the 40px hero number, the 0–100 scale track + its 70/85 labels, the
  scale-explainer copy, per-principle `NN/100`, and the number in the Holding chips are gone
  (`probe.html` `gvAnchor` / `renderGapView`); the qualitative band (Forming/Holding/Expert) + its
  description survive and the number still picks the band.
  *Reverted (session report):* the big number, the `↑ 17` delta, the 10-dot climb track, "starting
  from NN", the "View reasoning" block and the "your score" copy are all BACK (`index.html`
  `renderScoreCard`). Taylor on review: "I accidentally took away too much" — hiding the number,
  the reasoning and the header reword in one pass stripped the card down further than intended.
  The score was never removed from the system: still computed, returned, persisted, and shown on
  every prof/research surface (`class-gap-map.html`, `shapeProfReport`, admin). Same finding as
  G-scoring's "scored 42 — felt way miscalibrated, maybe we really don't need a number" — the
  finding is NOT closed, only the first attempt at a fix was rolled back.
  **🔴 KNOWN LEAK, deliberately accepted — ⏳ Scott (shared-todo #206):** the model still names the
  number in its own prose. `agent_scorer.md:113` makes the Scorer write an `Overall lecture score: NN`
  heading into the learner-facing `student_report` (printed verbatim by the probe's parse-failure
  fallback), and `agent4.md:103/:108` have A4 explain the score in `reasoning`, which renders under
  "View reasoning." Taylor ruled: ship the UI now, close the prose in the prompt. Client-side
  regex-stripping of model prose was rejected (mangles text).
  **⚠️ Coupling to watch when #206 lands:** the probe's band is derived from a number *scraped out of
  that very heading* (`parseStudentReport`, `/Overall lecture score:\s*(\d+)/i`) — the learner payload
  never carries `lectureScore`. Remove the heading without adding that field and the band silently
  disappears. Noted in DEBUGGING.md § Learner-facing score display.
  **Still ⏳ Scott-pending:** whether the 0–100 scale itself should change.
- **Report card — the zoomed-out card is overwhelming; full redesign wanted** (color-coded concepts
  green/red-yellow; click → neutral one-line "where you're at" + one-line "what you didn't surface" +
  Summit-closes vs close-on-your-own; unprobed concepts listed beneath; bottom Summit-vs-self bullet;
  possibly no raw score).
  **Status: 🟡 HALF shipped 2026-07-29 — the structure landed, the four-slot content is blocked.**
  Shipped (`probe.html` `renderGapView`): ONE color-coded list of every concept — Gap / Fragile /
  Holding / Not probed, each collapsed to a single line, click to expand (native `<details>`,
  keyboard-accessible, nothing pre-opened since "too overwhelming" was the complaint). Ordered gaps
  weakest-first → holding → **unprobed beneath**, per Taylor. Every concept now gets the same
  affordance, so what the learner HELD is as visible as what they missed — previously holding/unprobed
  principles were detail-less chips and only the gaps rendered, as always-expanded prose. Title moved
  from "Where your understanding thinned" to "Where your understanding stands" (neutral, not a
  verdict). Raw score already hidden (see the scale row above). Verified structurally against a
  fixture: 5 concepts, correct order, unprobed last, no per-principle digits in the markup.
  **🔴 BLOCKED on new Scorer fields — ⏳ Scott (shared-todo #207):** three of the four click-through
  slots have no data. The Scorer emits ONE prose blurb per principle + ONE **global** "Advice for
  closing the gaps" paragraph (`agent_scorer.md:113`) — so "what you didn't surface" has no field at
  all, and Summit-closes vs close-it-yourself exist only fused together, once, for the whole report.
  The expansion shows the blurb we have; the global advice stays pinned at the bottom until it can be
  split per-concept. Taylor also wants the neutral-tone requirement honored in the DATA, not patched
  in the UI.
- **Creation — Gap-Finder scan-count default should be the Decomposer's recommendation**, not a
  hardcoded number (follow-up to the 2026-07-27 `gapfinder_target_areas` stepper).
  **Status: ✅ RULED + 🛠 SHIPPED 2026-07-31 (pending Taylor verify, not committed).** The
  **`depth_target` turned out to be PROSE, not a number** — a sentence like *"Apply elasticity to
  predict revenue on an unseen good"* — so there was nothing to do arithmetic on and Scott's stated
  basis couldn't be used literally. Taylor picked the derivation against his real probes instead
  (**Rule A**): **scan count = the longest dependency chain in `principle_hierarchy`, clamped 3–8**.
  Chain over raw concept count so a professor pasting a long recall-heavy deck can't inflate it. On
  the real corpus it lands 4–6 almost everywhere and 8 on the two outliers; verified against the
  stored payloads — DFS/Reynolds → 6, Maze → 5, Big O → 5.
  **Timing constraint that shaped the design:** the box is shown at CREATE time, ~100s before the
  decomposition exists, so the value cannot be seeded client-side as #210 assumed. Taylor ruled
  **option A** — blank means *Auto*, and `runDecomposeJob` fills the blank server-side after the
  decompose (`deriveGapfinderTargetAreas` in `lib/probe-v2.js`, written into the same
  `db.setProbePayload` statement as the payload via a new optional 4th arg). An explicit number
  always wins; a non-Gap-Finder mode or an unmeasurable hierarchy writes nothing at all.
  11 unit tests (`tests/unit/probe-v2-scan-size.test.js`: chain-vs-count, branch, dangling id, all
  four clamp boundaries, empty/malformed, cycle) + 2 contract tests pinning that a 3-arg
  `setProbePayload` never touches `probe_config`. **Still open:** the exact formula is Taylor's pick,
  not Scott's — show Scott these numbers before the pilot. *Original blocked-state note:* The
  scan count IS derivable from `depth_target` + `principle_hierarchy` size, both already emitted;
  Taylor computes it client-side and seeds the stepper from it, replacing the hardcoded `5`. No new
  `DECOMPOSE_TOOL` field, no schema change, no prompt edit — the `additionalProperties:false` blocker
  is moot. **Still Taylor's to propose (Scott vetoes):** the exact formula — show Scott the numbers it
  produces on real material before shipping. **Not ruled:** single number vs. range midpoint (single
  is the working assumption, the stepper takes one value), and whether the count differs by probe mode
  (Gap-Finder-only today, non-blocking). *Original blocked-state diagnosis, kept for context:* verified
  2026-07-29: `DECOMPOSE_TOOL` emits only `principle_hierarchy` / `seeds` / `depth_target` and is
  `additionalProperties:false`, so the model *cannot* emit one; neither decomposer prompt mentions scan
  sizing. The only derivable number is `principle_hierarchy.length` — a raw count, not a judgment. The
  stepper's default is a hardcoded `value="5"` (`public/student.html`). **Possible free win in #210 Q3:**
  if Scott says the scan count is a function of the `depth_target` the Decomposer already emits, Taylor
  can compute it client-side with no schema or prompt change at all.
- **Post-probe design-intake screen is confusing; reframe as "finishing setup"** (`index.html`,
  `#designIntakeIntro`). Taylor's direction: heading **"Let's finish setting up your course"** + copy
  that it'll ask a few more questions to tailor the course.
  **Status: ✅ shipped 2026-07-29.** Heading + body reframed to Taylor's wording; landing on a
  method-fork right after a diagnostic read as a brand-new task instead of the next step of the one
  just started. **Still open, deliberately untouched:** whether *Fill out a form* stays or collapses
  into the conversational flow — Taylor said capture only, he'll instruct. Both buttons kept; this was
  copy only.
- **Map→scoring handoff has no loading feedback** (no animation on the route; "writing up your
  results" hangs a long time during the Opus Scorer call).
  **Status: ✅ shipped 2026-07-29 (`public/probe.html`).** Two distinct holes, both fixed:
  (1) the probe chat had **no indicator at all** — `addMsg('bot','')` made an empty bubble and nothing
  moved until the first token, so a slow Prober turn looked like a frozen screen. Added thinking dots
  from turn start, plus an idle indicator that reappears after the last token if the stream stays open
  ≥1.5s — that window is the server's `await persist(...)` before it emits the scoring transition, i.e.
  exactly the beat Taylor saw. One mechanism covers both the persist beat and a mid-turn stall.
  (2) the scoring page's stage text **froze**: it advanced every 4s then *stopped the timer* on the last
  stage, so "Writing up your results…" sat there for the rest of a 30-200s Opus call with only the CSS
  spinner moving — frozen copy reads as hung. Now elapsed-aware (0/8/20s) with two honest overflow
  stages at 45s and 90s ("still going — don't refresh"), mirroring `createScoringLoader` in index.html
  so both loaders age the same way.
- **🔴 Probe → design handoff: the Architect proposed a curriculum saying "no probe ran" — right
  after a probe ran.** The gap-map IS wired to the Architect (`context.learner_diagnostic`,
  `agent_master_architect.md:33/92` ← `curriculum-designer.js:366-385` ← project-scoped probe memory).
  **ROOT CAUSE FOUND + VERIFIED (not a race): a camelCase/snake_case FIELD-NAME MISMATCH.**
  `db.listProjectMemories()` returns `memoryText` (db.js:2316); `extractProbeFindings()` reads
  `m.memory_text` (first-session-probe.js:137) → always undefined → always null →
  `learner_diagnostic: null` → the Architect hits its no-diagnostic fallback line. **The handoff has
  never worked since it was built 2026-07-21.** Tests missed it because the fixtures feed snake_case
  (`first-session-probe.test.js:228-247`) — a test pinning a contract the real caller never produces.
  Prod-verified on session `44489e32`: memory written 17:18:37, Architect answered 17:48:44, all
  user_ids match — 25 min margin, so timing/ownership/prefix all ruled out. Fix = one line (+ fix the
  fixtures to the real shape; blast-radius: audit other `listProjectMemories` consumers for the same
  confusion). **Status: ✅ shipped 2026-07-29 (commit `e22615e`, main — not yet pushed)** —
  `extractProbeFindings` reads `memoryText`
  (snake_case kept as back-compat fallback); fixtures corrected in `first-session-probe.test.js` +
  `curriculum-designer.test.js`; new seam contract test `projects-db.test.js` D13f runs the real
  `listProjectMemories` output straight into the real extractor. Blast-radius: every OTHER consumer
  (server.js:1474/1528/1627/1653/1694/1724/1748) already read `memoryText` — this was the only one.
  Also shipped in the same commit (Taylor ruled 2026-07-29): a DB read error no longer presents as
  "no probe ran" (retry once → mark UNAVAILABLE, never a false denial); the prefix match is anchored
  to `startsWith` (a session note quoting the phrase was promotable to gap-map evidence — prod-checked,
  5 probe memories, all anchored). A second intent-check pass caught a bug the fix itself introduced:
  the probe-evidence labeling sentence was gated on a truthy `probeFindings`, so the UNAVAILABLE
  marker would have told the Architect the learner completed a probe — false denial traded for false
  assertion. Gated on real findings + test-pinned.
  **Still open — ⏳ Scott (shared-todo #204):** `agent_master_architect.md:33` has no branch for
  "the diagnostic could not be READ" — it types the field as present-or-absent, so the Architect is
  left guessing on a degraded turn. One line of prompt wording, Scott's call.
  **Logged, not fixed:** the read uses `limit: 20`, so after ~20 project memories the probe memory
  scrolls out of the window on a re-design turn — same symptom, different cause. Not urgent.
- **✅ shipped 2026-07-29 — Intake now learns THAT a probe ran (presence-only).** Taylor ruled
  2026-07-29 that the real need is **acknowledgment, not question-skipping**: *"I needed it more to
  just acknowledge to the user that the gaps would be used to create the course. So that I felt like
  it wasn't forgotten."* Offered full-gap-map / presence-only / trimmed, he took **presence-only as
  the safer shape** — it keeps the Intake's answer-blind character (`agent_master_intake.md:21,:37`)
  intact, since the findings text would let it quote gaps back or start verifying.
  Shipped: `context.diagnostic_present = true` on the intake path, emitted **only when findings are
  in hand** — never `false`, absent in every other case (no probe / thin probe / unreadable read), so
  it is a licence to acknowledge and never a claim that no probe ran. Also: the read is skipped when
  Supabase is unconfigured (was logging a degrade line on every intake turn). Intent-check caught
  both the `false`-as-negative-claim risk and the log noise before commit.
  **SHIPS INERT — ⏳ Scott (shared-todo #205):** `agent_master_intake.md` has no probe reference, so
  nothing changes until Scott's prompt half lands. Same ship-inert pattern as `todays_date` /
  `decomposition`. **Still ⏳ Scott, deliberately NOT built:** whether intake should go further and
  SKIP questions the probe already answered — that needs the findings content, a larger change.
  **(superseded) Original row:**
  `curriculum-designer.js:369` scopes the diagnostic to the Architect only. Intake asks questions
  blind to what the probe already found. **Was: 🛠 Taylor (inject into intake context) + ⏳ Scott
  (how intake should USE it — skip already-answered questions).**
- **Curriculum/course takes a long time to build** (Architect call + probe scoring block 30–200s;
  compounds the missing loading feedback). **Status: 🛠 Taylor** (perf + loading UX).

**2026-07-28 — the TEACHING session on the same maze project (A3, "principle 1 of 8").** Full
detail + transcript excerpts: `session_feedback_2026-07-28_taylor_maze_probe.md` § G. Headline
items (many resolve via **#195 lane-divide prompt flips — dormant engineering is DONE**):
- **Spec-vs-concept: spec lookups (usage string, error format, direction order) should be TOLD, not
  Socratically mined** → #195 items 6 (input mark) + 7 (term/polish → Fluency queue), dormant until
  Scott's prompts emit/read them. **⏳ Scott (prompt flips) — engineering done.**
- **Course-map disconnect:** map marks Fluency terms correctly, yet probe + session made the learner
  hunt for them → same #195 flip. **⏳ Scott.**
- **Session scored 42 — miscalibrated + discouraging; "maybe we don't need a number"** (2nd scale
  complaint today). **⏳ Scott (anchor workstream) + Taylor (hide number in UI).**
- **Session report redesign:** lead with transfer-problem analysis; blurbs → "strengthen your
  understanding of X"; hide reasoning + why-this-number; last session shows "project home" not
  "next session".
  **🟡 3 of 4 shipped 2026-07-29 (`index.html` `renderScoreCard`).** ✅ Reasoning block REMOVED — it
  was prof-audience defensibility copy, and it was where A4 stated the number in prose, so this closes
  the session-report half of the score leak (#206) in code. Hiding it also drops the
  why-this-number explanation — same field, one change. *Cost, accepted:* the "here's why Summit scored
  it that way" demo reveal is gone from the learner card; `reasoning` is still in the payload and
  persisted, so it belongs on a prof/admin surface if a pitch needs it. ✅ Gaps header → "Strengthen
  your understanding of X" (falls back to the bare phrase on a standalone session with no topic).
  *Checked:* the anti-homework rule partly lived in the old words "in your next Summit session" — the
  in-Summit invitation is still carried by the footer's next-session button and the CONTENT rule is in
  Scott's A4 prompt, so the rule holds; if that button ever goes, the header must take the framing
  back. ✅ Last-session CTA → "Go to project home →" plus a "that was the last session in this course"
  line. Uses the EXISTING `project.projectComplete` field (server.js:5844-5853) — **re-read fresh at
  score time on purpose**, because it is computed from closed-session count and a value stashed at page
  load reads `false` on exactly the final session. Fire-and-forget + fail-open: the card paints
  instantly with the normal button and swaps when the read lands.
  **🔴 STILL BLOCKED — the headline item. ⏳ Scott (shared-todo #207):** "lead with the transfer-problem
  analysis" has no A4 field. `reasoning` is holistic + prof-facing and `application_problem` is cleared
  post-score. The code has carried a comment marking this exact gap since 2026-07-17
  (`index.html`: *"a How you did on the final problem section belongs HERE… no isolated A4 field yet"*).
- **Pacing:** 30-min ask not honored (8 principles); wants skip-principle / speed-up controls;
  repeated "put the whole function together again" asks cost too much time.
  **🔍 DIAGNOSED 2026-07-29 — the length feature is NOT missing, it is being IGNORED.** The
  `project_summit_session_length_and_progress_bar` memory was stale: everything the 2026-07-17 design
  called for has since landed — intake asks the per-sitting question (`agent_master_intake.md:67`), the
  Architect folds it into the depth budget and emits it (`:94`), A2 is told to size toward it
  (`agent2.md:192`), the schema carries it, and A3 emits the `⟦n/N⟧` progress marker so the loop bar
  is live (that bar is what showed "principle 1 of 8" — the feature working).
  **Prod evidence:** Mazes stored `session_length_target_minutes: 25` on the master AND on the teaching
  session's own gameplan; A2 authored **8 principles**. Across all 6 sessions that have ever carried a
  target, target and principle count are **uncorrelated**: 25→8, 25→2, 45→8, 52→6, 75→5, 75→5. Small n,
  unambiguous direction — 25 min got more principles than 75 min.
  **✅ shipped 2026-07-29 (code backstop):** a sizing check in `synthesizeAndStore`'s existing 2-attempt
  loop (`lib/three-agent.js`) rejects an egregiously oversized gameplan ONCE, re-asks A2 with the target
  and an explicit max stated, then accepts whatever comes back. **NOT a runtime cutoff** — Taylor's
  target-never-enforcement ruling stands; this sizes at AUTHORING time, which is what the 2026-07-17
  design said should happen. Threshold deliberately loose (4 min/principle → only the 8-in-25 case
  trips). Same posture as the close-detector net: code backstopping a prompt behavior.
  *Intent-check caught a bug the guard itself introduced* — discarding the oversized-but-valid gameplan
  spent the loop's only retry, so oversized-then-any-other-failure would have hard-failed a synthesis
  that previously succeeded (learner waits 30-200s, gets "Synthesis failed" over a soft preference).
  Now the oversized gameplan is kept as a fallback: the guard can only ever cost a model call, never a
  session. Two more caught + fixed: the nudge said "keep every other field," which would have carried a
  `close_spec.scope`/`rubric` authored against 8 principles into a 6-principle session (Agent 4 scoring
  the learner on ground never taught); and the nudge can land merged into the learner's own last turn,
  so it now disowns itself as learner speech and forbids echoing.
  **⏳ Scott — shared-todo #208** (make the sizing rule bind in `agent2.md` + set the real
  minutes-per-principle number; the code's 4 is a floor, not a pedagogical claim) **+ #209** (A3 pacing
  contract: what skip/speed-up are allowed to compress, and the honesty boundary so pacing can't farm a
  score — Taylor deliberately did NOT build a skip button, since a button for something you can already
  type changes nothing until A3 honors it).
  **Logged, not fixed:** on a project whose session 1 runs A2 with no master yet, the resized gameplan
  becomes the project master (`server.js:3700`) — so the shrink is durable and nothing records that
  principles were deferred. Not hit by Architect-designed projects (master already exists).
- **Tone/flow:** weird "has that been sitting with you" opener + small-talk deflection; harsh "No —"
  correction; unclear "first line of real logic" question; accept pseudocode more widely; transfer
  problem wants a code example; the "settle the bet" callback wasted end-of-session time.
  **⏳ Scott.**
- **UX mechanics:** blinking cursor with no feedback (regression?); "Building your gameplan"
  interstitial mid-session → copy should be "Hang tight while we personalize the rest of your
  session"; Tab-indent inside code blocks / IDE feel; abort a too-early transfer-problem send;
  scoring slow (again).
  **Status: 🟡 3 of 5 shipped 2026-07-29.**
  ✅ **Blinking cursor — not a regression, a gap that was never covered.** The special phases all had
  loaders (Architect `planLoader`, synthesis `synthesizingLoader`, scoring `createScoringLoader`); a
  plain A3 teaching turn had *only* the 2px blinking caret (`theme.css:218-226`) for the entire model
  latency. A caret is an idle-INPUT affordance — it reads as "your turn" exactly when it isn't, which is
  why it felt like a hang. Added thinking dots on plain turns, paired with every cursor teardown in the
  stream handler so no branch can leave them dangling; skipped in the Architect phase (planLoader owns
  that window, two indicators reads as a glitch). Deliberately NOT elapsed-aware staged copy — a
  teaching turn is usually seconds and staged reassurance every turn is noise.
  ✅ **Interstitial copy** → "Hang tight while we personalize the rest of your session", with all three
  rotation stages + the overflow line reworded to match. The bug was WHEN it appears (after teaching has
  begun), so "building your gameplan" read as starting over.
  ✅ **Tab indents inside a code block** (`public/lib/code-composer.js`) — two spaces via the existing
  `insertTextAtCaret` helper (the composer is contenteditable, not a textarea, so there is no
  `selectionStart` to splice). **Shift+Tab left as browser default on purpose** — trapping both
  directions would make the composer a keyboard dead end with no escape route.
  ✅ **Abort a too-early transfer-problem send — shipped 2026-07-30 as a PRE-SEND guard (Taylor ruled
  option (a)).** On the transfer-problem answer turn *only*, Enter stops sending (it makes a newline),
  the send button becomes a differently-coloured **"Submit my answer"**, and a line under the composer
  says so before the learner reaches for Enter. The reported failure was a reflex Enter mid-thought
  shipping a half-written answer as the final unaided response — that path is now structurally
  impossible, and it costs the learner nothing since they already press once either way. Armed by the
  `awaiting_close_response` SSE event (previously a `console.log` no-op) **and on resume from the server
  phase** — the armed state is a JS variable, so a learner who closed the tab to think and came back
  would otherwise get Enter-sends back on exactly the turn where it is unrecoverable. New optional
  `enterSends` predicate on the composer; absent for every other caller/turn → unchanged.
  **Honest limit, accepted:** it does not help someone who reads their answer, clicks Submit, and only
  *then* realises they were early. That needs a real undo (see below), which Taylor ruled out as the
  rarer case.
  🔴 **A real UNDO after sending — still not built, needs a server change.**
  Verified: `scoreSession` is `await`ed inline in the `awaiting_close_response` branch (`server.js:2481`)
  and the phase flips to `closed` on success, so killing the request client-side does nothing — the
  server scores anyway. There is **no `AbortController` anywhere in the client** (repo-wide: the only
  `.abort()` is a Discord webhook timeout). Rollback paths exist only for *failures*, never
  user-initiated. So a real "unsend" means not scoring inline — a grace window or an explicit confirm
  turn, plus an endpoint to roll `awaiting_close_response` back to `loop`. A frontend-only version can
  only add a pre-send confirm, which is weaker and adds friction to every close.
  ⏳ **Scoring latency** — separate item, next in the queue.
- **✅ KEEP:** TA-style walk-through ("actually kind of cool"); teaching better idioms (enumerate,
  append, strip); the recursion-core elicitation ("really good to help me better understand").
  Open design Q for Scott: walk high-level steps vs. write-everything-out — "one specific tutorial
  out of a list of tutorials."

- **2026-08-03 — 🔴 Probe run (Taylor, Mazes/recursive-backtracking): the prober has no stopping rule — it re-asked work he'd already done, waited on him indefinitely, then walked him all the way to the answer anyway.** Four surface complaints, one root cause. (a) **Answers weren't credited across representations** — he gave a full correct verbal trace, then drew the solved grid; each was treated as not answering the other (*"wait I totally did already"*). (b) **Closed holes kept getting drilled** — part (a)/(b) follow-ups continued after correct answers (*"again. This is so obvious"* / *"I kinda feel like I am just reanswering questions"*). (c) **Stall handling is too patient** — on *"I'm not sure"* it asks *"Are you stuck, or are you thinking?"* and holds; Taylor: *"Shouldn't it just let me move on quicker?"* (d) **…and the hint ladder states the answer as a question anyway** (*"You walk forward marking dots. Then you hit a wall… What does the algorithm do?"*) — slow AND gives it away. Net: *"it is kinda feeling like I will be doing this problem forever. I wish it would feel like I did the problem, it got my reasoning, and I can move on."* Framing for Scott: a probe is a **diagnostic**, not a teaching loop — teaching behavior (elicit until they get it) is leaking into a surface whose job is to detect a hole and move on. **CORRECTION on first read:** this is NOT a missing-rule problem. `agent_prober.md` already prohibits all five behaviors — the re-test ban (L71), no-chain-of-sub-questions (L162), never-introduce-a-fact-they-didn't-say (L138), one-reframe-then-mark-the-floor (L160–162), and check-in-*once* (L254) — and all five were violated inside a single problem. It's a **compliance** failure. Two things genuinely open: (i) the re-test ban says "already shown" but never says a **different representation** counts as shown (prose trace vs. drawn grid) — a real gap; (ii) the instruction the model actually optimizes, *"push each principle for coherence until it resolves,"* is unbounded, and L71's *"a few exchanges at most"* is a tone instruction, not a countable cap. **Status: ⏳ Scott-pending — shared-todo #240.** Source: `session_feedback_2026-08-03_prof_student_flow.md` §4.
- **2026-08-03 — Probe answer format is never stated, and coordinate entry is exhausting.** The maze trace problem asks the learner to name every dotted cell in prose. Taylor: *"this is just a lot of coordinates to write"* / *"that'll take forever"* / *"just annoying to type."* His own fix, and the one he was most confident about: **hand the learner a skeleton to fill in rather than asking for prose** — *"It would be nice if the format was given to them."* Also floated: click-the-dots on a rendered grid, or multiple choice that still requires shown work. The skeleton partly dissolves the coordinate problem (a pre-drawn grid beats "list the coordinates"). Open fork: the skeleton has to come from whoever authors the problem (decomposer/prober emits an explicit answer-format field) with the frontend just rendering it. Real tension to resolve first: the prober prompt (L138) bans introducing structure the learner didn't produce, and a skeleton *is* handed-over structure — so where's the line between format scaffolding and answer scaffolding? **Status: ⏳ Scott-pending — shared-todo #241** (is a skeleton a hint?) + **🛠 Taylor** (author + render it; note the diagnostic problems come from `agent_decomposer.md`, a placeholder prompt, so the emitting side is Taylor's, not Scott's). Source: `session_feedback_2026-08-03_prof_student_flow.md` §3.
- **2026-08-14 — 🔴 Gap-Finder has a hard stopping rule for FAILURE and none for SUCCESS, so a strong learner burns the whole scan budget on ground they already own.** Taylor's dogfood run on the "Interview Prep" material (session `probe-v2-439b8672`, 16 exchanges, 32 messages). **Coverage: 5 areas scored out of 31 principles in the payload** — 23 never touched, including both binary-search families, all three DP principles, greedy, backtracking, heaps/top-K, intervals, linked lists/Floyd, union-find, monotonic stack, bit manipulation, and *"stating time and space complexity unprompted."* **5 of the 16 exchanges went to Two Sum alone** (unsorted → check-then-insert order → sorted → pointer movement → duplicates), producing scores of 72 and 60 — i.e. five turns spent confirming the learner was fine. **Root cause (verified against the prompt):** `agent_gapfinder.md:70` states a hard, precondition-bound depth cap on failure (*"one rung, then mark… You never descend twice"*) and it fires reliably — twice in this transcript. There is **no symmetric rule capping depth on success**; line 33's *"breadth-first / coverage before depth"* governs probe ORDER, not when to leave a principle, and is a soft preference. So the rule isn't stated-and-ignored, it is **absent** — which means this is not the "more prose won't work" case. **Second defect, arguably worse for the fall pilot:** the scan ends on a stall, not on coverage — after *"I have no idea"* it closed while `probe_state` shows it mid-probe on `directed_cycle_detection` (probes: 2). **A weaker learner therefore gets a THINNER map; coverage is anti-correlated with need**, which is exactly backwards for Reynolds' intro-CS cohort. **Config half:** `probe_config` on the material is `gapfinder_target_areas: 5` — the cap was hit by design, so the prompt fix and a config raise must land together or the result is just a faster 5-area scan. **Taylor ruled 2026-08-14:** stop on production-complete, not on correctness — *"they may start out right and that at the end whether they are now wrong, or still right, either way once they have stated it all, it is time to move on."* Operational form proposed (awaiting his rule): *a principle ends the moment it can be marked; the only licensed second question is the one rung down after an "I don't know."* Hangs on the marks already defined at `agent_gapfinder.md:36`, requires no correctness judgment (correctness belongs to the Scorer per line 17), and mirrors the shape of the rule that already works. **Status: 🛠 in flight — prompt edit NOT yet written.** Per the prompt-edit protocol: technique named (precondition-bound hard rule, not few-shot — the source's discriminator puts "when to stop probing" in the rules-govern-decisions bucket), wording still to be shown to Taylor, replay-harness test still to run. Must not disturb the `[SCAN STATE]` block (`:56-60`, last week's label-fishing fix) or the neutrality rule (`:80`). Source: this session, 2026-08-14; transcript + scores + config read directly from the DB.
- **2026-08-14 — 👁 Scorer quality held up on spot-check, but all 8 gap classes came back `concept` — zero `term`, zero `polish`.** Same session. All eight principle blurbs were verified against the transcript and each cites what the learner actually said; the two sharpest are real catches — sliding window scored 20 for *"move the left pointer up just one"* (canonical is jump past the last occurrence) and monotonicity scored 10 for claiming the window survives negatives and proposing a shrink-from-the-right fix. It also credited genuine partial production (55 on the two-pointers discriminator for the index-preservation reason; 5 on topological sort while noting the graph instinct as positive). No label-fishing observed. **But migration 078's first real run is degenerate:** two-pointers (72 — mechanism described correctly, canonical form absent) and *"couldn't name the pattern"* on sliding window both look like plausible `term` calls that weren't made. n=1, so **watch for recurrence before touching the Scorer.** **Status: 👁 monitor.** Source: this session, 2026-08-14.
- **2026-08-17 — 🔴 Summit told a learner it couldn't see the transfer answer they had just given — the browser was deleting it.** Taylor's dogfood run on tree recursion (session `6d64d77f-ab86-44e1-bdf7-8135b60ac931`). A3 posed the Maximum Path Sum transfer problem, Taylor answered at 17:00 (message 15341, correctly persisted with `agent='agent4'`), asked *"how did I do on the transfer problem?"* at 17:02, and got **"I don't see your answer in our conversation — you jumped straight from the problem to this question."** **Root cause (verified in code, not inferred):** on the `awaiting_close_response` turn the server fires A4 directly and A3 never speaks, so the client's `fullResponse` is legitimately empty. `public/index.html`'s post-stream handler treats empty `fullResponse` as *the API call failed* and pops the user message off `conversationHistory` — and `conversationHistory`, not the DB, is what later turns actually SEND. So the answer was in the database and absent from the conversation. **This is the second half of a hole whose first half was fixed 2026-08-03** (session `c2f6dadf`, identical symptom): that fix added the server-side `recordChatExchange`, which repaired the reload/next-session path but not the live turn. **Status: ✅ shipped 2026-08-17** — the capstone turn is now distinguished from a failed turn and the answer is kept, paired with the same close line the server persists; contract test `tests/unit/close-line-parity.test.js` guards the two copies against drift. **Known residual, Taylor ruled 'leave it':** if a FILE rides with the transfer answer, the DB copy includes the file text and the in-memory copy does not, so A3 sees the artifact after a refresh and not before. Rare (pivot-table case) and diverges toward the richer copy. Source: this session, 2026-08-17; transcript read directly from the DB.
- **2026-08-03 — 🛠 A mid-probe refresh restarted the probe.** Taylor refreshed after being stuck by a redeploy and lost the run. Probe sessions don't resume. **Status: 🛠 Taylor owns** — relevant to the in-flight `public/session-resume.js`. Source: same doc §5.

---

## Rendering / UI

- **2026-05-06 — Markdown code-fence rendering.** Triple-backtick code blocks in tutor responses rendered as inline prose. **Status: ✅ shipped** (marked v14.1.4 + role-conditional rendering landed 2026-05-07 per cold-read debt entry). Source: `session_feedback_2026-05-06.md` finding 1.

- **2026-05-28 — Markdown rendering takes a long time.** Re-surfaces the deferred "incremental markdown rendering during stream" item (gameplan Tier 3, queued 2026-05-22). Taylor re-raised it alongside the new projects pages — confirm whether the slowness is the end-of-stream `marked.parse` transform in the chat (`index.html` `renderToBubble`) and/or markdown rendering on the new dashboard/project pages. **Status: 🛠 ready-to-ship — Taylor owns** (perf; known regression risks around cursor/code-block flicker — see gameplan Tier 3 note). Source: Taylor 2026-05-28.
- **2026-05-28 — Dashboard + all new pages should match the chat page's blue/gold theming.** `dashboard.html` uses its own light-grey header instead of the shared navy `.header`; `project.html` likely diverges too. **Status: 🛠 IN FLIGHT — Taylor owns** (background agent applying chat-page palette to dashboard.html + project.html, uncommitted, pending Taylor's review 2026-05-28). Source: Taylor 2026-05-28.
- **2026-05-28 — Dashboard should have ONE "new project" button, not two.** Empty state shows both the header "+ New project" and the hero "+ Create your first project" (both open the same modal). **Status: 🛠 IN FLIGHT — Taylor owns** (background agent consolidating, uncommitted, pending review 2026-05-28). Source: Taylor 2026-05-28.
- **2026-05-28 — Project description should be collapsible (esp. long descriptions).** On `project.html`. Show-more/less toggle, only when text overflows. **Status: 🛠 IN FLIGHT — Taylor owns** (background agent, uncommitted, pending review 2026-05-28). Source: Taylor 2026-05-28.
- **2026-05-28 — Web search for up-to-date source material (future).** Let the agent search the web for current material based on a project's description, so curriculum reflects the latest. **Status: 👁 future — Taylor builds, Scott pedagogy input needed** (freshness vs. the planned curriculum/gameplan; logged to gameplan Tier 3 deferred). Source: Taylor 2026-05-28.
- **2026-06-18 — Probe doesn't render markdown (parallel to the 2026-05-06 code-fence bug, never fixed for probe).** `public/probe.html` never loads marked and renders the Prober's chat turns + student report with `textContent`, so `**bold**`/headers/lists/code fences show as raw text. index.html got marked on 2026-05-07; probe.html was never given the same treatment. Fix mirrors index.html's `renderToBubble` and includes a CSS half (move `white-space: pre-wrap` from base `.msg`/`.report` into a `.streaming` modifier so marked HTML doesn't double-space). **Status: 🛠 ready-to-ship — Taylor owns** (Review-tier rendering plumbing; same textContent→marked trust posture index.html already ships). Long-form + file:line in `probe_walkthrough_findings_2026-06-17.md` § 8. Source: Taylor 2026-06-18.

- **2026-07-24 — No logo in the chat view.** natalierenae924 session. **Status: 🛠 ready-to-ship — Taylor owns.** Source: `session_feedback_2026-07-24_natalie.md` § 3.F item 36.

## Tester feedback (non-Scott, non-Taylor)

- **2026-07-24 — natalierenae924 — first cold outside learner; she quit mid-session.** Non-technical college-age user, financial-literacy/insurance project, watched live by Taylor. Full findings are filed under Agent 3, Rule 1, Onboarding, Master Intake/Architect and Rendering above. **Taylor's headline:** *"The prompts follow the research, but they need to also follow human psychology and teaching principles. It's like the Elder that has no social skills — applying the research the robot way. He knows the gospel and is so smart, but the person can't learn because they aren't making the experience enjoyable and the person feels dumb."* **Why this row matters beyond its findings:** every major failure here was already an existing `⏳ Scott-pending` row (2026-05-14 doubles-down-when-redirected, 2026-05-14 escalates-on-terse, 2026-05-28 over-drills, 2026-05-13 vocabulary carveout). Two prior signals were dismissible as Taylor/Scott being unrepresentative; **this is the third, from a cold outside user who abandoned the session.** The pattern is no longer "monitor." **Status: ⏳ Scott-pending — top of the next agenda.** Source: `session_feedback_2026-07-24_natalie.md`; transcript `notes/transcripts/session_2026-07-24_natalierenae924.md`.

- **2026-04 — Noah (Aptive) — rejection-tolerance measurement is the #1 D2D value prop.** Noah's unsolicited wish: *"measure how reps handle rejection under pressure."* Summit's Push Back / struggle sequence naturally produces this signal. Implementation idea: load a rep pitch into Summit, generate a customer-avatar that pushes back relentlessly, audit rule tracks pushback-recovery delta over time. Not Demo 1 work — D2D-track item that connects to the parallel Scott-D2D arc. **Status: 🛠 ready-to-ship** (post-Reynolds, when D2D track resumes). Source: `noah_aptive_interview_2026-04.md` § "Synthesis — #1 thing."

## Schema / validation gaps (cold-read findings)

These were surfaced during cold-reads of gameplan.json schema rather than from session feedback proper, but listed here for completeness — they're concrete bugs that affect production behavior.

- **2026-05-05 — gameplan.json whitespace bug.** `minLength: 1` on `course_id` doesn't reject whitespace-only strings (`"   "` passes). Fix: add `pattern: "\\S"` to the section 5 course_id constraint. **Status: 🛠 ready-to-ship.** Source: `gameplan_taylor_notes.md` § "Follow-up agenda."
- **2026-05-05 — gameplan.json section 5 (allOf + if/then) has no regression tests.** Needed: mode=course + course_id=null → fail; mode=standalone + course_id="abc" → fail; whitespace-only course_id → fail (after bug fix); enum case-sensitivity (mode="Course" → fail). **Status: 🛠 ready-to-ship** (logged in `test_debt.md` if not already). Source: `gameplan_taylor_notes.md` § "Follow-up agenda."
- **2026-06-17 — standalone probes NEVER score (production-breaking, learner-facing).** `messages_agent_check` allowed only `agent1/2/3` (+NULL) and was never widened for probe-v2's `agent='prober'`. Every `/start` probe's transcript INSERT was silently rejected (`23514`, fire-and-forget so swallowed) → 0 `messages` rows → `countProbeExchanges`=0 → always `incomplete`. Breaks the entire student "Join a probe" loop (no transcript/score/report) and blocks Why-Summit (gated behind a *completed* probe). Bridge/first-session probes masked it (intake turns persist as `agent1/3`). Fix: **migration 033** (widen the CHECK) + `tests/live_messages_agent_constraint.js` regression guard. Gate missed it because it mocks the DB (schema↔code drift is invisible to it). **Status: 🛠 ready-to-ship** (migration drafted, pending prod-apply via dashboard + commit). Source: 2026-06-17 probe browser-smoke walkthrough; root cause reproduced live (controlled insert → `messages_agent_check`).

## Workflow / dogfood-tracking gaps

- **2026-05-05 — `dogfood_observations.md` referenced but doesn't exist.** `summit_review_topics.md` calls out tracking session-quality observations from Taylor's own Summit study sessions in a `dogfood_observations.md` file. That file was never created, so observations from Taylor's dogfood sessions (JS-async, prompt-caching, etc.) live nowhere durable. The feedback registry partially serves this now, but a dedicated dogfood-observations file would catch finer-grained per-session UX notes that don't rise to registry-level. **Status: ❓ unclear** — decision: roll into this registry, or split out? Default: roll in unless volume grows. Source: `summit_review_topics.md` § "Notes on running these as Summit sessions."
- **2026-04-01 — Standardized tester-feedback collection never built.** Scott's directive at the April 1 demo session: *"create Google Forms or baked-in survey questions after each session"* for the 5-10 person tester pool. Doesn't appear to have been built. The 2026-05-12 reframe pulled focus to Reynolds 2-demo sprint, so the original tester pool is paused — but post-validation when broader pilot testing resumes, a standardized feedback mechanism is a real gap. The current ad-hoc feedback flow (Taylor reads Supabase transcripts manually) doesn't scale past a handful of testers. **Status: 👁 monitor** (revisit when pilot testing resumes post-Reynolds). Source: `work_meetings/scott_demo_session.md` § "User Testing Plan."

## Production-readiness gaps surfaced by Scott's Chrome-extension session 2026-05-13

- **Application beat is missing for build-style topics.** Session built principles 1-4 of the gameplan but never moved to "open a text editor and write your manifest.json." Painful for build-style topics (Chrome extensions, programming); not a problem for conceptual topics (listening, leadership, Bayes). Implications: (a) Demo 1 v1 leans drop-down toward conceptual; (b) production needs a real "application phase" component of Agent 3 or a fourth agent stage. Connects to Rule 1 softening (worked-example analysis is the missing piece). **Status: ⏳ Scott-pending** (production-stage design, not Demo 1). Source: `demo1_for_scott.md` § "Key design decisions" item 2.
- **Session length: 9 min felt right to Scott but won't to all cold users.** Real session was 9 min mid-Push-Back; full would be 12-15 min. Risk for cold-forwarded profs without expectations-management framing. Two cheap mitigations: time/progress indicator + expectations-setting copy. Latter is in onboarding flow item 6b. **Status: 🛠 ready-to-ship (expectations copy)** + 👁 monitor (progress indicator deferred). Source: `demo1_for_scott.md` § "Key design decisions" item 7.

---

## Fluency Mode (drill runtime / speed round)

- **2026-07-28 — First live drill run (Taylor, Mazes project): judge walked the learner OFF a correct answer and asserted a false fact.** The sys.argv exchange: Taylor's first answer (width 2 / height 3 / filename 4) was correct; the drill's "Does that still hold?" walk-back made him flip to a wrong answer, the agent briefly affirmed the wrong answer, then its recount scaffold claimed "`python` is index 0, `maze.py` is index 1" — false (`python` isn't in `sys.argv`) and self-contradicting its own final answer. For the memorization use case this is the disqualifying failure mode until a drill-judge eval (backtest on real transcripts) passes. **Status: ⏳ Scott-pending (prompt) + 🛠 Taylor (eval harness).** Source: `session_feedback_2026-07-28_fluency_drill_maze.md` (transcript `b1fb6bbc…`).
- **2026-07-28 — Drill posture: accept/reject fast on recall items, keep pushback for conceptual items.** Wrong → red ✗ + show the real answer + requeue later this session; right → confirm and advance, never a socratic walk-back. Taylor explicitly liked the conceptual pressure-test (`spot = "."` — "what's wrong with that line?") — keep that branch. Also: honor "move on"; don't double-ask (prose then code); drop "six words or fewer" sharpening; don't drill terminal-call minutiae rapid-fire wanted. **Status: ⏳ Scott-pending** (drill prompt is his; this IS the #69 live-test feedback). Source: same doc, § 1.
- **2026-07-28 — Fluency UX rebuild: flashcard model.** Card + answer box, flip on submit, green ✓ exits right (done today), red ✗ exits left (requeue this session), Enter advances, `1/30` counter (numerator = corrects), per-card **Ignore** button (permanently removes node, denominator decrements). Terminal items as flashcards, conceptual items keep typed production. Entry points: Fluency button on each project page + top-left dashboard button that drills everything due today (`/api/fluency/plan` exists); then retire `fluency.html`. **Status: 🛠 ready-to-spec — Taylor owns.** Source: same doc, § 2–3.
- **2026-07-30 — Card mode DEMOTED after live use; conversational drill back as primary, but ONE TURN AT A TIME.** Taylor used cards on real content and ruled: the conversational feel was right after all — the fix he actually wanted is presentation, not interaction model. Drill now takes the full screen and shows ONLY the current tutor turn (no transcript, no previous turns, learner's own messages never rendered; history still goes to the server). All entries (hamburger, dashboard button, project button) route to the same conversational experience; card mode stays reachable but dormant (footer link on fluency.html, "Experimental"). The judge-eval work carries over if cards return. **Status: ✅ shipped 2026-07-30.** Source: Taylor live smoke, this thread; plan `fluency_card_mode_plan.md` §rulings.
- **2026-08-05 — Second live drill run (Taylor, interview-prep content): seven complaints, four of them recurrences of the 2026-07-28 findings after the 2026-07-30 rebuild. NOT YET TRIAGED — captured verbatim, awaiting a walkthrough with Taylor.** (1) **No submit signal** — *"It feels like my answer just disappears. I at least want a check mark or X."* (2) **Synonym answers marked short** — he said "mistakes" for "past mistakes" and "implementation" for "the move" and got a walk-back; *"I don't want to have to retype it."* (3) **Double-asking after the reveal** — the drill prints the canonical text and *then* asks him to say it back, or asks "what does that carry that yours didn't?" on an answer it just called correct; happened on at least four items. (4) **The "what does that carry that yours didn't?" move fires every time** — *"I feel like what I said was just as good. I don't want to have to answer this question everytime."* (5) **Typo policing** — *"minor typo on 'two pointers'"*; he doesn't want it. (6) **Comparative:** *"Honestly the speed round is much more satisfying"* — worth asking whether the drill should move toward the speed round's shape rather than be patched turn-by-turn. (7) **Dead end at the end** — *"Once the session ends it is not clear what to do."* Items 2/3/4 are the same failure family as the 2026-07-28 "accept fast on recall, never socratic walk-back / don't double-ask" row — recurrence *after* the 2026-07-30 conversational rebuild is itself the signal. **Open: the drill transcript has not been pulled yet** (Taylor asked for it; session id unknown). **Status: 🟡 untriaged — walkthrough with Taylor pending**, provisional split UI/Taylor (1, 7) vs drill-prompt/⏳ Scott-pending (2, 3, 4, 5). Source: `session_feedback_2026-08-05_fluency_drill.md` (verbatim).
- **2026-08-05 — Submit-acknowledgement in the drill UI: DEFERRED to future work (Taylor's call, 2026-08-06).** Item 1 of the second-live-run row above (*"It feels like my answer just disappears. I at least want a check mark or X"*). Scoped and not built. Design finding worth keeping: **a client-side ✓/✗ would be fabricating a grade the model never issued** — the drill prompt (`prompts/agent_fluency_drill.md`, four-move card, lines 76–127) emits no verdict token on drill cards; only the speed round emits `✓ Fast.` / `✓ Good.`. So the frontend-only version is a **RECEIVED** signal, not a graded one: a persistent chip in `public/fluency/drill.html` on submit (`✓ Answer sent`) that survives the whole SSE stream and clears when the next tutor turn renders — a vanishing spinner doesn't fix the complaint. A real ✓/✗ needs a verdict token from the drill prompt = Scott's lane. **Status: 💤 deferred — future feature.** Source: `session_feedback_2026-08-05_fluency_drill.md` § 1.
- **2026-07-28 — Speed round rendered empty with no explanation.** Working as designed but starved: requires sharpened nodes (1/30; `sharpen` fired once in 16 reps) ∩ NOT_AUTOMATIC bucket (0 — the one sharpened node was fresh + assisted). Minimum: empty-state copy. Design fork for Scott: sharpen more often, or fall back to canonical text as the speed target. **Status: 🛠 (empty-state) + ⏳ Scott-pending (pipeline).** Source: same doc, § 4.
| 09-11 | **Taylor, live Stripe test-mode run:** cancelled three subscriptions through the customer portal and Summit never noticed -- the dashboard kept saying "renews October 11" while Stripe said "Cancels Oct 11". Cause was NOT the webhook, which arrived and returned 200: API version 2026-04-22.dahlia expresses a scheduled cancellation as the `cancel_at` TIMESTAMP and leaves `cancel_at_period_end` FALSE, and we read only the boolean. A customer who cancels, is still told they renew, and sees another charge calls their bank rather than cancelling twice. Fixed by `extractCancelAtPeriodEnd` (`cd6a660`), confirmed end-to-end by driving the portal: resume wrote false, cancel wrote true, banner changed. | ✅ shipped |
| 09-11 | **Found while driving the portal:** Stripe's cancellation-reason dropdown is REQUIRED by default and "Continue to cancellation" silently no-ops until an option is picked -- no error, no highlight. This is almost certainly where Taylor's three earlier cancel attempts died. Not a Summit bug; a Stripe dashboard setting (Settings -> Billing -> Customer portal -> Cancellation). Taylor to make the reason optional. | 🛠 ready-to-ship |
| 09-11 | **Taylor, redeeming a bypass code:** verbatim *"it said it worked and the bottom banner has an outline, but it is blank."* The redeem-success handler hid the code card but not the Subscribe card, so a learner who redeems free access is still shown a $7.99/month button underneath the confirmation. Regression from `a104d67`, which made both paid paths render together; it hits exactly the Reynolds-forwarded professors and pilot participants that change existed to protect. Fixed in `0f93be1` with a browser regression. | ✅ shipped |
| 09-11 | **Taylor, immediately after purchasing:** verbatim *"it says start a session, and then just takes me back to the dashboard. I want it to take me to a new dashboard that shows all of the new options."* Nothing marks the moment access is unlocked -- the learner pays and lands on the same screen they were already on. Design work, not a patch; scheduled for 2026-09-15. | ⏳ pending |
| 09-11 | **Taylor, on the paywall:** *"we need to make it so that it actually shows them what is included."* The page says only "Full access to Summit -- $7.99/month. Cancel anytime", so a stranger arriving from a probe report cannot tell what they are buying. Taylor gave the three lines on 2026-09-15 (tutor closes probe gaps / learning projects build a curriculum / cancel anytime); Claude worded them and showed him the rendered card. Shipped on branch billing-ui, pinned by paywall.spec.js. | ✅ shipped |
| 09-11 | **Taylor, during the same run:** *"Summit is being really slow right now for some reason."* No diagnosis attempted and no measurement taken, so this is an observation rather than a finding. Deliberately left unscheduled until someone measures it. | 👁 monitor |
| 09-19 | **Taylor, right after the Stripe live cutover, on a standalone probe report:** verbatim *"If I am subscribed and click on close gaps with summit in the old probe I still get directed to stripe. Even bigger issue is that there is no way to create a project from the gaps found in my probe."* The report's forward CTA branches on whether the probe belongs to a project (`public/probe.html:3688-3697`), not on whether the viewer has access -- so a standalone probe always renders the Subscribe card, including for a paying subscriber, and offers no path from its gap map into a project. Same root cause for both halves. | ⏳ pending |

---

## Per-session source docs (long-form context for the registry rows above)

- `session_feedback_2026-08-03_prof_student_flow.md` — **professor setup → decomposition review → student probe**, walked live by Taylor (Mazes source). Prof-flow copy/surface punch list + the prober's no-stopping-rule findings + the answer-format-skeleton idea.
- `session_feedback_2026-08-05_fluency_drill.md` — **second live Fluency drill run** (Taylor, interview-prep content); raw verbatim complaints, untriaged, transcript not yet pulled
- `session_feedback_2026-07-28_fluency_drill_maze.md` — **first live Fluency drill run** (Taylor, Mazes); professor read on the memorization use case + organized improvement backlog + speed-round-empty diagnosis
- `session_feedback_2026-07-24_natalie.md` — **first cold outside learner** (natalierenae924); Taylor's live raw notes + structured findings + transcript evidence. Transcript saved in-repo at `notes/transcripts/session_2026-07-24_natalierenae924.md`.
- `session_feedback_2026-05-06.md` — Taylor's own Summit-on-self session (JS async)
- `scott_chrome_extension_session_supabase.md` — Scott's Chrome-extension session transcript pulled from Supabase
- `scott_feedback_chrome_extension_2026-05-13.md` — Scott's feedback conversation after using Summit
- `scott_demo1_conversation_2026-05-13.md` — Scott's Demo 1 design conversation
- `agent1_intake_sharpening_proposal.md` — standalone proposal on Scott's desk
- `demo1_for_scott.md` — Scott-handoff doc consolidating all Demo 1 decisions + open questions
- `scott_meeting_2026-05-19.md` — Scott meeting (voice call) capturing scoring + payment + welcome decisions; 4 of 6 Scott blockers resolved

**Session transcripts** (raw, from Supabase) — query directly when needed:
- `73ccb19b-c6f3-49c0-ac61-07b8ec34e340` (Taylor 2026-05-14, Japanese)
- `7fba3cc3-89b4-4cca-a685-2bf2f6a062e4` (Taylor 2026-05-14, time-mgmt)
- `65218e3d-f42f-41c9-a992-9113fcb60281` (Scott 2026-05-13, Chrome extension)
| 09-29 | **Taylor, CS111 pilot walk (python probe, prod):** the Prober *"just moves on to the next area without acknowledging when they answer incorrectly. I think this is correct, but I just wanted to note in case we want to change this. Maybe we need to write a bdd test here that encodes exactly how it should respond to different answers."* Pre-framing added to the intro instead (203d1bb). Candidate scenario for after the pilot; pedagogy call is Scott's. | 👁 monitor |
| 09-29 | **Taylor, same walk:** *"The scoring takes a while. Maybe we can tackle that in the refactor."* Not measured. | 👁 monitor |
| 09-29 | **Taylor, same walk:** *"The highlighted errors in the score report are white which is hard to see."* Cause: accent-soft highlight + inherited white text inside the navy learner bubble. Fixed 203d1bb (staging); not yet promoted. Also: *"The rest of the score report was perfect!"* | 🛠 ready-to-ship |
| 09-29 | **Taylor, same walk, on the probe intro:** *"This just looks kinda AI"* — and *"Maybe part of this is I need to go look at some other apps to find their UI principles to make it better design."* Parked by Taylor for after the pilot. | 👁 monitor |
| 09-29 | **Taylor, CS111 Midterm 1 walk (prod, session `probe-v2-58e555f8-2081-46e9-8db7-655bf5f8bb7a`):** *"it didn't catch this error"* — msg 21617 asked which index prints `30` from `[10, 20, 30]`; learner answered `3` (msg 21618, an off-by-one — correct is 2); the Prober moved straight to an unrelated if-statement question (msg 21619) with no follow-up on the wrong answer. Taylor: *"Let's just log that for now."* Same shape as the earlier "moves on without acknowledging" note; check whether the Scorer still flags it in the report. Prober is Scott's prompt. | ⏳ Scott-pending |
| 10-01 | **First real CS111 pilot students (prod, Claude transcript review):** learner `a6ae…` (session `probe-v2-afb2b36d-cf99-4084-b3b9-2fc9146b0a28`) finished all six areas in 18 min with full step-by-step reasoning; report (lecture score 63) was accurate and specific — caught the missing `KeyError` name, π×9 ≈ "81", "never close the file" inside a `with` block, `list` called a keyword. One factual slip in the report: says `continue` "skips the increment" (it skips the add to `total`). | 👁 monitor |
| 10-01 | **Same pilot, learner `3f29…`** (session `probe-v2-82c4c699-def1-4d37-9440-602f1464e435`, lecture score 35): answered the first trace with the indexed VALUES `50,40,30,20` instead of the printed SUM (140). The Prober asked only about `range` and moved on; the **Scorer's report then credited it** ("connected those values to the correct list indexes and pulled the right items"). Third occurrence of the Prober-moves-on-past-a-wrong-answer shape (see 09-29 rows), and the first where the report ALSO missed it. Risk register S10; agent_feedback rows (gapfinder + scorer). | ⏳ Scott-pending |
| 10-01 | **Same session `3f29…`:** the report's P4 lists untested harder questions (e.g. `mido.Something` imports) and calls the Prober's own dictionary question "a giveaway". `mido` IS in the CS 111 Exam 1 V3 carve (77 mentions) — not a cross-material leak, as first logged. Open question is only whether listing never-asked questions reads as noise to a learner. | 👁 monitor |
| 10-01 | **Same pilot, engagement:** `3f29…` took 1h40m with 50- and 35-min gaps and one-to-five-word answers — likely multitasking; the 28-min estimate held for the engaged learner only. A third sign-up (`f2ba…`, session `probe-v2-a4870f11-…`) saw the first question and left without answering. No survey responses from any of the three. | 👁 monitor |
