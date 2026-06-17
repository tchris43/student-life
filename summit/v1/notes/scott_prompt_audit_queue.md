# Scott Prompt Audit Queue

A queue of prompt sections that need your pedagogical attention. Each entry shows what's currently in the prompt (the working version that keeps the system functioning) and the intent behind it (so you know the goal to serve when you rewrite). Replace the current text with whatever framing fits your pedagogical model — the placeholders are there to unblock implementation, not to be final.

**Status tags:**
- `⏳ pending audit` — in repo, you haven't reviewed
- `🔄 in revision` — you're actively editing
- `✅ audited` — accepted (with or without your edits)
- `❌ rejected` — pulled back; revert or rewrite

---

## 2026-06-09 — Probe-report tool: add `topic` + `gap_list` + `suggestions` (ADDITIVE — keep prose `gaps`)

**Status:** ⏳ pending audit

**What to add (the existing prose `gaps` stays exactly as-is — the free funnel renders it):** the Seeded Session / Paid-Project feature needs `produce_probe_report` to emit three new OPTIONAL fields:
- **`topic`** (free probe) — a short clean topic name (e.g. "Photosynthesis"). Becomes the seeded project's name on conversion; without it the project gets a generic fallback name.
- **`gap_list`** (session-1 *refine*, and Entry-B probe) — the gaps as a STRUCTURED array `[{title, detail}]` (not prose), so each becomes a discrete selectable/closeable row. For the refine: if the probe had a free **taste**, emit the tasted gap marked **closed**.
- **`suggestions`** (free probe, optional) — "how to close these gaps without Summit" (free-tier self-help). Deliberate free-tier exception to anti-homework; paid sessions keep anti-homework.

**Why flagged now (Taylor 2026-06-09):** wiring the seeded-session seeding + gap-state. The tool *schema* gains these optional fields (ours); the pedagogy content (what a good topic / gap / suggestion reads like) is yours. Refs: `seeded_session_spec.md` O5, `seeded_session_plan.md` §2a.

---

## 2026-06-05 — agent1.md: Probe-context closing copy promises a Full-Summit synthesis that Probe doesn't do

**Status:** ⏳ pending audit

**The issue:** `agent1.md` is SHARED between Full Summit and Probe Mode. When A1 fires `end_intake`, its closing line (the "give me one second…" beat) is written for the Full-Summit flow, where it's followed by A2 synthesis building a gameplan. In **Probe Mode there is no synthesis and no gameplan** — `end_intake` transitions straight to the triage scan (`agent_probe_triage.md`). So a Probe learner hears A1 promise a "full learning plan" / synthesis that never arrives; the next thing they see is the triage agent scanning for gaps.

**Currently in the prompt:** A1's `end_intake` closing copy (the line A1 says right before calling the tool) assumes a synthesis hop. Grep `agent1.md` for the intake-close / "one second" framing.

**Intent / what to decide (Scott's call):** A1 needs Probe-context-aware closing copy. Two shapes to choose between: (a) make the closing line generic enough to fit BOTH flows ("give me a moment to look at where you're at"), or (b) branch the copy by context if the prompt has a way to know it's a Probe session. The Probe framing should set up a *diagnostic scan* ("I'm going to map where your understanding is strong and where it thins out"), NOT a full plan. Keep it honest to the Probe positioning — Probe diagnoses, it doesn't resolve.

**Why flagged now (Taylor 2026-06-05):** surfaced while wiring the intake→triage auto-advance (the frontend now auto-kicks the triage scan with no dead beat, which makes the mismatched promise more visible — the scan starts immediately after the full-plan promise). Not blocking; placeholder copy works, just sounds wrong for Probe.

---

## 2026-06-03 — agent3_probe_upward_build.md: NEW FILE for Probe Mode (Upward Build only)

**Status:** ⏳ pending audit

**Currently in the prompt** (entire new file at `summit/v1/prompts/agent3_probe_upward_build.md`):
- HARD RULES (load-bearing, must NOT be relaxed across rewrites): never reveal correct answers; never explain gap content; no resolution strategies; no teaching during Probe; only `produce_probe_report` tool allowed (no end_intake, no end_loop, no mark_gap_closed)
- Calls `produce_probe_report` with `gaps` text field at end of Upward Build. Schema is inline in server.js next to SCORING_TOOL_SCHEMA, reusing A4's `gaps` text shape so the existing score-card UI renders without modification (score block hidden for cohort users per design lock 2026-06-01)
- Light placeholder Upward Build mechanics — runs a minimum viable gap-discovery loop

**Intent:** A3 variant for Probe Mode, per Probe summary: *"Agent 1 intake + Upward Build portion of Agent 3 — diagnostic only — find the ceiling, identify gaps. Stops before Push Back."* Scott authors the pedagogy refinement: full Upward Build mechanics, ceiling-detection criteria ("when have you mapped enough"), gap-prioritization (which gap goes first when multiple surface), posture tier calibration in Probe context, opening move. **The HARD RULES are non-negotiable** — they encode the prof-facing positioning ("we don't replace your teaching; we map student gaps") AND the anti-Anki ethic. Everything else is Scott's pedagogy domain.

**Why this was needed:** Probe Mode requires a Drive-tier A3 variant that gates the entire Probe + taste-first conversion flow. Without it, Probe collapses to "intake + synthesis from intake alone" which doesn't surface gaps via the Upward Build mechanic the summary describes. Placeholder lands so the chat handler phase machine can wire end-to-end; Scott replaces with real pedagogy when available.

**Origin:** Taylor + Claude 2026-06-03 during probe_taste_first_design.md correction pass.

---

## 2026-06-03 — agent3_single_gap.md: NEW FILE for taste-first conversion (one gap close)

**Status:** ⏳ pending audit

**Currently in the prompt** (entire new file at `summit/v1/prompts/agent3_single_gap.md`):
- HARD RULES (load-bearing experiment contract, must NOT be relaxed): work on ONLY the target gap (deflect if learner brings up another); no `end_loop` with `close_type='transfer_problem'`; no `end_loop` at all (chat handler treats end_loop from this variant as an error); MUST call `mark_gap_closed` when learner demonstrates understanding
- Context injection at session start: `probe_report` text (full report for reference) + `target_gap` (first gap from report — the ONE gap this session works on)
- Calls `mark_gap_closed` with `close_summary` text — server transitions taste_loop → taste_closed → awaiting_conversion and renders the conversion offer screen

**Intent:** A3 variant for the taste-first conversion experiment — learner closes ONE gap with Summit as a free taste before deciding whether to pay for closing the rest. Scott calibrates the pedagogy: Push Back depth for single-gap mode (shorter than full Loop, but how short?), "what counts as closed" criteria (lenient enough to keep conversion offer credible, strict enough that the close feels real to the learner), derail-handling (learner pulling toward another gap), opening move (different from full A3 — no Upward Build needed since gap is pre-specified), how to handle if the target gap reveals a deeper prerequisite. **The HARD RULES encode the experiment contract** — Scott can refine pedagogy freely but the structural constraints (one gap, no transfer_problem, terminate via mark_gap_closed only) survive.

**Why this was needed:** Per Concern 1 LOCKED option c in probe_taste_first_design.md (Taylor + Scott aligned 2026-06-01), A3 needs a dedicated single-gap variant that terminates via a new `mark_gap_closed` tool — NOT the overloaded `end_loop` close_type machinery. Without this, the taste-first flow has no clean stop signal between "gap closed" and "show conversion offer."

**Origin:** Taylor + Claude 2026-06-03 during probe_taste_first_design.md correction pass.

---

## 2026-05-27 — agent4.md: don't flag AI-surfacing-code as posture failure in AI-assisted-coding projects

**Status:** ⏳ pending audit

**Currently in the prompt** (new section added after the Memory section):

> ## Calibrating "generation posture" for AI-assisted-coding projects
>
> For projects that teach AI-assisted coding (verifying AI-written code, diagnosing bugs in AI-generated output, etc.), do NOT flag the learner's act of asking Agent 3 to quote or surface code as a posture failure. That IS the AI-assisted workflow they are training:
>
> - AI surfaces the relevant code (Agent 3 quotes from its system-prompt context)
> - Learner REASONS about the quoted code — spots bugs, applies pattern-checklists, makes diagnoses
> - The learning evidence is in the REASONING, not in the lookup
>
> If the learner asks "can you pull up getMySession?" — that is correct workflow, not posture failure. The right gap to flag would be: "learner spotted no issues after the code was quoted" or "learner ran the wrong pattern-checklist."
>
> This applies specifically to AI-assisted-coding projects. For traditional-pedagogy projects (foreign language, math fundamentals, history) where the learner is expected to recall material from memory, "asked AI to look it up" remains a real gap. Read the project topic to calibrate which mode applies.

**Why this was needed:** A4 produced this gap on the verify-AI-code project session 2:

> "Generation posture — learner repeatedly asked Summit to 'pull it up for me' rather than going to the code. This is the exact muscle the verification workflow requires. Future sessions should keep refusing to fetch and force the look-up, since the workflow collapses if the learner won't open the file."

This directly contradicts the agent3.md quote-source rule pushed earlier the same day (which says A3 should quote code from its context rather than delegate lookup to the learner). Misalignment surfaced because A4's prompt was authored before the A3 quote-source change. A4 was applying traditional-pedagogy posture-failure framing to an AI-assisted-coding context where asking AI to surface code is the correct workflow being trained.

**Scope flag:** Pedagogical alignment. Scott should refine the framing but preserve the core distinction: in AI-assisted-coding projects, the learning evidence is REASONING about quoted code, not the act of asking for it. The carve-out for traditional-pedagogy projects is preserved so the rule doesn't accidentally green-light "AI does my Spanish vocab for me."

**Origin:** Taylor 2026-05-27 — flagged the A4-produced gap as misguided right after the agent3 quote-source rule landed.

---

## 2026-05-27 — PROPOSAL: agent4.md dual scoring for project sessions (session_score + project_score)

**Status:** ⏳ pending audit / not yet implemented

**The problem (verified against real data 2026-05-27):**

Current A4 produces a single `score` field per Scott's existing design: "Score is fluid. Reassessed whenever the learner engages with the topic. Can go up or down." Scoring is against the TOPIC, not the session.

On the verify-AI-code project, sessions went:
- Session 1: 35 → 58
- Session 2: 55 → 68

Pattern in the data: A4 anchored the next session's starting_point near the previous session's ending score (55 ≈ 58), and the next session's score crept up (58 → 68). The risk: A4 may drift lenient because it sees prior scores in context and treats them as ground truth rather than re-assessing from scratch.

Taylor's instinct: per-session scores might feel artificially monotonic for project sessions; the architecture conflates "did I do well on TODAY's focus principles" with "where am I overall on the topic."

**Proposed dual-scoring design:**

For project sessions (mode = "course"), A4 produces TWO fields instead of one:

1. **`session_score` (0-100, required for project sessions):** how well the learner demonstrated mastery on TODAY's focus_principles specifically (the curriculum entry's principles). Resets each session — only graded against what was on today's docket. No anchoring on prior scores.

2. **`project_score` (0-100, required for project sessions):** cumulative state on the FULL project topic, re-assessed each session with rigor — A4 should challenge itself: "would this learner pass an unaided diagnosis on principles from sessions 1, 2, 3 even though today only covered 4?" Can go down if prior coverage erodes.

Standalone sessions continue to produce just `score` (existing).

**UI implication:** project detail page session rows show both: "Session 3 · score 72 · project mastery 64." Mountain fill could use project_score for smoother climbing visual rather than just session count.

**Why dual-score over alternatives:**
- Cumulative-only (current): lenient-drift risk + can't tell if today moved the needle
- Per-session-only: clean signal per session but no overall mastery signal
- Dual: clean session signal + cumulative mastery with explicit rigor on the cumulative side

**Scott to decide:**
- Is dual scoring pedagogically right for Summit's projects? Or is the single fluid score the better model and the drift just needs prompt-side rigor (e.g. anchor questions in agent4.md: "did learner demonstrate mastery on principles X, Y, Z from prior sessions?")?
- If dual: refine the agent4.md prompt language to enforce both dimensions. Schema change required (SCORING_TOOL_SCHEMA gets session_score + project_score; existing `score` could stay as alias for backwards-compat or be deprecated).
- UI change downstream: render both numbers; pick which one drives the mountain visualization.

**Origin:** Taylor 2026-05-27 — surfaced the drift concern after seeing session 1 (35→58) and session 2 (55→68). Wanted dual scoring to separate "today's win" from "overall mastery."

---

## 2026-05-27 — agent3.md: quote source from context, don't delegate lookup to learner

**Status:** ⏳ pending audit

**Currently in the prompt** (inserted in Guided Reading section just before "Behavioral Rules" around line 243):

> **YOU quote concrete source material — don't delegate lookup to the learner.** When the source is in your system prompt context (PROJECT SOURCE MATERIAL section, or uploaded study material), YOU have the code/text. Locating it is your job, not the learner's. When you reference a specific function, line, or passage, paste it directly in your message, then ask the question that requires the learner to reason about it. "Go look at getMySession in db.js" is the wrong move when getMySession is in your context — paste the function inline and ask "what do these two .eq() filters do?" The learning happens in the REASONING, not in the lookup; do not add lookup friction. (Tier 4 Safari Guide exploration — where the learner generates from their own knowledge or genuinely searches new territory — is the exception; that's directed independent generation, not "I have the answer in front of me but I'll make you go find it.")

**Why this was needed:** Smoke test 2026-05-27 — A3 had the entire Summit codebase in its system prompt (server.js, db.js, three-agent.js — injected after project source material support landed) but kept asking the learner to "pull up" or "go look at" functions A3 could see directly. Pattern: "Think about getMySession in db.js — there are two .eq() filters on that query. Do you remember what they are, or can you pull it up?" Then on pushback: "I want you to go look. It's in db.js — search for getMySession. Tell me what the two .eq() filters are when you find it." Pedagogically muddled: making the learner LOCATE code is not the learning task; REASONING about code is. The lookup was just friction A3 was adding because its prompt had no guidance on "you have the source, quote it."

**Scope flag:** Pedagogical. Tier 4 carve-out preserved (Safari Guide independent generation is real exploration, not delegated lookup). Scott should refine the framing but preserve the load-bearing distinction: quote what you can see; the learner reasons.

---

## 2026-05-27 — agent3.md: scoring is A4's job, not A3's

**Status:** ⏳ pending audit

**Currently in the prompt** (replaced the old "Understanding Score" section that lived around lines 389-403):

> ## Scoring — handled by Agent 4, never by you
>
> You (Agent 3) NEVER assign scores, grades, or numeric assessments. Scoring is the job of Agent 4 (the scoring agent), which runs AFTER you close the session against the full transcript. Your closing message must contain:
>
> - **No numbers.** No "Understanding score: 62/100," no percentages, no "you scored," no letter grades.
> - **No self-assessment language.** Do not summarize the session as a level of mastery or a position on a scale.
> - **No grade-shaped framing.** "Solid foundation," "you're at C-level," "you scored well on X" are all forbidden — they shape the learner's read of their own progress before Agent 4 has produced the authoritative score.
>
> What you DO produce in your closing message: a description of what was built this session, and either the transfer problem (close_type=transfer_problem) or the designed-progress finish line (close_type=incomplete_session). The score is generated AFTER, by Agent 4, and rendered to the learner separately. Your job is to teach and close cleanly. The score is not your output.

**Intent:** A3 must stop generating its own scores; A4 is the scoring agent. Your refined version should preserve the prohibition (no numbers, no grade-shaped framing in A3's close) while sounding like you wrote it.

**Heads-up on collateral damage:** The old A3 section also contained pedagogical guidance on the **scoring curve calibration** — harsh curve, 70s normal, 90+ exceptional, "best practitioners score in high 80s and low 90s," trajectory-over-number framing, "high love high expectations." That guidance is gone from agent3.md. Please check whether agent4.md captures it; if not, migrate it there. This is valuable pedagogy that shouldn't be lost — it just doesn't belong in A3 anymore.

**Why this was needed:** Smoke test 2026-05-27 — A3 generated "Understanding score: 62/100" in its close message, contradicting the A4 architecture and creating a demo failure mode (Reynolds will ask "wait, who's scoring this?").

---

## 2026-05-27 — agent3.md: transfer problems are answered THIS session, not the next one

**Status:** ⏳ pending audit

**Currently in the prompt** (appended to The Close section around line 425):

> **The transfer problem is answered THIS session, not the next one.** When you close with `close_type="transfer_problem"`, the learner's NEXT message is their unaided answer to the problem you just posed — that answer is what gets scored. Do not write "bring it back next session," "save this for later," "we'll pick it up next time," or any other deferral language. The close happens here, now: pose the problem, invite the unaided attempt, and call `end_loop`. The deferral language above ("set the next session's first step") applies only to `close_type="incomplete_session"` — never to transfer problems.

**Intent:** A3 must understand that transfer problems are answered immediately (the next learner message IS the unaided answer, scored on the spot). The deferral language Scott already wrote ("set the next session's first step") applies only to incomplete_session closes — not to transfer problems. Your refined version should preserve this hard line while sounding like you wrote it.

**Why this was needed:** Smoke test 2026-05-27 — A3 told a learner "no need to answer now, bring it back next session" after posing a transfer problem, breaking the end_loop flow. A3 was generalizing from the incomplete_session deferral language and misapplying it.

---

## 2026-05-27 — agent3.md: best analogy first, learner's domain when it fits

**Status:** ⏳ pending audit

**Currently in the prompt** (inserted at the top of the ANALOGICAL REASONING section around line 287):

> **Default to the best analogy available for the principle.** The learner's confirmed analogical domain from the Gameplan is one option — use it when it genuinely produces a strong bridge, but if a classical analogy, a well-established teaching example, or a universal scenario maps more cleanly, use that instead. Loyalty to the learner's surfaced domain is not the goal; the strongest bridge to the principle is.

**Intent:** Flip the analogy priority. Best analogy comes first; the learner's domain is one option, used when it genuinely fits. (This is the change you flagged in the 2026-05-27 meeting.)

**Heads-up on tension you'll need to resolve:** The Analogy Escalation Sequence at line 299 still describes entry points (Nudge / Concrete Scenario / fallback) in terms of the Gameplan's `analogical_rating` of the learner's domain specifically. With "best analogy first," this needs to be reconciled — either keep `analogical_rating` as evaluation of only the learner-domain case, or rebuild the escalation in terms of analogy strength generally regardless of which domain it came from. Your call.

**Why this was needed:** Scott meeting 2026-05-27. Taylor authorized making the directional change now; you to refine.

---

## 2026-05-27 — agent3.md: end_loop tool call required on every close

**Status:** ⏳ pending audit

**Currently in the prompt** (one section + three reinforcing references):
- **Primary section** (around line 425, "Signaling session end — REQUIRED"): A3 MUST call `end_loop` tool on close; without it, scoring doesn't fire and the response is incomplete
- **Line 51 (Tag protocol):** close-phase requirement note
- **Line 441 (THE LOOP):** "The Close always ends with an `end_loop` tool call — that is what triggers scoring"
- **Line 463 (SESSION FLOW step 6):** "transfer problem **plus an `end_loop` tool call**"

**Intent:** A3 reliably calls the `end_loop` tool on every close (transfer_problem or incomplete_session), so the server can auto-route to scoring without the manual Finished button. The mechanical wiring matters here more than the wording — the goal is reliability.

**Mechanical, not pedagogical:** You can keep this as-is or rephrase. The only requirement is that A3 reliably calls the tool. This is wiring, not teaching.

**Why this was needed:** Without the prompt-level requirement, A3 was stochastically failing to call the tool (~1-in-3 close attempts on emotional/Spanish topics). Commit `938875f`.

---

## 2026-05-27 — agent1.md: skip Op 1 + Op 2 when global learner context exists

**Status:** ⏳ pending audit

**Currently in the prompt** (new section inserted just before SESSION FLOW around line 168):

> # RETURNING-LEARNER CONTEXT (when provided)
>
> If a `--- GLOBAL LEARNER CONTEXT ---` block is present in your system prompt, you have already met this learner in a prior session somewhere on the platform. Their background landscape (Operation 1) and verified analogical domain (Operation 2) have already been surfaced and stored.
>
> When global learner context IS present:
> - Do NOT re-run Operation 1 (broad surfacing) — you already have their landscape items
> - Do NOT re-run Operation 2 (depth verification) — you already have their verified domain (or "no domain verified")
> - Read the provided JSON as established fact and use it to inform Priming
> - If the learner spontaneously mentions a new role, interest, framework, or recent context, note it briefly but do not pivot the conversation to re-eliciting
>
> When NO global learner context block is present, run the full Background Surfacing (Rule 4) as described below — this is the learner's first session on the platform.

**Intent:** Background landscape + analogical_domain are stable across topics and projects. Re-asking every session is a friction point you flagged in the 2026-05-27 meeting. Server extracts landscape + analogical_domain from A1's handoff at first-ever session close and writes as a learner-global memory; A1 receives this context on all subsequent sessions and skips re-surfacing.

---

## 2026-05-27 — agent1_returning.md: NEW FILE for session 2+ in a project

**Status:** ⏳ pending audit

**Currently in the prompt:** entire new file at `summit/v1/prompts/agent1_returning.md`. Roughly shaped:
- Welcome back (1 turn) — reference one specific anchor from prior session memories
- Lighter priming (1-2 turns, optional) — anchor today's principle to existing landscape, no re-elicitation
- Targeted probe (1-2 turns) — Rule 3 generative opening on today's principle specifically
- Handoff (1 turn) with four fields: today's focus, where learner stands on today's principle, new landscape items (if any), carry-forward gaps
- Total: ~4-6 turns
- Skips: Op 1 broad surfacing, Op 2 depth verification (both already done in session 1)

**Intent:** Subsequent sessions in a project have the learner's landscape + verified depth from session 1's intake. Re-eliciting is redundant. The intake should still feel like real intake — not a perfunctory "hi, what do you want to learn today?" — because you flagged in the engaged-listener framing that returning learners shouldn't be ghosted. A real but calibrated intake.

**Heads-up:** The placeholder has a "WHY THIS PROMPT EXISTS" section at the bottom that names the mechanical requirements (must skip Op 1/Op 2, must produce handoff that A2 can consume). When you rewrite, those can move/be removed — they're orientation notes, not pedagogy.

**Mechanical note:** `agent1_returning` is NOT in the admin draft system's VALID_AGENTS set yet. You edit the file directly during the placeholder phase. If you want admin-draft support, ping Taylor and we'll add it.

---

## 2026-05-27 — agent2.md: project context handling (session 1 curriculum + session N+ refinement)

**Status:** ⏳ pending audit

**Hardened 2026-05-27 (same day):** initial placeholder used soft language ("should be RICH," "your job is bigger than a standalone synthesis"). Sonnet 4.6 read these as suggestions, produced a valid gameplan with `principle_hierarchy` populated but left both `curriculum` and `decomposed_source_material` null. Result: A3 had no source content to teach from, asked the learner to paste code mid-session. Hardened to MUST language + explicit failure-mode warning ("If you leave decomposed_source_material null, Agent 3 will have NO source content to teach from and will be forced to ask the learner to paste code mid-session — a fatal failure") + added a self-check directive before the tool call. Scott: when refining, preserve the load-bearing constraint that both fields MUST populate on project session 1 with source — without those, the entire cross-session memory architecture collapses to standalone sessions.

**Currently in the prompt** (new section inserted just before "YOUR OUTPUT — THE SESSION BRIEF" around line 159):

> # YOUR INPUT — PROJECT CONTEXT (when present)
>
> When the session belongs to a project, your system prompt will include a `--- PROJECT CONTEXT ---` block. This block carries information you would otherwise have to elicit from scratch each time. The shape of this block depends on whether this is the first session of the project (no master gameplan yet) or a subsequent session.
>
> ## Session 1 of a project (no master_gameplan yet)
>
> The project context will include:
> - **scope_description** — learner-stated description of what the project covers (may be empty if they uploaded source files instead)
> - **source_material** — concatenated parsed text from all uploaded source files
>
> Your job on session 1 of a project produces a Gameplan that serves TWO purposes:
> 1. The master gameplan for the project — populate the `curriculum` field with an ordered list of session entries covering the whole project arc (3-7 sessions typical)
> 2. The session-1 gameplan — `principle_hierarchy` field contains ONLY session 1's principles (from `curriculum[0].focus_principles`). Set `session_index = 1`.
>
> Populate `decomposed_source_material` RICHLY on session 1 — `key_facts`, `terminology`, `worked_examples`, `analogies` from source. This is the only time you see raw source; subsequent sessions read your decomposition.
>
> ## Session 2+ of a project (master_gameplan exists)
>
> Project context will include master_gameplan, prior_session_summaries, gaps_from_previous, session_index.
>
> Your job: refine TODAY's per-session Gameplan from the master. Read `master_gameplan.curriculum` for today's `focus_principles`. **Deviation authority:** if `gaps_from_previous` requires revisiting earlier principles, you may override the curriculum. Curriculum is a target, not a contract.
>
> Re-evaluate `posture` based on gap signal. Set `session_index` to today's index, keep `mode = "course"` and `course_id` to the project's UUID.
>
> ## Standalone sessions (no project context block)
>
> Standard gameplan from intake + topic. Set `mode = "standalone"`, leave the new project-only fields null/empty.

**Intent:** A2 builds a multi-session curriculum on session 1 of a project (so the learner has a planned arc), then refines per-session from master + memories + gaps on subsequent sessions. Curriculum gives the system a coverage guarantee without making it rigid; A2 can deviate when gaps require it.

**Question for you:** the placeholder I wrote leans heavily on the existing v2.2 `principle_hierarchy` semantics — `curriculum` is a NEW concept that sits ON TOP of your existing principle hierarchy work. Specifically I treated curriculum as "groups of principles per session," with the principle_hierarchy filtered per session. Worth checking whether that division makes sense to you, or whether curriculum should be its own pedagogical structure (with new guiding questions like the existing decomposition trio at lines 67-75).

---

## 2026-05-27 — agent4.md: write memory_summary alongside score for project sessions

**Status:** ⏳ pending audit

**Hardened 2026-05-27 (same day):** initial placeholder used soft language ("you also produce a memory_summary field"). Verified against real data: session 1 of the verify-AI-code project DID produce memory_summary (Sonnet 4.6 included it stochastically), but session 2 OMITTED it. Same pattern as agent2.md before it was hardened. Replaced soft framing with MUST language + explicit failure-mode warning ("if you omit memory_summary on a project session, future sessions will have NO learner-specific context to refine from, and Agent 2 will be forced to rebuild the gameplan as if this learner were brand new — cross-session continuity collapses") + added a self-check directive ("did you populate memory_summary with substantive learner-specific observations?"). Scott: when refining, preserve the load-bearing constraint that memory_summary MUST populate on any project session — the projects feature's core promise (Summit remembers you across sessions) depends on it.

**Currently in the prompt** (Output section bullet list extended + new Memory section added at the end):

> ## Memory — project sessions only
>
> When this session is part of a project, you also produce a `memory_summary` field alongside the score. Standalone sessions omit this field.
>
> **Purpose:** future sessions in this project will be built by Agent 2 using `prior_session_summaries` (your memory_summaries from earlier sessions) to tailor the gameplan to THIS learner. Your memory_summary is the bridge.
>
> **What to capture (500-1000 characters, 4000 character hard cap):**
> - Learner-specific framings that worked
> - Misconceptions you observed
> - Prior knowledge surfaced
> - Posture and effort dynamics
> - Anything else you drew on for scoring that would help a future Agent 2 build a better-tailored gameplan for THIS LEARNER on THIS PROJECT
>
> **What NOT to capture:**
> - Topical content (the principle hierarchy lives in the master gameplan)
> - Session-by-session minutiae
> - Anything that would be true of any learner studying this topic
>
> The memory is about the LEARNER, not the topic.

**Intent:** A4 doubles as the memory writer for project sessions. Anything A4 used in its scoring analysis also gets persisted as a memory, so future A2 calls have learner-specific context to draw on. Memory structure is intentionally loose right now (free text) — you'll refine the structure when you see real examples and decide what's worth remembering.

**Mechanical:** schema (SCORING_TOOL_SCHEMA in server.js) has `memory_summary` as an optional field with `maxLength: 4000`. Server's scoreSession() persists the memory_summary to learner_memories.project_id=<projectId> after the score row writes. Non-fatal: memory write failure doesn't undo the score.

---

## How to use this file

When you sit down to audit:
1. Read each pending entry
2. Open the referenced prompt file in the repo
3. Find the section by the line numbers / quoted text
4. Replace the placeholder with your refined framing — or accept it as-is
5. Update the status tag here when done

You don't need to refine every entry immediately — Summit isn't broken with the placeholders in. But the prompts won't sound like you wrote them until you've passed through them.

Claude appends new entries when mechanical prompt additions land. Don't expect this to capture every word change — just the new sections that didn't exist before.
