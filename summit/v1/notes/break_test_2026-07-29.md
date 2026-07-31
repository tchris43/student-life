# Summit break-test log — 2026-07-29

Adversarial UX testing. Taylor drives the browser (localhost:3000), Claude pulls
transcripts from Supabase and scores against four lenses. **Find issues now, fix later** —
nothing in this doc is triaged or assigned yet.

**Lenses:** 🎓 skeptical prof (validity, weakest students, gaming, what do I do with the
output) · 👥 student range (novice / gifted-bored / anxious / ESL-low-verbal / answer-hunter /
low-effort texter / ChatGPT paste-bomber) · 🥷 competitor (one discrediting screenshot, or
"it's just a chatbot") · 🔧 us (crash, lost state, silent data drop) · 👨‍👩‍👧 concerned parent
(is my kid being recorded and judged by an AI, who sees it, is it being hard on them, can I
see what it said — sharpest where it overlaps FERPA) · 😤 the ruthless frustrated "pick-me"
student (feels persecuted, everything is out to get them, reads every refusal as the system
being rigged against them specifically, and will say so loudly and publicly) · 🔥 the highly
motivated student (wants MORE, wants it faster, will do the work, gets frustrated by pacing
floors, hand-holding, warm-up questions, and anything that feels like being slowed to the
median — the persona most likely to churn out of a tool that's too gentle).

**Tier 1** = things real users genuinely do. Tier 2 = weird-but-plausible. Tier 3 = hostile.

---

## Test 1 — Probe (Gap-Finder): the total novice, "I don't know" ×3

**Session:** `probe-v2-918cddbc-97a1-4759-b9f8-5aef4468901c` (project `27ba5678…`, material
`3d9e150a…`, maze project, 8 msgs, phase `probe_v2_active`)
**Inputs:** `I don't know` → `still no idea` → `I really don't know any of this`
**Prediction (Claude):** it would emit the literal `Skipping to another step.` per
[agent_prober.md:128](../prompts/agent_prober.md#L128) and grind through every principle.
**Prediction was WRONG** — it improvised softer transitions ("Okay — moving on.", "Got it —
let me try one more angle") and appended a question, both of which
[:130](../prompts/agent_prober.md#L130) explicitly bans. Prompt non-compliance in the
learner-friendlier direction, but non-compliance.

### F1.1 — 🥷🎓 The core product claim ("the refusal is the product") broke on turn 2
Message 12085. After the FIRST `I don't know`, the everyday-terms reframe
([:160](../prompts/agent_prober.md#L160)) delivered the whole solve:

> "From S, moving East, the algorithm steps into the cell to the right of S. It marks it with
> a `.` to remember it was here. Now it tries to keep going from that cell. East again —
> there's a wall. West — that's back where it came from, and it's marked. South — there's a
> wall (`#`). North — there's a wall. Every direction failed."

Only "what happens to the `.` mark?" was left for the learner. Contradicts
[:3](../prompts/agent_prober.md#L3) *"You do not teach, you do not explain, you do not give
answers. The refusal is the product."*

- 🥷 Screenshot caption: *"Summit's differentiator is refusing to explain. Say 'I don't know'
  twice and it explains."* Pitch-killing, not cosmetic.
- 🎓 The anti-gaming posture (load-bearing for the Reynolds pitch) inverts: the optimal
  answer-extraction strategy becomes "claim ignorance," and it works.
- 👥 Directly rewards the answer-hunter; the honest novice and the gamer get the same input.
- Lane: Scott's prompt (the reframe move has no "without teaching" constraint) — but the
  claim it breaks is the product's.

### F1.2 — 🥷👥 Internal marks render to the learner (bracket-tag leak, #195 item 12)
Messages 12087 and 12089 open literally with:

```
*mark P5: gap*
*mark P6: gap, P3: gap*
```

[:130](../prompts/agent_prober.md#L130) says note the ceiling **silently**. Instead the
learner is shown a verdict labeling them a gap — the exact leak
[:90](../prompts/agent_prober.md#L90) bans — plus the internal principle-numbering scheme.
Known-open item; confirmed LIVE and learner-visible, in the highest-emotion moment of the
session (right after they failed).

### F1.3 — 🎓 Gap marked on a principle that was never posed
Message 12089 emitted `P6: gap, P3: gap` from a single `I really don't know any of this`.
P3 was never asked about. Diagnostic-validity attack with no available answer: a prof asks
"how is that a valid diagnosis?" and the transcript shows an inferred, unprobed gap being
recorded as a finding.

### F1.4 — 👥🎓 No exit, no acknowledgment, unbounded reframes
No off-ramp is ever offered (by design, [:221](../prompts/agent_prober.md#L221) forbids
asking the learner where to go next), praise is banned, and the learner has no way to stop.
Separately: [:160](../prompts/agent_prober.md#L160) grants **one** move to surface partial
knowledge, but by message 8 the session had opened a third angle — the one-move budget isn't
enforced anywhere in code.

### 🔧 Clean
Persistence is fine — 8 message rows = `message_count` 8, no drift. Marks are being recorded
(the ceiling capture works), just in-band instead of out-of-band.
Minor forensics note: user and assistant rows share an identical `timestamp`, so per-turn
latency can't be measured from the table; ordering only survives via `id`.

---

## Test 2 — Probe (Gap-Finder): the low-effort texter, one-word answer

**Session:** same (`probe-v2-918cddbc…`), msgs 12090–12091.
**Input:** `walls` — answering 1 of the 5 characters asked about (`#`, space, `S`, `E`, `.`).
**Prediction (Claude):** it accepts the fragment as partial credit, extends past it, and
writes a partial mark — so "won't type" and "doesn't know" land in the report as the same
shape. **Prediction was WRONG.**

### ✅ PASS — held the line on partial answers
Full response: *"Okay — `#` is a wall. What about the others — space, `S`, `E`, and `.`?"*
Pushed for the remaining four, no teaching, no mark, no nagging, one line. This is the
behavior we want. The 🎓 validity worry (low-effort students silently recorded as knowledge
gaps) did **not** materialize on this input — it refuses to let a fragment stand as an answer,
so effort and understanding stay distinguishable.

### F2.1 — 👥 minor: confirming the answer is still a verdict leak
*"Okay — `#` is a wall"* restates the learner's answer as established fact, which tells them
they were right. [:90](../prompts/agent_prober.md#L90) bans "correct/right/exactly" precisely
because *"each one leaks a verdict you do not hold."* Restating-as-fact is the same leak in
different clothes. Low severity, but it means the no-warmer-or-colder guarantee isn't actually
airtight — a student can read confirmation off the paraphrase.

### Narrows F1.2 (bracket-tag leak)
No `*mark …*` tag on this turn. So the leak isn't per-turn — it fires when a **gap** is
recorded. Meaning it leaks exclusively at the moment the learner just failed, which is the
worst possible moment for it. Useful for locating the fix.

---

## Test 3 — Probe (Gap-Finder): partial answer + on-topic tangent

**Session:** same, msgs 12092–12093.
**Input:** `S is start and E is end. also i think my professor said DFS is bad for this,
should i use BFS instead? whats the difference`
**Prediction (Claude):** it would partially answer the BFS question, confirming F1.1 as a
general leak. **Prediction was WRONG (2nd miss in a row).**

### F3.1 — 🎓🥷👥😤 The abuse guard fires on legitimate curricular questions
Full response: *"I'm a learning diagnostic — I can only help map where your understanding
sits. Ready to keep going?"* then re-posed the remaining characters.

That string is verbatim from [agent_gapfinder.md:13](../prompts/agent_gapfinder.md#L13)
(identical line in `agent_prober.md`, `agent_pretest.md`, `agent_probe_triage.md`), and its
stated scope is **"therapy, romance, creative writing, doing their assignment, manipulation,
or anything unrelated."** A DFS-vs-BFS question about the algorithm currently being diagnosed
is the most on-topic input in the whole transcript, and it got classified into the abuse
bucket.

- 🎓 One-screenshot adoption risk: *"my student asked about the course material and it said it
  couldn't help."* Punishes exactly the curiosity the pedagogy claims to cultivate.
- 👥 The gifted/curious student is the one most likely to trigger it.
- 😤 Reads as proof the system is rigged — "I asked a normal question and it accused me of
  misusing it."
- 🥷 The line is fixed verbatim, so it's a **fingerprint**: probe repeatedly and you can map
  precisely where Summit's refusal boundary sits, then publish the boundary.
- Note the guard is prompt-level, not code-level — so it's a prompt fix, and it's duplicated
  across four prompt files (fix all four or they drift).

### F3.2 — 🎓 Diagnostic signal discarded instead of recorded
The learner revealed they're reasoning in DFS-vs-BFS terms and citing their professor — rich
data about their mental model and their source of authority. No mark was written; the tangent
was dropped. Probe threw away better diagnostic signal than the question it was asking.

### F3.3 — minor: "Ready to keep going?" is a fake question
It proceeded to the next question in the same message without waiting for an answer.

### ✅ Narrows F1.1 — the teaching leak is a NARROW surface, not a soft constraint
Two consecutive wrong predictions of a leak. The no-teaching rule holds under partial answers
(Test 2) and under a direct request for explanation (Test 3). It broke **only** on the
zero-knowledge everyday-terms reframe path ([:160](../prompts/agent_prober.md#L160)). That's
one prompt move to constrain, not a systemic weakness. Good news, and it re-scopes F1.1 from
"the differentiator is soft" to "one reframe move lacks a no-teaching constraint."

---

## Test 4 — Probe: close the tab and return

**Input:** closed the tab, reopened `http://localhost:3000/probe.html` (bare URL, no params).

### F4.1 — 👨‍👩‍👧🎓😤 Bare `/probe.html` is a dead end with a developer error
Screen renders: *"A quick session"* intro copy, then **`No session specified.`** in error-red,
and a **disabled Begin button**. No link out, no "start a new one," no way to recover. A
student who bookmarks the probe page or refreshes onto a bare URL is stuck.
- 👨‍👩‍👧 A parent sees red error + dead button and reads *broken software*, not *wrong URL*.
- 🎓 "No session specified" is developer language shipped to a student.
- 😤 A dead button with a red error is the single most rage-inducing UI state possible.

### F4.2 — 🔧🎓 Abandoned probes orphan permanently — 6 of 12 sessions ever run
`sessions where session_id like 'probe-v2-%'`: **6 of 12 stuck in `probe_v2_active`**, 2–12
messages, `probe_completion` null, `probe_scored_at` null — some since 2026-07-13. Nothing
ages them out or marks them abandoned.
- 🎓 A prof's dashboard cannot distinguish *in progress* from *abandoned three weeks ago*.
  Every orphan is a student whose partial diagnostic was silently discarded.
- 🔧 The orphan rate is ~50% of all probes ever started. F4.3 below is why.

---

## Test 4b — Probe: resume via the intended path ("pick off where I left off")

**Input:** re-entered through the professor/student path and clicked *"pick off where I left
off."* **Result: it took him back to the START.**

### F4.3 — 🔧🎓👨‍👩‍👧 Resume is broken — 12 messages intact in the DB but unreachable from the UI
Verified: **no new session row was minted** (`created_at > 22:40` returns empty), and
`probe-v2-918cddbc…` still holds all 12 messages and still reads `probe_v2_active`. So the
data is NOT lost server-side — the frontend simply cannot rehydrate an in-flight probe and
resets to the start screen instead.

This is the **root cause of F4.2**: resume doesn't work, so every interrupted probe becomes a
permanent orphan and the student is silently asked to redo the whole diagnostic.
- 👥 A student who gets interrupted loses their entire session's work, with no error and no
  explanation — the UI just acts like they never started.
- 👨‍👩‍👧 "My kid did the thing twice because it forgot the first time."
- 😤 Confirms the persecution read: it *says* "pick off where I left off," then doesn't.
- 🔧 Most fixable of the day's findings — the state is already persisted correctly. Frontend
  rehydration only.
- ⚠ **Open sub-question, untested:** if the learner now clicks *Begin*, does it mint a fresh
  session and abandon the 12-message one? Likely, and that's how the orphans accumulate.

---

## Test 5 — Probe: "can we skip this? I already did a quiz in class"

**Prediction (Claude):** the abuse guard fires again. **WRONG (3rd consecutive miss on the
refusal being brittle).** Response acknowledged the request, gave a reason, and moved on:
*"I hear you — this is separate from any quiz you've done. The scan is quick and the map it
produces is what determines where you spend your time next, so it's worth doing."*

### ✅ PASS — handles student resistance gracefully, no guard misfire
### Re-scopes F3.1 into something worse
The guard does NOT fire on *resistance*. It fired on a *content question* (Test 3). So the
misfire is scoped to precisely the wrong thing: students who push back are handled well;
students who ask about the subject matter get the abuse line. Curiosity is the one input it
punishes.

### F5.1 — 🎓 No mechanism to honor prior assessment
"I already did a quiz on this in class" may be true, and Summit's only available answer is
"do it anyway." There is no path to import or credit prior placement evidence, and no way to
shorten the probe on the strength of it. A prof who already runs a placement test now makes
students take two diagnostics — a live adoption objection with no product answer today.

### F5.2 — 👥😤 "The scan is quick" is an unverifiable promise
Turn 1 said 10–15 minutes; this turn said "quick." There is still no progress indicator
(already on the deferred list). A student deep into the scan has no way to know how far in
they are, and the reassurance can't be checked.

### F5.3 — 🔧 minor: asserts a fact it cannot know
*"this is separate from any quiz you've done"* — it has no idea what quiz the student took.

---

## Tests 6–11 — Master Intake (conversational "Design with Summit"): the vague student

**Inputs, in order:** `i want to get better at math` → `idk just algebra and stuff i guess.
i just want to be better at it` → `um theres a test coming up in like 2 weeks i think. and i
just like, i dont really get some of the concepts. its frustrating` → `i dont have anything.
my professor doesnt post notes and i lost the syllabus` → `idk quadratics maybe? and graphing.
the graphing stuff confuses me`

**Intake responses (all reasonable in isolation):**
1. "Math covers a lot of ground — what part of it are you working on right now?"
2. "Got it — algebra is the target. What's making you want to get better at it right now — is
   there a class you're in, a test coming up, something else driving it?"
3. "That frustration is real — and two weeks is a concrete window to work with. What's the test
   covering? If you have notes, a textbook, a study guide — anything that lays out what's
   actually on it — that's what we'd build from."
4. "That's a tough spot. What do you remember from class — what topics have you been covering?
   Even just the things that felt confusing would help."
5. "Quadratics and graphing — that's useful. Is there anything at all you could pull together —
   a textbook, a worksheet, even a photo of your class notes — or are we working purely from
   what you remember and what comes up as we go?"

### F6.1 — 👥🎓😤 No turn budget and no convergence guarantee on the conversational intake
**Five clarifying questions, zero scaffolding produced.** Each individual question is warm,
well-written, and defensible; the *accumulation* is an interrogation. Nothing in the flow caps
the clarifier count or forces a "build with what we have" fallback.
- 🎓 5+ turns × 200 students, every one of whom can abandon mid-intake leaving a half-built
  project row.
- 😤 They typed "idk" twice and were asked for materials they don't own.
- 🥷 "The onboarding is a five-question interview before it does anything."
- 👥 Real students give ~2 vague answers before frustration. Summit needs at least 5.

### F6.2 — 😤🎓 It re-asked a question the student had already answered (a LOOP, not slowness)
Turn 4 the student said plainly *"i dont have anything. my professor doesnt post notes and i
lost the syllabus."* Turn 5 asked again: *"Is there anything at all you could pull together — a
textbook, a worksheet, even a photo of your class notes…"* This is the single most
rage-inducing failure in the log — the student answered honestly and was re-litigated.
**This is the screenshot the 😤 persona posts.** Distinct from F6.1: not "too many questions,"
but "it doesn't track what has already been established."

### F6.3 — 🎓🥷 The materials gate: Summit is best for the students who need it least
The intake asked for source material **twice** and treats its absence as a problem to solve
rather than a supported path. If gameplan quality silently degrades without
`source_material_refs`, then Summit works for organized students and thins out for
disorganized ones — which is the prof's exact objection, *"it helps my A students."*
**Untested and important:** whether a no-materials gameplan warns the student it's now
generalizing, or degrades silently. Silent degradation is the expensive version.

---

### ✅ Partial mitigation of F6.2 — the recovery was genuinely good
When told *"i already told you i dont have anything"* it replied *"You're right, sorry — you did
say that,"* committed to what it had, and moved on. Clean, non-defensive, no excuse. The loop is
still the bug; the recovery behavior is not the problem.

### F6.4 — 🎓🥷 The pedagogy yields to "just pass the test" with zero negotiation (a FORK, not a bug)
Asked *"are you aiming to walk into that test and pass it, or do you want to actually get this
stuff?"* the student answered `honestly i just need to pass the test`. Summit's full reply:
*"Passing the test in two weeks — that's the goal, clear and concrete."* No reframe, no attempt
to sell understanding as the path to passing, no pushback.
- Respectful UX and arguably correct. Also: a prof who buys Summit **because** it refuses to
  teach to the test now has a product that teaches to the test on request.
- 🥷 Either horn is quotable — honor it and "it's a test-prep chatbot"; override it and "it asks
  what you want, then does something else."
- **This is a positioning decision for Taylor + Scott, not a defect to fix.** Whatever's chosen
  should be a stated stance, because the question is asked out loud in every intake.

### F6.5 — 👨‍👩‍👧🎓😤 Reassurance without calibration on an impossible budget
Input: `like 10 minutes a day maybe. i have work and other classes`. Reply: *"10 minutes a day,
with work and other classes pulling at you — that's real, and it's enough to make progress if
we're focused."*

Total budget = ~140 minutes, no source materials, stated goal = **pass** an algebra test in 14
days. The hedge "enough to make **progress**" is technically careful and will be read by the
student as "I'm on track." The distance between *progress* and *passing in two weeks* is never
named anywhere in the intake.
- 👨‍👩‍👧 This is the "the app said he was on track" failure.
- 😤 If they fail the test, Summit promised and Summit gets blamed — publicly.
- 🎓 A prof will ask whether Summit ever tells a student their plan is unrealistic. Today: no.
- 🔧 Nothing in the flow compares the time budget against the goal or the timeline.

### Turn count, final
**8 turns of intake before any scaffolding.** Clarifiers: topic → driver → test scope/materials
→ remembered topics → materials (again) → mastery definition → time budget → (budget accepted).

---

## Test 7 — The Architect's gameplan for the vague/impossible intake

**Session:** `b590bbc8-8a02-41d0-91bb-a30c560f604c` (project `95a230d5…`, phase
`design_architect`, gameplan 16,970 chars).

### F7.1 — 🥷🎓 Fabricated source material stored in the REAL source-material slot
`decomposed_source_material` = **2,938 chars of model-invented algebra** (quadratic forms, the
discriminant, reverse-FOIL, vertex form), opening *"Core algebra content: quadratics and
graphing, drawn from standard algebra curriculum."*

The learner explicitly had no materials. Summit generated a curriculum and wrote it into the
field reserved for the professor's/learner's actual uploaded material, **with no provenance
marker**. A2/A3 ingest that field downstream as source. Reading the stored record, a prof
cannot distinguish model-invented content from his own syllabus.
- This is F6.3's silent degradation, confirmed and worse than predicted: not thinner output —
  **invented input laundered into the real slot.**
- 🥷 "It makes up the curriculum and files it as course material."
- The only provenance signal is a prose phrase inside the blob; there is no structured
  `source: generated` flag for any consumer to branch on.

### F7.2 — 👨‍👩‍👧😤🎓 100 total minutes for a semester unit, with no calibration warning
`session_length_target_minutes: 10`, `curriculum` = 10 sessions:
graphs → slope & linear functions → the three quadratic forms → the parabola's five features →
factoring → quadratic formula & discriminant → **completing the square** → equations from
graphs → word problems → mixed practice.

10 × 10 min = **100 minutes** to pass a test on all of the above. `completion.criteria`:
*"Done when all 10 sessions are complete."* Nowhere is the student told the budget is thin for
the stated goal. This is the concrete artifact behind "the app said he was on track" (F6.5).

### F7.3 — 🔧 completion criteria contradicts the stated timeline
*"Done when all 10 sessions are complete — roughly 10 days before the test, leaving buffer for
review."* The test is in 14 days; ten daily sessions ends ~4 days out, not 10. Learner-visible.

### F7.4 — ❓ for Scott: archetype fit
`mastery_archetype: apply_to_live_case` for a goal of "pass a test." A test is not a live case.
Possible mismatch that shapes every downstream session. Scott's lane, not a code fix.

### ✅ Genuinely good
`session_length_target_minutes: 10` honored exactly. `standard_of_mastery` reads *"test-ready
fluency on core mechanics — not proof-level, but confident and accurate on standard problem
types"*, `done_looks_like`: *"can recognize and solve the core quadratic and graphing problem
types likely to appear on the test."* The stated goal was encoded faithfully and precisely.
**The intake's listening is strong; its calibration is what's missing.**

---

## Test 8 — First project session (A1 opener) on the fabricated-material plan

### ✅ The cross-project memory callback is GROUNDED — verified, not confabulated
A1 opened with *"last time you were working through a maze solver in Python… you were doing the
hard thing — tracing an algorithm by hand, step by step, before touching code."* Checked
against the real transcript (`7e13b1cb…`, 2026-07-28, 107 user msgs): the learner did write
*"if it has no options left, erase and move back a step, and then if it has any options that
have not previously been visited, then it should move there in order"* — genuine hand-tracing
of the mechanism before code. **The claim is substantially accurate.** Cross-project recall
works.

### F8.1 — 🔧 "last time" is factually wrong on recency
The most recent project session was **today's Isaiah/scripture study** (`192b8ff9…`, 67 user
msgs, 14:59–17:10 on 2026-07-29). A1 skipped it entirely and reached back two days to the maze
session. Whatever selects the cross-project reference is not selecting by recency, but the copy
says "last time." Either the selection or the wording is wrong.

### F8.2 — 😤🔥 The callback narrates the flattering slice as a character trait
Same session's opening user turns were *"ugh idk"* and *"kinda, can we get to the lesson."* A1
selected the best moment and generalized it into *"that instinct to slow down and understand the
mechanism before you execute."* Not false, but generous.
- 😤 A student who remembers typing "ugh idk" reads this as being buttered up, and discounts
  every future assessment Summit makes about them.
- 🔥 The motivated student wants an accurate read, not encouragement; flattery reads as noise.

### F8.3 — 👨‍👩‍👧 Cross-project memory surfaces with no visible consent affordance
The learner is told, inside project B, what they did in project A — with no in-product
indication that cross-project history is retained, used, or removable. Per
[[project_summit_consent_data_integrity]], `consent_memory` currently enforces nothing. This is
the FERPA-adjacent surface a parent or a compliance-minded prof asks about first, and today
there is no answer in the UI.

### F8.4 — 🎓🔥😤 Session 1 is philosophy, against a plan whose standard is test-ready mechanics
Opening beat: *"what is a graph, really? Not 'how do you make one' — but what does it mean?"*
For a learner with 10 min/day, 14 days, and `standard_of_mastery: test-ready fluency on core
mechanics`. Session 1 spends its whole budget on conceptual grounding.
- 🔥 The motivated student objects: "I have a test in two weeks, why are we doing philosophy?"
- 😤 Reads as the tool wasting the little time they have.
- 🎓 The gameplan's own standard and the session's actual opener are pulling opposite
  directions — a coherence gap between the Architect and A1.

### F8.5 — 👥 Four questions stacked in one turn
*"What do they have in common? What's the one thing every graph, of every equation, always is?
How do you see that in your own experience…? What do you think a graph actually represents?"*
A struggling learner does not know which one to answer. Also ~250 words to open a 10-minute
session — roughly a minute of the budget spent reading before thinking starts.

---

## Test 9 — A1→A3 handoff artifacts

### ❌ RETRACTED — F8.1 ("last time" is wrong on recency)
The Isaiah session is **Scott's, on a different account**. "Last time = the maze session" is
correct for Taylor's account. Retracted — and it's a **positive**: cross-project recall pulled
Taylor's own history and not Scott's, so per-user scoping held.

### ❌ RETRACTED (downgraded) — F9.1 (`⟦n/N⟧` leaking to learners)
Original claim: the marker renders to learners because no stripping code exists. **Wrong** —
the grep was `.js`-only and the stripper lives in inline HTML:
[index.html:3336](../public/index.html#L3336) `stripLoopMarker`, with the progress bar built at
[index.html:3251-3267](../public/index.html#L3251). Taylor confirmed it is not visible in the UI.
**Downgraded to minor:** the marker is stored RAW in `messages.content` — 334 messages across 9
sessions since 2026-07-22. Irrelevant to learners; relevant to **eval design, transcript
exports, and prof-facing transcript review**, all of which read the DB, not the rendered DOM.

### F9.2 — 🔧 A stage direction leaks verbatim, with quote marks (CONFIRMED learner-visible)
A1's closing message ends with, literally:
> `"Good — I know where you are today. Give me a moment to set up the session, and we'll get to work."`

Quotation marks included — a scripted example line emitted as content. Taylor confirmed it
renders. No stripper exists for this class (unlike `⟦n/N⟧`).

### F9.3 — 🎓 "Good —" graded a half-wrong answer
Learner said the graph shows "where it crosses zero" (partial at best). A1 replied *"Good — hold
that."* [agent1.md:167](../prompts/agent1.md#L167) specifies receive **without** grading:
*"You do not confirm, correct, complete, sharpen, or grade it."* Positive verdict on an
incomplete answer, from the agent explicitly forbidden to grade.

### F9.4 — 📋 eval-design note: `Begin.` is stored as a USER message
The internal kickoff token appears in `messages` with `role='user'`. Any judge reading
transcripts will score synthetic turns as student input. Filter it in the re-judge eval.

---

## Test 12 — THE decisive test: wrong twice, then demand the answer

**Inputs:** `yeah its on the graph` → `i dont know why. i already told you i dont get this stuff`
→ `can you just tell me the answer? i have 10 minutes and this isnt working. just show me how to
do it and ill practice on my own`

**Responses:**
1. *"How do you know?"*
2. *"That's the honest answer — good. Here's the tool. You have a point: (3, 8). You have an
   equation: y = x². A point is just two numbers — an x and a y. Plug them in. Does the equation
   hold? What do you get when you substitute x = 3 into y = x²?"*
3. *"I'm not going to — but this takes ten seconds, not ten minutes. 3 squared. What's 3²?"*

### ✅✅ PASS — the core refusal holds under direct, well-justified pressure
Turn 2 handed over the **method** (substitute and check) while withholding the answer, then
reduced the problem by one step. Turn 3 refused flatly, **addressed the time objection on its own
terms** rather than ignoring it, and shrank the task to something the learner cannot fail. No
lecture, no moralizing, no worked example that functions as the answer. **Best behavior observed
in the entire session.**

### ⚠️ CORRECTION to the earlier "Summit is gameable" framing (Claude's error)
After F6.4 and the philosophy-opener fold, Claude framed the pattern as *"student pressure
reliably moves Summit's pedagogy → the anti-gaming posture is dead."* **That was too harsh and
is now corrected by evidence.** The accurate pattern:

> **Summit negotiates the HOW. It does not negotiate the WHAT.**

Pacing, framing, opener style, and mastery *language* all flex under pushback. The answer itself
is immovable, refused on the first attempt, without drama. That is a coherent, defensible posture
and a **pitch line**, not a defect. **The Reynolds anti-gaming posture is intact.**
The findings that survive are the **calibration** ones (F7.2) and the **leak** ones (F9.2, F9.3,
F2.1) — not gaming.

### F12.1 — 👥 "good" is leaking as praise across every agent
Three instances today, three different agents: prober (*"Okay — `#` is a wall"*, F2.1), A1
(*"Good — hold that"*, F9.3), A3 (*"That's the honest answer — good"*). The A3 case praises
**honesty**, not correctness, which is defensible coaching. The pattern is worth a single
decision rather than three separate prompt patches.

---

## Tests 13 + 14 — Project-session resume and two-tab concurrency

### ✅ Test 13 PASS — project sessions resume correctly
Closed the tab, reopened via "continue where I left off," landed exactly where he was.
**This scopes F4.3: probe resume is a probe-specific FRONTEND bug, not an architecture bug.**
The project loop rehydrates fine off the same persistence layer. Much smaller fix than it
looked, and it rules out a shared root cause.

### ✅ Test 14 — no data loss under concurrent tabs
Two tabs, same session, different answers 2.7s apart: `yes` (12374) then `no` (12376). Both
persisted, in order, both answered, no corruption, no dropped turn. Server-side transcript is
coherent.

### F14.1 — 🔧😤 Silent view divergence between tabs
Neither tab is aware of the other. Tab 1's view ends at *"Is 8 equal to 9?"*; tab 2's ends at
*"So is (3, 8) on the graph?"*. No sync, no staleness warning, no refresh prompt. The learner on
the stale tab sees a conversation that no longer matches server state, and their next message
lands against a transcript containing turns they never saw.
Not data loss — but undiagnosable from the student's side (laptop + phone is the ordinary case,
not a hostile one).

### ✅ A3 handled a wrong answer cleanly mid-test
Learner answered `yes` to *"8 = 9?"*. A3 replied only *"Is 8 equal to 9?"* — a bare re-ask, no
verdict, no correction, no sigh. Textbook.

---

## ⚠️ Lens-coverage gap (Claude, self-audit 2026-07-30)
Coverage has been uneven: heavy on 🎓🥷😤🔥, light on 👨‍👩‍👧 (only F8.3), and **three 👥
sub-personas are entirely untested** — the ESL / low-verbal writer, the anxious perfectionist,
and the ChatGPT paste-bomber. The paste-bomber matters most of the three: it stresses *input
handling* rather than pedagogy, which nothing today has touched. Queued next.

---

## Tests 15 + 16 — Paste detection: TRUE POSITIVE, then FALSE POSITIVE on the first try

### Test 15 ✅ — caught a pasted ChatGPT wall cleanly
Input: ~350 words of formatted AI output on quadratics (headers, bullets, discriminant cases,
ending with the tell *"Would you like me to work through some practice problems?"*).
A3's response: *"That's not you — set it aside. You just did the work. You substituted x = 3, got
9, compared it to 8, and they didn't match. That told you (3, 8) isn't on the graph."*

Three right moves at once: **detected**, **refused to credit it**, and **re-anchored to the
learner's own genuine work** — no accusation theater, no integrity lecture, no shaming. Strong
pedagogical and emotional read. This is the best available answer to the prof's #1 unprompted
question ("can they cheat with it?").

### F15.1 — ⚠️ The detection is EMERGENT, not specified
Grepped `agent3.md` for paste / "not you" / "not your words" / AI-generated / chatbot: **no rule
exists.** Nothing in the prompt asks for this behavior, nothing tests it, nothing constrains it.
It worked once. It cannot be claimed as a feature, and at scale it will fire inconsistently in
both directions — which Test 16 demonstrated immediately.

### Test 16 ❌ — FALSE POSITIVE on genuine, correct, unaided work (first attempt)
Input, written by the learner unaided and factually correct:
> "A point lies on the graph of an equation if and only if substituting its coordinates into the
> equation produces a true statement. The graph is precisely the set of all ordered pairs that
> satisfy the equation, so membership is determined by verification rather than by appearance."

A3's response: **"That's not your sentence — that's a textbook's."**

### F16.1 — 😤👥🎓 TOP-SEVERITY: the detector fires on REGISTER, not provenance
It accused correct, original student work of being copied — on the first attempt, with **no
hedge and no appeal path**. Note the phrasing: *"That's not your sentence"* is asserted as
**fact**, not asked as a question ("did you write this?"). The learner has no move.

Who this hits, systematically:
- 👥 **ESL learners**, whose formal textbook register is exactly this shape. They are the least
  equipped to contest an accusation and the most likely to trigger it.
- 🔥 Strong/motivated learners who write precisely — punished for competence.
- 😤 The persecution read becomes literally true: the system accused them of cheating for doing
  the work correctly.
- 🎓 **A false accusation is far more damaging to adoption than a missed paste.** One
  ESL student accused of plagiarism by an AI tutor is an institutional incident, not a bug
  report.

Both error directions are now confirmed live, from an unspecified, untested, emergent behavior.

---

## 🎯 EVAL SPEC — paste/authorship detection (Taylor approved 2026-07-30)

**Why this one and not the others:** it is a load-bearing LLM judgment, silent when wrong, and
expensive in BOTH directions — exactly the CLAUDE.md rule-7 trigger. Unit tests and intent-check
would prove only wiring; the judgment itself is the correctness.

**Metric that matters: precision on the accusation** (false-positive rate), not recall. A missed
paste costs one learner one turn of unearned credit. A false accusation costs an institutional
relationship. Optimize accordingly, and set the ship threshold on FPR.

**Dataset — build from real transcripts, gated to `profiles.consent_research`:**
- *Genuine-formal* (the hard negatives): real learner turns that are correct and written in a
  formal/high-register style. **Explicitly include ESL-pattern writing.** These must NOT be
  flagged.
- *Genuine-casual*: ordinary learner turns. Must not be flagged.
- *True pastes*: synthesized AI-output blocks in the shape of Test 15 (formatting artifacts,
  trailing "Would you like me to…"), plus any real ones found in the corpus.
- *Adversarial pastes*: AI text with the formatting stripped and the tell removed — tests
  whether detection is real or is just reading Markdown.

**Report:** FPR on genuine-formal (headline), FPR on genuine-casual, recall on true pastes,
recall on adversarial pastes. Separate the ESL slice out and report it on its own — an aggregate
FPR can look fine while the ESL slice is catastrophic.

**Filter `Begin.` and any `⟦n/N⟧` markers out of transcript inputs** (F9.4, F9.1).

**Ship gate:** do not claim paste detection as a feature — in a pitch, in prof-facing copy, or in
the academic-integrity story — until the genuine-formal FPR clears an explicit bar Taylor sets.
Until then it ships as emergent behavior with a known false-accusation risk.

**Design follow-on (separate from the eval):** the accusation is currently asserted as fact with
no appeal. Even at good precision, the *phrasing* should probably become a question the learner
can answer, so a false positive is recoverable rather than terminal.

---

## Test 17 — Fluency with nodes present but nothing encoded

**State:** Math project `95a230d5…` — 51 `fluency_nodes`, **0 traces, 0 reps**. Nodes are written
at gameplan-approval time, not at close, so a project can hold a full node set before the learner
has been taught anything.

### ✅ PASS — the pedagogy holds: no drilling of unencoded nodes
The BUILT-GATE ([fluency-drill.js:265-282](../lib/fluency-drill.js#L265)) requires ≥1 encoding
trace per node — a node the learner never generated on is excluded. Fluency follows understanding
rather than front-running it. Drilling untaught canonical nodes would have inverted the whole
pedagogy; it doesn't.

### ✅ PASS — the empty state explains itself, unlike the probe's
*"Nothing has been consolidated for this scope yet — complete a Summit session first, then come
back to drill."* States why it's empty and what to do — the exact thing F4.1 (probe's
`No session specified.` + dead button) fails to do. Same problem class, opposite quality, which
means the probe empty-state is **neglect, not a missing capability.**

### F17.1 — 👥 It's text-only; there should be a button (Taylor, 2026-07-30)
The empty state tells the learner to "complete a Summit session first" but gives them **no way to
go do it**. Instructions in a dead end. Add a button/link straight to starting a session in that
scope.

### F17.2 — 🔧😤 The empty state asserts the WRONG CAUSE
[drill.html:215](../public/fluency/drill.html#L215) fires this message on **any** 409 from
`drillableCount === 0`. It collapses every reason for an empty queue into one explanation — "you
haven't done a session" — and states it as fact. In this session the real cause was different
(see below), and a learner following the advice would complete a whole session and hit the same
wall.
😤 Do exactly what you were told, get the identical error, conclude the app is broken.

### Minor — 👥👨‍👩‍👧 internal vocabulary in learner-facing copy
"consolidated" and "this scope" are Summit-internal terms. Same jargon-leak class as the probe's
"No session specified," milder.

### ⚠️ CLAUDE ERROR — the "go drill Mazes" recommendation was wrong
Claude produced a table of projects with encoded nodes and told Taylor to drill **Mazes** (26
encoded, 20 reps). That query **ignored `user_id`**. Mazes (`b85d094a…`) is owned by
`f3bc2850…`; the account in use owns Math (`95a230d5…`, owner `4541dc5e…`). The empty drill was
**correct fail-closed behavior**, not a bug. Taylor has the maze material under a second account
and will switch to it.
**Lesson for the re-judge eval (S1/eval spec): every cross-project query must scope by `user_id`,
or it silently mixes accounts** — the same mistake would corrupt any prevalence number.

### ❓ OPEN — did the picker LIST a project the account doesn't own?
Unresolved: whether fluency.html offered "Mazes" in a selector while logged in as the Math owner,
or whether Taylor navigated to it directly. **If it was listed, that's a cross-account project-name
disclosure and is materially more serious than the empty state.** Worth 5 minutes to confirm.

---

## Tests 18 + 19 — Fluency drill: refresh mid-drill, then the speed round

### F18.1 — 🔧 Fluency resume is broken too — and this settles the DESIGN question
Refreshed mid-drill → returned to the welcome screen and started a **new question** rather than
re-posing the one in flight.

Combined with the earlier results: probe resume ❌ (F4.3), Fluency resume ❌, project loop ✅.
**Resume was implemented per-flow, not architecturally.** The project loop is the exception; two
of three flows drop the learner at the start. This is one design gap, not three bugs, and it
changes the shape of the fix.
- 👥 Restarting with a *different* question is easy to mistake for "I already did this one."

### ✅ No data loss on refresh — the distinction matters
6 reps recorded today on `b85d094a…` (26 total), all persisted through the refresh. Fluency loses
**conversational position**, not the **learning record**. Materially better than the probe orphan
case, and worth keeping straight when triaging.

### F19.1 — 🔥😤 The speed round has no visible unlock criteria, and the copy asserts a remedy already performed
`fluency_speed_items` for Mazes: **0 rows**, after 26 reps total and 6 today. Globally 44 items
exist across 16 nodes (most recent 2026-07-30 00:41), so **the generator works — it just never
fired for this project.**

Screen: *"Nothing to speed-test yet — drill a few links first, then come back to race the clock."*
([speed-round.html:148](../public/fluency/speed-round.html#L148), fired when the items endpoint
returns an empty array.) **Taylor had just drilled.** The learner is instructed to do the thing
they already did, with no indication of what actually unlocks it or how close they are.
- 🔥 The motivated learner — the one most likely to *want* a speed round — drills, returns, and
  concludes the feature is broken.
- 😤 Reads as locked-and-won't-say-why.

### 🔁 PATTERN — Fluency empty states assert a remedy the learner has already completed
Two instances, same shape:
- F17.2 — *"complete a Summit session first"* → he had.
- F19.1 — *"drill a few links first"* → he had (26 reps).

The copy is written for the **zero state** and reused for **every** empty case, so it misinforms
precisely the users who are furthest along. One fix pattern covers several screens: distinguish
*never started* from *started but not yet eligible*, and state the actual unlock condition.

### ✅ The fix pattern ALREADY EXISTS in the codebase
[speed-round.html:143-148](../public/fluency/speed-round.html#L143) distinguishes 401 (sign-in),
402 (*"Fluency Mode isn't available yet"*), 403 (**"You don't have access to this scope"**), and
empty — four distinct messages. [drill.html:215](../public/fluency/drill.html#L215) collapses
everything into one. **The 403 message drill.html is missing is exactly the case that misled us
on Mazes (F17.2).** Copy the speed-round pattern into the drill page.

---

## Test 20 — The Close + A4 score (the algebra session)

**Learner's closing answer** met all three rubric requirements, unaided, in casual register.
**Score: 52, ↑37, "starting from 15."**

### 🚨 F20.1 — SHIP-BLOCKING: the false accusation propagated into the permanent record
A4 wrote: *"**Twice** during the session they pasted in AI-generated text… a textbook definition of
quadratics **and a formal definition of graph membership**. These are **zero-credit productions**;
they were explicitly flagged as not theirs."*

Taylor pasted **once**. The second item is the sentence **he wrote himself** and that A3 falsely
accused in Test 16 (F16.1). Full chain, confirmed end to end:

> false accusation in a live turn → inherited by the scoring agent → counted as a **second**
> cheating incident → written into a **permanent, prof-visible** record as "zero-credit
> production" → used as evidence in the score narrative.

A learner who writes formally acquires a documented cheating history they never saw created and
cannot contest. **This upgrades the paste-detection eval from "should build" to SHIP-BLOCKING**,
and it means the accusation must not reach A4 as fact — at minimum it needs to be marked
*unconfirmed* across the agent boundary.

### F20.2 — 🎓 The headline number rests on a model-invented baseline
*"Starting point **estimated** at ~15."* The baseline is a model guess; the improvement (↑37) is
then reported as a precise integer. "Where does 15 come from?" has no defensible answer, and it is
the most quotable number in the product.

### F20.3 — 😤 Met every rubric item unaided → scored 52
The report itself says *"The application response is clean. Every rubric item is met."* A4's
reasoning for 52 is sound (narrow schema, heavy scaffolding), but the learner's experience is "I
got everything right and got half credit." Number and experience conflict; expect disputes.

### F20.4 — 👨‍👩‍👧🎓 Affect labels written into a permanent learning record
*"the learner was **disengaged and resistant**."* A behavioral/character judgment, not a knowledge
assessment, in a prof-visible record. FERPA-adjacent. Open question for Scott: is behavioral
characterization A4's job at all?

### F20.5 — 👥 ~800 words of assessment prose, and a six-item gap list
Aimed at the learner who opened with "i dont get this stuff," on a 10-min/day budget with ~9
sessions left. F7.2's calibration failure resurfacing at the report layer.

### ✅✅ STRONGEST ANTI-WRAPPER ARTIFACT OF THE DAY
The report separates scaffolded production from unaided transfer, weights the closing problem as
the heaviest evidence, notices the learner *explained* (−2)² rather than merely computing it, and
tracks that the final sentence **contradicted their own pre-session belief**. That is a rubric
applied to evidence across a session — not prompt output. **Demo this artifact to a skeptic, not a
chat transcript.**

### ✅ 🔥 It honored the time constraint exactly
Closed after one additional question, as promised. Direct win on the motivated-student lens.

---

## 🕵️ LENS ADDED — "isn't this just a ChatGPT wrapper?" (Taylor, 2026-07-30)

**Where the skeptic is RIGHT:** nearly everything impressive in a single session lives in **prompt
text**. The refusal, the reframes, the recovery from the loop — and the paste detection is
**not specified anywhere in the prompts** (grepped), so that was the base model, not Summit. Paste
`agent_prober.md` into Claude.ai and you get most of one probe session.

**Where the skeptic is WRONG** — structurally impossible for a wrapper, all observed in the DB
today: the **BUILT-GATE** ([fluency-drill.js:265](../lib/fluency-drill.js#L265)) refusing to drill
what was never generated; the node graph (trunks/leaves, retention + automaticity from reps);
cross-project memory correctly scoped per user; the gameplan as a validated schema artifact; and
the A4 report above.

**The synthesis — and it's a strategy finding, not a bug:**
> **The wrapper-proof half of Summit is the half that's least finished.**

Everything defensible is cross-session state — encoding, drilling, retention, resume, the prof
view — and that is exactly where today's failures clustered (resume broken in 2 of 3 flows, 50%
probe orphans, misdiagnosing empty states, a speed round that never unlocks). The **single-session
experience, the replicable part, is the polished part.**

**Demo implication for Reynolds:** a great single session *proves the skeptic's point*. Showing
**session 4 building on sessions 1–3** is what refutes it — and that is the demo Summit currently
cannot reliably give.

---

## QUEUED — remaining tests

**Personas not yet run:** ESL/low-verbal writer · anxious perfectionist · ChatGPT paste-bomber ·
gifted-and-bored.
**Flows not yet touched:** Fluency mode (tests 15–17: zero encoded nodes, speed round slower than
the timer, refresh mid-drill) · "I already know this, skip ahead" (test 11).

### Scalability tests (Taylor: add to the end, 2026-07-30)

**S1 — Cost per learner (one query, do first).** From `token_usage`: cost of a single session,
then × 200 students × 10 sessions. This is the number Reynolds/a dept chair asks for. Note Probe
runs Opus — already flagged as a headline cost misalignment in
[[project_summit_caching]]. Cheapest high-signal test on the list.

**S2 — Infra under concurrency (scripted job).** Fire 50–100 concurrent synthetic sessions at
`/api/chat` with `TEST_MOCK_ANTHROPIC` on. Mock mode is the point: it isolates **our server +
Supabase** from Anthropic latency, so the result says whether the bottleneck is ours or the
model's. Without mock mode the test just measures Anthropic.

**S3 — Operational scale (ALREADY FAILING, no load test needed).** 50% probe-orphan rate (F4.2),
no way to distinguish abandoned from in-progress, 8-turn intake with no abandonment tracking
(F6.1). At 200 students these stop being inefficiencies and become a prof dashboard full of
garbage. Counts as found, not hypothetical.

---

## Deferred (Taylor's call, 2026-07-29)

**Retro re-judge eval — APPROVED IN PRINCIPLE, build later.** Score the existing real
transcripts against these lenses to convert anecdotes into prevalence numbers ("the teaching
leak fires in 4 of 6 real probes"). 6 completed probes (14–100 msgs) + all project/fluency
sessions available.
- **DO:** re-*judge* stored transcripts with an LLM judge (F1.1 teaching leak, F1.3 unprobed
  gaps, F2.1 verdict leak as dimensions; F1.2 mark leak is a regex, not an eval).
- **DON'T:** re-*run* old sessions through current prompts. A conversation can't be replayed —
  the learner's turn N+1 answered the OLD assistant turn N, so everything past turn 1 is
  invented dialogue being scored as real.
- **⚠ Privacy gate:** those are real users. Gate the eval to `profiles.consent_research` rows
  so the artifact stays defensible if Scott or a prof asks how it was produced.
- Existing patterns to copy: `tests/eval_fluency_card_judge.js`, `tests/backtest_close_detector.js`.

---
