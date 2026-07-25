# Session feedback — natalierenae924 (2026-07-24)

**First real outside-observer session watched live by Taylor.** Learner is a college-age, non-technical user; goal = financial literacy, insurance-heavy, possible future medical-office receptionist. Taylor watched over her shoulder and took notes in real time.

- **Transcript:** `notes/transcripts/session_2026-07-24_natalierenae924.md` (both sessions, full)
- **Project:** `Learning Money Stuff` (`beca5f31-2969-4068-9741-3996a40cabaf`) — 17-session fixed arc, insurance core
- **Design session:** `9fa7d022-6427-479f-942a-c13f360beba8` (Master Intake → Master Architect, 20 msgs, ~14 min)
- **Teaching session 1:** `abaff375-cc66-41b4-9c9e-62431f5f92a2` (A1 → A3, 98 msgs, ~40 min)
- **Prompt versions in play:** `agent_master_intake.md` / `agent_master_architect.md` (July 9), `agent1.md`, `agent3.md`

> **Headline (Taylor's own framing):** *"The prompts follow the research, but they need to also follow human psychology and teaching principles. It's like the Elder that has no social skills — applying the research the robot way. He knows the gospel and is so smart, but the person can't learn because they aren't making the experience enjoyable and the person feels dumb."*

---

## 1. Taylor's raw notes (verbatim, as taken during the session)

> It is weird that you have to agree twice
>
> It makes it look like you have to have materials to start a project
>
> It isn't clear the difference between designing with Summit vs. doing a form
>
> Make the *without* bold when it talks about source material
>
> The mastery question is pretty vague and similar to goal. Maybe we cut it? Maybe we change it to what is your vision? What would this look like in everyday life?
>
> The Master Architect July 9 Draft tag still appears. This needs to be stripped. We could also probably just take this out of the prompt because we don't need it for the timeline.
>
> The project takes a long time to build
>
> She told it once a week rather than how long the sessions should be. It should be more like how many questions and how long they should be.
>
> When she refined the proposal it gave her what she was looking for
>
> Only for the second proposal did it ask her how much she already knew. That would have been good before the first plan
>
> We definitely need to make the plan proposal faster, or allow something else.
>
> When she refined it, it added a toooooon of sessions.
>
> We should add a logo to chat
>
> She didn't know when she answered the question that it would really latch on to the thing she said in mastery. She really thought it would just be more for everyday life, but didn't put that in mastery
>
> She was surprised in session 1 to start with income and expenses linking to insurance. It feels like it is just obvious answer questions. It feels like it is fishing for answers. The intake is not landing very well. She is trying to guess what it is looking for. She thought she was starting real learning, we need to just jump straight into the session. It is fishing for information, I think intake may not be necessary.
>
> It takes a lot of time for the intake agent to respond because I gave it thinking. Maybe we change this
>
> There should be more of an intro once the session one gameplan is built.
>
> Also we need to make the layout more clear. It is confusing that the intake runs after master intake and then a new gameplan.
>
> She doesn't know where Summit is taking her, so it would be better if it started with: in this session you will learn ....
>
> It asked her too much how else she makes money. It should have let go earlier. This was embarrassing for me. Then it asked her the name for her category. This really doesn't matter too much. It shouldn't push on definition
>
> It tries to deal way too deep on things that aren't crucial like what is included in income etc
>
> She doesn't know if she can say idk
>
> It is also trying to get her to think way too deeply about what is going on with the budget and what she is looking for
>
> It asks questions with obvious answers. This is bad. Feels like a waste of time.
>
> It's asking her to do math and it shouldn't.
>
> It wants her to guess definitions and she shouldn't
>
> it drills way too deep on everything. It is super hung up on vocab. It should start with teaching vocabulary. It should know whether they know the vocab ahead of time. It can get them to generate concepts but it shouldn't get them to generate vocabulary. That is too frustrating.
>
> Then when requested to stop teaching vocab it just explained why vocab is important.
>
> It should just go ahead and teach vocab at the beginning
>
> It asks obvious questions. It lowkey needs to read the asking good questions from Preach My Gospel rather than asking for obvious answers. It needs more people skills in asking questions like the asking ineffective questions section
>
> Summit is looking for specific answers, and it needs to not do that. It needs to not just drill until you get what it's looking for.
>
> Stop asking what I call something
>
> if they say idk then it should move on
>
> It shouldn't be pushing for a specific answer unless you told it that you know it.
>
> It's ok to pull toward something conceptual, but not for vocabulary
>
> It asks some questions to make her feel dumb
>
> It just should accept the first answer rather than pushing and pushing
>
> The biggest thing is it shouldn't get them to say vocabulary words. You have to be told. Summit should start with vocabulary
>
> It asks so many questions with obvious answers
>
> It shouldn't need to hear the exact word from the person. It should not ask questions that a person would feel uncomfortable asking
>
> It feels demanding. It would be a lot more fun if it threw your own sarcastic comments back into the teaching.
>
> Maybe it could do a little more teaching
>
> It literally says I'm looking for a specific tool.
>
> She really likes the final application tool. Maybe we need to make more questions like this.
>
> I think the bottom line is the prompts follow the research, but they need to also follow human psychology and teaching principles
>
> Like it is like the Elder that has no social skills, it is applying the research the robot way. He knows the gospel and is so smart but the person can't learn because they aren't making the experience enjoyable and the person feels dumb.

---

## 2. Transcript evidence for the biggest finding (vocabulary-guessing)

The dominant failure mode is **A3 making the learner *generate the vocabulary word itself*** — repeatedly, past the point of usefulness, with escalating hints. Direct quotes from `abaff375`:

| # | A3 asks | Learner | A3's next move |
|---|---|---|---|
| 1 | *"That whole category has a formal name. What do you think it's called?"* | "earnings" | *"Close — that's the everyday word for it… One word."* → hint escalation until "income" |
| 2 | *"That whole category has a formal name too. What do you think it's called?"* | "spending" → "outcome" | two more hint rounds until "expenses" |
| 3 | *"What's the word for money left over…?"* | **"i don't know"** | reframes → "you're rich" → reframes → **"i don't knoww"** → A3 finally gives **surplus** (4 turns) |
| 4 | *"what do you think that situation is called?"* | "noplus" | A3 gives **deficit** |
| 5 | *"That calculation… has a formal name too. What do you think it's called?"* | **"Can you stop teaching me vocabulary?"** | A3 explains *why vocabulary matters*, then gives net income anyway |
| 6 | *"That forward-looking plan has a name. What do you call what you're doing?"* | **"I don't know"** ×2, then "planning ahead" | A3 finally gives **budget** (4 turns) |
| 7 | *"What about a fourth option — one that specifically exists to cover unexpected costs…"* | "like what?" → "budget" → "you make more money than you spend" | **5 turns** of narrowing until "insurance" |

**The rejection is explicit and it was overridden.** At 03:03:49 she typed *"Can you stop teaching me vocabulary?"* — A3 replied *"Fair — I hear you"* and then argued the case for vocabulary, taught one more term, and continued asking for labels two more times. This is the same shape as the registry's **2026-05-14 "A3 doubles down when an analogy is rejected"** row, recurring on a new axis.

**"I don't know" is not a valid exit.** She said "I don't know" / "i don't knoww" five times. Every time, A3 re-asked with a new hint rather than supplying the term and moving on. Taylor's note — *"She doesn't know if she can say idk"* — is the learner-side experience of that.

**Then she quit.** At 03:23:22, mid-question, she typed *"Can we end the session?"*

**Quantified:** across 44 A3 exchanges, assistant turns average ~198 chars and learner turns average **~22 chars** (≈4 words). That ratio *is* the "fishing for answers" feeling — the tutor talks, the learner guesses a word.

**Scope mismatch:** the Architect's own rationale for session 1 was *"Quick session — you already know a lot of this."* It ran **32 minutes on 4 leaf terms** (income, expenses, net income, budget) and never reached the close cleanly.

---

## 3. Structured findings

### A. Vocabulary generation — the load-bearing pedagogy error 🔴
1. **A3 makes the learner generate vocabulary labels.** Taylor's rule: *"It can get them to generate concepts but it shouldn't get them to generate vocabulary."* Labels are arbitrary — there is no way to reason your way to the word "surplus." Generating them isn't desirable difficulty, it's a guessing game the learner can only lose.
2. **Vocabulary should be front-loaded, not extracted.** *"Summit should start with vocabulary."* Teach the label, then generate the concept with the label available as a tool.
3. **Pre-check vocabulary knowledge.** *"It should know whether they know the vocab ahead of time"* — so known terms are skipped and unknown terms are simply taught.
4. **Note:** the registry already carries a **vocabulary-name carveout** as a defensible Rule 1 boundary (2026-05-13, from Scott's own session: *"lexical labels = recognition territory, can be given"*). It was never operationalized in `agent3.md`. **This session is that unshipped decision costing a real learner.**

### B. Release / pressure calibration 🔴
5. **"I don't know" must be an exit, not a retry trigger.** *"if they say idk then it should move on."*
6. **Accept the first reasonable answer.** *"It just should accept the first answer rather than pushing and pushing."*
7. **Don't push for a specific answer unless the learner claimed to know it.** *"It shouldn't be pushing for a specific answer unless you told it that you know it."*
8. **Explicit stop signals override pedagogy.** "Can you stop teaching me vocabulary?" got a rebuttal, not a pivot. A stop signal must change behavior *before* any explanation of the method.
9. **A3 says the quiet part out loud:** *"But I'm looking for a specific tool."* The learner should never be told the tutor has a target answer it's waiting for.
10. **Over-drilling non-crucial branches.** 4 turns on "what else counts as income" for a learner with one income source — Taylor: *"This was embarrassing for me."* Same family as registry rows 2026-05-28 ("drills very deep even when the topic scope is small") and 2026-05-14 ("escalates pressure on terse responses").

### C. Question quality — people skills, not just research 🟠
11. **Too many obvious-answer questions.** *"What are the two sides of your budget?"* → wastes turns and reads as condescending.
12. **Questions that make the learner feel dumb.** She wrote *"I am dumb"* at 02:51 — 8 minutes in, during A1 intake. A3 later asked her to guess "surplus" 4 times.
13. **Don't ask for math.** *"It's asking her to do math and it shouldn't."*
14. **Don't ask the learner to name their own categories.** *"Stop asking what I call something"* — the label-for-your-own-thing question carries no learning.
15. **Reference Taylor named:** *Preach My Gospel* — "Asking Questions" / "ineffective questions" section. Concrete, teachable question-quality doctrine to fold into the A3 prompt.
16. **Tone lever:** *"It would be a lot more fun if it threw your own sarcastic comments back into the teaching."* When she said "magic money" and "noplus," A3 said "Ha —" and moved on; the humor could be *used* rather than acknowledged.
17. **Do a little more direct teaching.** Not a strictness dial — expository beats where the content is definitional.

### D. Positive signal ✅
18. **The final application task landed.** *"She really likes the final application tool. Maybe we need to make more questions like this."* The close asked her to apply the terms to her own real budget and name a real risk — concrete, personal, no guessing. **This is the shape the whole session should have had.**
19. **Refinement worked.** *"When she refined the proposal it gave her what she was looking for"* — the Architect's revision loop is good.
20. **A1 handled the "I am dumb" moment well** — reframed it credibly without being saccharine.

### E. Design / project-creation flow (Master Intake + Architect) 🟠
21. **Double consent** — "weird that you have to agree twice."
22. **Source-material framing implies materials are required.** Fix: bold the *without* in the copy; make "no source material" a first-class path, not a fallback.
23. **Designing-with-Summit vs. filling-a-form is unclear** — the value of the conversational design isn't legible.
24. **The mastery question is vague and overlaps the goal question.** Taylor's candidates: cut it, or reframe as *"what's your vision — what would this look like in everyday life?"*
25. **Mastery answers silently become load-bearing.** She said "use financial literacy words in everyday context" and the whole 17-session arc got built around *vocabulary*. She didn't know that answer would be latched onto that hard. → the design should show the learner *how* their answer is shaping the plan, or ask the question in a way that telegraphs its weight.
26. **`[Master — Architect — July 9 — Draft]` tag leaks to the learner.** Source: `prompts/agent_master_intake.md:36` and `prompts/agent_master_architect.md:30` — the prompt is explicitly instructed to emit it for version visibility. Fix: strip at render, or move the version marker to a tool/metadata field. Taylor: *"we don't need it for the timeline."*
27. **Design takes too long.** Multiple minutes per Architect turn (thinking enabled). *"We definitely need to make the plan proposal faster, or allow something else."*
28. **Cadence question asks the wrong thing.** She answered "once a week" — a *frequency*. Taylor wants **per-session length / number of questions** instead. Directly connects to registry row **2026-07-17 session-length + progress bar** (Scott todo #150) — that row's intake-wording question now has a real failure to point at.
29. **Prior-knowledge probe came too late** — only on the *second* proposal. Should precede the first draft.
30. **Refinement inflates the arc.** "When she refined it, it added a toooooon of sessions" — 17 sessions for a "no rush, once a week" learner is ~4 months. No depth-budget pushback.

### F. Session-entry flow + orientation 🟠
31. **A1 intake after Master Intake is redundant and confusing.** *"It is confusing that the intake runs after master intake and then a new gameplan."* She thought she was starting real learning and got another intake. Taylor: *"I think intake may not be necessary"* for session 1 of a course.
32. **A1's thinking makes it slow** — dead air right where she expected the session to begin.
33. **No orientation at session start.** *"She doesn't know where Summit is taking her"* → want an explicit *"In this session you will learn…"* opener.
34. **Session-1 opening was surprising.** Starting at income/expenses when she signed up for insurance felt off-target, even though the dependency chain justifies it. The *reason* wasn't made legible.
35. **Layout doesn't communicate the phases** (master design → session gameplan → session).
36. **No logo in chat.**

---

## 4. Where this collides with existing registry rows

This session is largely **recurrence, at higher severity, on a non-technical learner** — everything below already existed as `⏳ Scott-pending`:

- 2026-05-14 — A3 doubles down when redirected → **recurred (vocabulary stop-request)**
- 2026-05-14 — A3 escalates pressure on terse responses → **recurred, 5× "I don't know"**
- 2026-05-28 — A3 drills very deep regardless of scope → **recurred, 32 min on 4 terms**
- 2026-05-28 — A3 anchors and doesn't broaden → related
- 2026-05-13 — vocabulary-name carveout is a defensible Rule 1 boundary → **never shipped; this is the cost**
- 2026-07-17 — Taylor's Socratic-strictness-vs-annoyance tension → **the "check first" question in that row is now answered.** Taylor asked whether the annoyance is about the *method* or the *execution*. This transcript says **execution**: circular questions, obvious-answer questions, re-asking what was already answered, not honoring "I don't know," announcing that a specific answer is being hunted. Most of it is a prompt-quality fix, not a strictness dial.
- 2026-07-17 — session length / progress bar (todo #150) → **the cadence-question wording gap has a live example now**

**Two prior signals were dismissible as one-off; this is the third and it came from a cold outside user who quit the session.** The pattern is no longer "monitor."

---

## 5. Open follow-up (technical, unrelated to pedagogy)

The learner's answer to the final application task is **not in the `messages` table** — the last row is A3's close prompt, and `sessions.phase` = `closed`. Either she left without answering, or a close-path write was lost. Worth a quick check against the `messages_agent_check` / A4 close path before assuming she abandoned. See `project_summit_persist_drift_recurrence` memory (drift has silently eaten transcripts 3×).
