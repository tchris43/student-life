# Scott Prompt Audit Queue

A queue of prompt sections that need your pedagogical attention. Each entry shows what's currently in the prompt (the working version that keeps the system functioning) and the intent behind it (so you know the goal to serve when you rewrite). Replace the current text with whatever framing fits your pedagogical model — the placeholders are there to unblock implementation, not to be final.

**Status tags:**
- `⏳ pending audit` — in repo, you haven't reviewed
- `🔄 in revision` — you're actively editing
- `✅ audited` — accepted (with or without your edits)
- `❌ rejected` — pulled back; revert or rewrite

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

## Planned (not yet in the prompts — coming during Days 3-4 implementation)

The next four entries describe placeholders Claude will insert during Days 3-4 build (Tuesday-Wednesday). Listed here so you can preempt the wording — if you'd rather draft the right version from scratch instead of refining a placeholder, send Taylor your version before then and we'll just insert yours.

### agent1.md — skip Op 1 + Op 2 when global learner context exists

**Currently in the prompt:** *nothing yet — Day 3 placeholder*

**Claude will insert something like:**

> If `global_learner_context` is provided in your input (a record of the learner's background landscape and verified analogical domain from a prior session), do NOT re-run Op 1 (broad surfacing) or Op 2 (depth verification). The learner has already been surveyed; re-eliciting wastes their time and signals you're not paying attention. Read the provided context as already-established and use it to inform Priming. If the learner spontaneously offers a new landscape item during the session, note it but do not pivot to re-eliciting.

**Intent:** Background landscape + analogical_domain are stable across topics and projects. Re-asking every session is a friction point you flagged in the 2026-05-27 meeting. Server extracts them from A1's handoff at first-ever session close and writes as a learner-global memory; A1 receives this context on all subsequent sessions and skips re-surfacing.

### agent1_returning.md — NEW FILE for session 2+ in a project

**Currently in the prompt:** *file doesn't exist yet — Day 3 placeholder*

**Claude will draft a file roughly shaped:**
- Welcome back (1 turn) — name today's focus from the per-session gameplan
- Lighter priming (1-2 turns) — anchor today's principle to existing landscape (don't re-elicit it)
- Targeted probe (1-2 turns) — Rule 3 generative opening on today's principle specifically (not broad-spectrum)
- Handoff (1 turn)
- Total: ~5-6 turns
- Skip: Op 1 (landscape surfacing), Op 2 (depth verification) — already done in session 1

**Intent:** Subsequent sessions in a project have the learner's landscape + verified depth from session 1's intake. Re-eliciting is redundant. The intake should still feel like real intake — not a perfunctory "hi, what do you want to learn today?" — because you flagged in the engaged-listener framing that returning learners shouldn't be ghosted. A real but calibrated intake.

### agent2.md — curriculum production on session 1, refinement on session N

**Currently in the prompt:** *nothing yet — Day 3 placeholder*

**Claude will insert something like:**

> If `master_gameplan` is provided in your input, use its `decomposed_source_material`, `background_landscape`, and `analogical_domain` as already-established context (do not re-elicit). Use `prior_session_summaries` to inform learner_context. Use `gaps_from_previous` to bias `principle_hierarchy` toward what's still open.
>
> On session 1 of a project, produce a `curriculum` field covering all planned sessions ahead. Curriculum is a target, not a contract — future A2 calls may deviate when learner gaps require revisiting earlier principles.

**Intent:** A2 builds a multi-session curriculum on session 1 of a project (so the learner has a planned arc), then refines per-session from master + memories + gaps on subsequent sessions. Curriculum gives the system a coverage guarantee without making it rigid; A2 can deviate when gaps require it.

### agent4.md — write memory_summary alongside score for project sessions

**Currently in the prompt:** *nothing yet — Day 4 placeholder*

**Claude will insert something like:**

> When the session is part of a project (input will include `project_id`), produce a `memory_summary` field alongside your score. The memory_summary should capture, in 500-1000 characters (4000 char hard cap), what is worth remembering about THIS LEARNER from THIS SESSION for future sessions in this project. Specifically: any elements you drew on for your scoring analysis — learner-specific framings that worked, misconceptions you observed, prior knowledge surfaced, posture/effort dynamics, anything that would help a future A2 build a better-tailored gameplan. Do not include topical content (the principle hierarchy lives in the master gameplan); focus on the LEARNER.

**Intent:** A4 doubles as the memory writer for project sessions. Anything A4 used in its scoring analysis also gets persisted as a memory, so future A2 calls have learner-specific context to draw on. Memory structure is intentionally loose right now (free text) — you'll refine the structure when you see real examples and decide what's worth remembering.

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
