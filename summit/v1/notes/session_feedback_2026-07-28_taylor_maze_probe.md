# Session feedback — Taylor's Pre-Test probe on the maze project (2026-07-28)

**Source:** Taylor ran a real Probe (Pre-Test mode) against `project3_recursive_backtrace_mazes.txt`
— a recursive-backtracking maze generator/solver **project spec (i.e. the assignment instructions)**.
This is the first real run of the two-mode probe after the 2026-07-27 mode-pick ship.

**Framing insight that colors everything below (Taylor):** the material was *the instructions for a
project*. So the real use case for Pre-Test on this kind of material = **make sure a student
understands a complicated project, and knows where to get help, BEFORE they start building it** —
not "grade their mastery." That reframes how instruction-type material should be probed and scored
(recall of an instruction ≠ a conceptual gap).

**The load-bearing strategic insight (Taylor):** the value Summit provides is **truly gauging
reasoning and getting to the ROOT of what someone doesn't understand.** Generating questions is nice
but replaceable/commodity — and *should be configurable*. The prompts' main focus should be
root-cause diagnosis, not question production.

---

## A. Prober pedagogy (mostly Scott's lane)

**A1 — Over-drills an established pattern.** On the maze, it asked ≥3 questions about "what happens
at each dot." Once a pattern is clearly established, one or two should be enough — it kept drilling
the same mechanic long after the learner demonstrated it.

**A2 — Asks trivially simple questions when competence is already shown.** e.g. "what is here?" when
it clearly already knew the learner understood the concept and could move on. Doesn't calibrate *up*
off demonstrated understanding.

**A3 — 🔴 Made the learner sound WRONG when they were RIGHT.** The most serious item. The (2,3)
sequence: learner correctly said (2,3) was a blank/space; the Prober repeatedly pressed
("Count the characters carefully…", "Take another look at row 2…", "Which columns are walls…") in a
tone that read as *correcting an error* — when the learner was correct the whole time. Antagonistic +
misleading; erodes trust. Learner: *"Why is it making it sound like I am wrong?"*

**A4 — Redundant / literally repeated questions.** It re-asked the same routing question verbatim
("Okay — so that route exists. Now, when the solver reaches E at (3,1) — what does the program
output…") after the learner had already engaged it. Felt like a loop.

**A5 — Synonym pedantry.** Learner said "hole"; Prober: *"What do you mean by a hole — what does that
look like in the grid?"* → learner: "space." It shouldn't care whether the learner says *hole* or
*space* — they're synonyms and the concept was clearly right.

**A6 — Instruction/recall content shouldn't get hard conceptual drilling.** For "less conceptual,
more just-instructions" facts (the 3×5 minimum-size rule, the exact error-message format), it drilled
as if they were reasoning gaps. Recall of an instruction is not a conceptual gap — the learner can
re-reference the doc.

**A7 — ✅ KEEP (what's already good):**
- **TA-style scaffolding done right** on the 2×4→3×5 rounding: when the learner was close it just
  rephrased; when wrong it added a little. Walked them to the insight like a good TA. *"This is
  actually pretty good."*
- **Moves on rather than over-drilling** (on the error-message recall it let it go).
- **The "keep it on you" refusal** (won't just hand the answer). *Nuance:* for the
  assignment-completion use case, some info is genuinely good to surface — a pure refusal may be
  wrong when the point is "understand the project + know where to get help."
- **A genuine 'ohhh I get it now, I was wrong' moment** happened (the grid-stores-characters-not-
  numbers thread) — that's the desirable-difficulty payoff working.

---

## B. Scorer / scoring (Scott + Taylor)

**B1 — 🔴 Penalized the learner for SUMMIT's own failure (P5, scored 35/100).** The Scorer's own
text admits the Prober never isolated a truly-unsolvable maze, so the no-solution principle "went
only lightly tested" — yet it still scored it a 35 gap against the *learner*. That's Summit's failure
to probe it, not the learner's failure to know it. The Scorer must not score a principle the probe
didn't actually test (or must down-weight / mark "unprobed", not "gap").

**B2 — Recall gaps shouldn't be scored as big gaps in Probe (P7 60/100, P5).** "Couldn't recall the
exact error-message pattern" is a recall gap, trivially fixed by re-referencing the doc — especially
for instruction-type material. Probe should treat recall gaps as low-stakes, distinct from
conceptual gaps.

**B3 — The 0–100 scale is confusing + discouraging.** Low numbers (35, 60) read as failure and
discourage the learner; will also confuse professors. Taylor's leanings: **maybe don't show the
learner the numeric score at all**; and **raise with Scott** whether to move to a scale that matches
current educational expectations so it's clearer.

---

## C. Report card UX redesign (Taylor's lane) — the zoomed-out card is way too overwhelming

Target design:
- **All possible concepts, color-coded:** did well → **green**; gap → **red/yellow**.
- **Click a concept →** (1) one line, **neutral tone**, on where the learner is at (not a verdict);
  (2) one line on **what they didn't surface** (so a quick clear-up is all that's needed if it's
  small); (3) **how Summit would close it** vs. (4) **how they could close it on their own**.
- **Unprobed concepts listed beneath** the probed ones.
- **Bottom:** a quick bullet — Summit-closes-the-gap vs. close-it-yourself.
- **Possibly hide the raw score** from the user (see B3).

---

## D. Creation / transition UX (Taylor's lane)

**D1 — Gap-Finder scan-count default → the Decomposer's recommendation.** The "how many areas should
it scan" stepper (shipped 2026-07-27, `probe_config.gapfinder_target_areas`) should **default to what
the Decomposer recommends** for this material, not a hardcoded number. Direct follow-up to the just-
shipped feature.

**D2 — The post-probe "design with Summit / fill out a form" screen is confusing; reframe it as a
continuation.** After the probe finishes, clicking **Start the next session** lands the learner on the
design-intake intro (`index.html:623-643`, `#designIntakeIntro`) — currently titled *"Let's design
your course"* with a converse-vs-form choice and two buttons (*Design with Summit* [Recommended] /
*Fill out a form*). Presenting a method-fork right after the diagnostic reads as confusing.
**Taylor's specific direction (2026-07-28):** reframe it as *finishing setup*, not choosing a design
method —
> heading: **"Let's finish setting up your course"**, then explanatory copy that it will **ask a few
> more questions to make sure the course is tailored to exactly what they need.**

Open build question for later (do NOT decide yet): does the *Fill out a form* option stay (reframed)
or collapse into the conversational "few more questions" flow? Capture only — Taylor will instruct.

**D3 — Missing loading feedback on the map→scoring handoff.** After "putting together your map" it
took a beat to route to the scoring page with **no loading animation**; then the scoring page said
"writing up your results" for a **long** time. Needs a loading state on the route + honest progress
during the (slow, Opus) Scorer call.

---

## F. 🔴 Probe → design handoff (the big one — 2026-07-28 follow-up)

**F1 — The Architect proposed a curriculum and told the learner NO probe ran, right after a probe
ran.** Transcript: learner: *"did you see my gaps from Probe so you know what to focus on?"* →
Architect: *"No diagnostic probe ran before this session — so I don't have a gap map for you. I'm
sizing the session from the material's weight and your timeline alone."* The proposed plan was built
**blind to the gaps** — which defeats the entire point of probe-before-project.

**How it's *supposed* to work (verified in code):** the Architect DOES read the gaps —
`agent_master_architect.md:33` + `:92` fold `context.learner_diagnostic` into arc sizing, and
`curriculum-designer.js:366-385` populates it: when a probe ran before design, its findings live as a
**project-scoped learner memory**, pulled via `listProjectMemories({scope:'project'})` →
`firstSessionProbe.extractProbeFindings()`. The memory is written by the **onScored first-session
bridge** (`buildProbeScoringDeps().onScored`) — which **only fires for a probe bound to `projectId`**
(`if (!meta.projectId) return; // standalone probe → nothing to do`).
### 🔴 ROOT CAUSE FOUND 2026-07-28 (verified against prod DB + source) — a FIELD-NAME MISMATCH, not a race.

**The probe→Architect handoff has NEVER worked since it was built (2026-07-21). Silent, 100%
reproducible.**

- `db.listProjectMemories()` (db.js:2313-2320) returns rows mapped to **camelCase**: `{ id, projectId,
  sessionId, memoryText, consent, createdAt }`.
- `extractProbeFindings()` (first-session-probe.js:137) reads **snake_case**:
  `m.memory_text` → always `undefined` → every row maps to `''` → filter drops all → returns `null`.
- → `context.learner_diagnostic = null` → the Architect hits its documented fallback and says
  *"No diagnostic probe ran before this session… sizing from the material's weight and your timeline
  alone"* (`agent_master_architect.md:33`). Exactly what the learner saw.
- **Why tests never caught it:** `tests/unit/first-session-probe.test.js:228-247` feeds
  **snake_case fixtures** (`{ memory_text: … }`) — the test pins a contract the real caller never
  produces. Textbook wrong-contract test.

**Prod evidence (session `44489e32`, project Mazes `b85d094a`):** probe scored 17:18:36 → memory
`942338e0` written 17:18:37 with the correct `Probe diagnostic findings:` prefix → design session
started 17:43:14 → Architect answered 17:48:44 with the no-probe line. **25 minutes of margin**, all
four `user_id`s identical, memory present and well-formed. So timing/ownership/prefix are all ruled
OUT; only the field name is wrong.

**Fix:** one line — read `memoryText` (and accept `memory_text` for back-compat), plus fix the test
fixtures to the REAL `listProjectMemories` shape (the fixture is the actual defect enabler).

**Blast-radius note:** check every other consumer of `listProjectMemories` for the same camelCase/
snake_case confusion before shipping.

---

**(superseded) Earlier hypothesis — sharpened by a second observation (same session):** when Taylor started the actual teaching
session after approving, **A3 explicitly referenced the probe** (*"Last time you traced the solver
through a maze… you said if a path hits a dead end, the dots erase…"*). So the probe **was**
project-bound and the memory **was** written — the Architect simply didn't have it *at proposal time*.
The write/read markers match (`buildProbeMemoryText` writes `'Probe diagnostic findings:\n'`;
`extractProbeFindings` filters on that exact prefix — `first-session-probe.js:12,111`), so it is NOT
a marker mismatch. **Most likely cause: a TIMING RACE** — the Architect proposes the curriculum
*before the async Scorer finishes writing the probe memory* (the Scorer is a slow Opus call, 30–200s,
and `onScored` writes the memory only after it completes). The proposal is built blind; the memory
lands moments later, which is exactly why **A3 (a later turn) sees it but the Architect didn't**.
**Fix direction (do NOT build yet):** the design step must WAIT for the probe memory to land (gate the
Architect on scoring-complete), or re-propose/annotate once it arrives. **Status: 🔴 verify-then-fix
— Taylor.** Verify by pulling the project's memories + the probe session `projectId` + the relative
timestamps of the Scorer write vs. the Architect proposal.

**F2 — Intake (master_intake) does NOT receive the probe gaps — BY DESIGN, and Taylor wants it to.**
`curriculum-designer.js:369` explicitly scopes the diagnostic injection to the Architect only:
*"Architect-only — the Intake path (`includeSource=false`) is untouched."* And `agent_master_intake.md`
never references a probe/gap-map. So intake asks the learner questions with no knowledge of what the
probe already found. Taylor: *"We should make sure intake knows as well."* **Status: 🛠 ready-to-ship —
Taylor (inject the diagnostic into the intake context too) + ⏳ Scott** (how intake should USE it —
e.g. skip questions the probe already answered). Sibling to the A1 "double-asks scope" family.

**F3 — Curriculum/course takes a long time to build.** The Architect curriculum call (+ probe scoring)
blocks 30–200s (`buildDesignerDeps` comment). Combined with D3's missing loading feedback, the wait
feels broken. **Status: 🛠 Taylor** (perf + loading UX; possibly per-agent model choice / streaming).

---

## E. Scott-handoff framing note

When any of the pedagogy/scoring items go to Scott, make sure he understands: **this material is
essentially the instructions for a project.** The use case = a student confirming they understand a
complex assignment and knowing where to get help before they begin. That's the lens for A6/B1/B2 —
instruction-recall and un-probed principles should be handled very differently from conceptual
mastery.

---

## G. The TEACHING session (A3, maze project, session 1 of 1 — "principle 1 of 8") — 2026-07-28

Taylor approved the curriculum and ran the actual session. Mixed: several "this is actually really
cool" moments + a batch of pacing/UX/pedagogy issues. **Many overlap todo #195 (the Summit↔Fluency
lane divide, engineering COMPLETE 2026-07-28 but DORMANT until Scott's prompt passes)** — marked
[#195] below.

### G-pedagogy (Scott's lane)
- **Opening re-engagement question is weird.** "Has that been sitting with you at all, or did it
  mostly stay in the session?" → learner: "ugh idk" → A3: "Fair enough — long week?" → Taylor:
  "Like what? Just move on." Small-talk deflection on a flat answer is worse than moving on.
- **Mid-teach "what does the check look like" felt confusing after it had already been teaching** —
  the intake/teaching boundary blurred (see also G-ux gameplan-build timing).
- **Spec-vs-concept: if it's in the spec, TELL me — don't make me guess.** [#195 items 6+7]
  Exact usage string, error-message format, E/W/S/N direction order = spec lookups, not concepts.
  Quote: "if it is in the spec but not a concept, I don't want it to make me guess. If the spec told
  me, then Summit can just tell me." (It DID eventually just show the usage line — that move was
  right; it should be the default for this class of content.)
- **"Put the whole thing together again" costs too much time** — repeated full-reassembly asks
  ("Put the whole read function together cleanly now") after each piece was already produced. Wants:
  skip reassembly, or make it optional ("this is a good spot to write the function again, but…for
  sake of time").
- **Harsh tone moment:** learner offered `not > 4` as an alternative; A3 opened "No —" (correct
  content, harsh register). Related: probe's false-wrongness family.
- **Session-start "bet" framing felt unnecessary** ("Let's settle the bet from the start of the
  session") — the callback beat cost time at the end of an already-long session.
- **Transfer problem should include an actual code example** — the inherited file-system-searcher
  was prose-only; a code snippet would ground it.
- **Question clarity:** "what's the very first line of real logic at the bottom of the file?" — too
  unclear (answer was the `if __name__ == '__main__'` / entry-point idea).
- **Accept pseudocode more widely** — the `%2 == 0` exchange accepted concept-level answers without
  demanding exact Python; Taylor wants that acceptance in more places.
- **✅ KEEP (strong moments):**
  - TA-style walk-through "is actually kind of cool… like a TA" — but "has to be shorter and easier
    to dive into one specific thing. Like one specific tutorial out of a list of tutorials."
  - **Taught better code** — `enumerate`, `maze.append(list(line))`, `line.strip()` not-in-place:
    "super cool that it is teaching me this" / "teaching me a better way to write the code."
  - **The recursion-core elicitation built real understanding** (returns True/False, the
    backtrack-erase step): "This was really good to help me better understand."
  - Design question Taylor is genuinely unsure on: should sessions walk high-level steps confirming
    understanding, vs. making the learner write everything out? "Maybe having it like this is
    actually a really cool way to teach people to code." — for Scott.

### G-scoring / report (Scott + Taylor)
- **Scored 42 — felt way miscalibrated** ("I understood it way more than that. Maybe we really
  don't need a number.") Second scale complaint of the day (probe gave 35/60). [#195 item 3 shipped
  the prior-score input; the anchor/calibration behavior itself = Scott's workstream.]
- **Report redesign (session report):** first thing shown = analysis of the TRANSFER PROBLEM (where
  points were missed), then how it gets richer next session; "where this gets richer" blurbs →
  "strengthen your understanding of X"; hide the reasoning; drop the why-this-number explanation.
- **Scoring takes a really long time** (again — same as probe D3).
- **Last-session CTA wrong:** showed "next session" button on the final session — should be
  "project home."

### G-ux / mechanics (Taylor's lane)
- **Blinking cursor with no feedback for long stretches** — "I thought we had fixed this?"
  (regression-check the typing/thinking indicator).
- **"Building your gameplan… tailoring today's session" interstitial lands confusingly AFTER
  teaching started.** Taylor's copy direction: **"Hang tight while we personalize the rest of your
  session"** — framing: intake = get their starting stance so the rest gets tailored.
- **30-min ask not honored** — timeline input didn't constrain the session; 8 principles read as
  LONG. (Sibling: `project_summit_session_length_and_progress_bar` memory — planned, never built.)
- **Learner pacing controls: skip principles / speed up.** "I should be able to skip some
  principles or speed up the session."
- **Code-block editor: Tab should indent inside the block; should feel like a real IDE.**
- **No way to abort a too-early send on the transfer problem** ("there should be a way to stop if I
  accidentally sent the answer too early").
- **Course-map disconnect [#195 — the whole point of the divide]:** the course map already marks
  the right things as Fluency, "so why did it make me hunt for those things rather than giving me
  them in both probe and the session?" → because gap_classes / fluency_gaps / input-mark are all
  DORMANT until Scott's prompt passes land. This is the flip that resolves it.

---

## Raw transcript evidence (learner turns interleaved; Prober turns quoted)

**The "made me sound wrong" sequence (A3):**
```
Prober: What's at (2,3)?
Learner: empty space, it can go down
Prober: Take a close look at row 2 of the maze: ### #  What's actually at (2,3)?
Learner: nothing
Prober: Count the characters carefully. Row 2 is ### # — five characters, (2,0)–(2,4). What's at (2,3)?
Learner: literally blank. 0 wall 1 wall 2 wall 3 blank 4 wall
Prober: Okay — so (2,3) is a space. The solver moves south to (2,3) and marks it...
Learner (aside): it should have moved on from this concept a long time ago, it's a clear pattern
Prober: Take another look at row 2: ### #  The # are walls. Which columns are walls, which are open?
Learner: well ok
```
(The learner was correct from the first answer; every follow-up read as a correction.)

**Redundant re-ask (A4):**
```
Prober: Okay — so that route exists. Now, when the solver reaches E at (3,1) — what does the program output...
Learner: the program stops looping and the maze is finished
Prober: What does "finished" look like — what gets printed to the screen?
```

**Good TA scaffolding to KEEP (A7) — 2×4→3×5 rounding:**
```
Learner: I can't remember what it prints. It won't generate it
Prober: Actually — before the error fires, does 2×4 get rounded first? What would 2×4 round to under the odd-dimension rule?
Learner: 3 x 5
Prober: And 3×5 is the minimum valid size — so what does the program do with 3×5?
Learner: generate it
Prober: So 2×4 rounds up to 3×5, which is valid, and the program generates it. Got it.
```

**Scorer blaming learner for Summit's miss (B1) — P5, 35/100:**
> "...the solver in the original maze does find this path, so the no-solution case wasn't actually
> triggered here. The probe didn't isolate a truly unsolvable maze for you, so this principle went
> only lightly tested."  ← scored 35 anyway.

**Recall-gap over-scored (B2) — P7, 60/100:**
> "You couldn't recall the exact error message pattern. This is a recall gap, not a conceptual one."
> ← still a 60.
