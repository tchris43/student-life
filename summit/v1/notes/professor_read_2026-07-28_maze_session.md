# Professor read — Summit on the CS 111 recursive-maze project (2026-07-28)

**What this is:** Claude's simulated review of Taylor's real end-to-end run (probe + teaching
session) on `project3_recursive_backtrace_mazes.txt`, read through the eyes of a **BYU CS 111
instructor deciding whether to recommend Summit to students** for one of the course's most
notoriously confusing projects. Written to be **included in / adapted for a note to Scott.**

Sources: probe session `probe-v2-c5436309…` (100 msgs, scored 46), design session `44489e32…`,
teaching session `7e13b1cb…` (214 msgs, scored 42). Transcript stats pulled from prod.

---

## Hard data from the run (this grounds everything below)

| Measure | Value | Read |
|---|---|---|
| Teaching session turns | 107 learner / 107 assistant | Very high-frequency back-and-forth |
| Learner avg turn | **48 chars** | Learner is producing *short* answers, ~100 times |
| Assistant avg turn | **131 chars** | **Not lecturing** — short prompts, not paragraphs |
| Fenced code blocks emitted by Summit | **1**, and it was `for i, val in enumerate(row):` | **Summit never wrote the solution** |
| Learner turns containing code | 36 | The learner wrote the program |
| Wall-clock | **275 min** (17:49→22:24, incl. idle) vs. learner's stated **"under 30 minutes"** | Badly over the stated budget |
| Probe score / session score | 46 / 42 | Both feel far below demonstrated ability |

**The single most important number: Summit produced one code block in 214 messages, and it was a
two-token idiom demo.** The student wrote every line of the deliverable.

---

## The verdict

**Would I recommend it to my CS 111 students for this project? Yes, with conditions — and I'd want
to pilot it myself first.** It is not a homework-answer machine, and that surprised me. The blockers
are calibration and pacing, not integrity.

---

## 1. Does it help the student too much? — **No. This was my biggest worry and the data refutes it.**

I expected an answer-dispenser. Instead: the student produced the argument parser, the file reader,
the recursive solver, and the carver themselves. Summit's turns average 131 characters — these are
*prompts*, not explanations. When the student wrote `sys.arv`, it said "just a typo" and made them
fix it. When they indexed into an empty list, it said "use append instead" and made them rewrite it.

The one place it *does* hand over content is **spec lookups** — the exact usage string, the error
message format. That is correct behavior: those are neither concepts nor reasoning, they're
reference facts a student would (and should) look up in the handout. Taylor has already flagged that
it should do this *faster and more consistently* rather than making students guess at them. I agree —
guessing at a literal string in the spec teaches nothing.

**Remaining caveat I'd still want addressed:** the walkthrough is *so* complete that the student ends
the session holding a working program. Even though they typed it, I'd want the tool to be explicit
with students about what's permitted under my course's collaboration policy — the same way I'd expect
a student to disclose TA help. Not a defect in the tool; a disclosure/framing question for adopting it.

## 2. Is it a good substitute for TAs? — **For the diagnostic and conceptual half, it's better. For the debugging half, not yet.**

The student's own stated goal was *"I don't want to have to sit in the TA lab for hours being stuck."*
That is precisely the pain, and this addresses it: available at 5pm on a Saturday, infinitely patient,
and it never does the thing weak TAs do (grab the keyboard and fix it).

Where a good TA still wins: reading an actual traceback, spotting an off-by-one in *running* code,
and — crucially — **knowing when to say "you've got it, go build."** Summit never said that. A TA
would have released this student 40 minutes in.

## 3. Does it build real understanding or just do it for them? — **Real understanding, demonstrably.**

The best moment in the transcript is the recursion core. The student arrived saying the tricky part
was "knowing when to turn around," and through questioning produced: returns `True` at E, `False` at
a wall or an already-marked cell, and — the key insight — **erases the dot before returning False**.
They said "erases the dot" themselves. That *is* backtracking. For CS 111 students, that mechanism is
the single hardest idea in the course, and it was constructed rather than received.

The transfer problem (fix a buggy recursive file-system searcher) tested the *pattern*, not the maze
code — that's the right assessment design, and more rigorous than my own quiz questions. It should
include a code snippet rather than pure prose, but the shape is right.

## 4. Does it find their gaps? — **The diagnostic works; the reporting undermines it.**

The probe did correctly locate weak spots (no-solution detection, error reporting). Three problems:

1. **It scored the student on a principle it admitted it never tested.** The report literally says
   *"the probe didn't isolate a truly unsolvable maze for you, so this principle went only lightly
   tested"* — and then scored it **35/100**. That's scoring the student for the instrument's own
   sampling failure. If a colleague did that on an exam I'd call it invalid.
2. **It treated "couldn't recall the exact error-message string" as a gap.** That's an open-book
   lookup, not a misunderstanding — and for a project spec, of all things.
3. **It repeatedly implied the student was wrong when they were right.** In the (2,3) exchange the
   student answered correctly on the first try and was pressed three more times ("count the
   characters carefully"). For novice programmers — who are already convinced they're bad at this —
   manufacturing false error is actively harmful. **This is the item I'd fix before anything else.**

## 5. Does it focus on the right things? — **No. This is the sharpest pedagogical criticism.**

A student with 30 minutes and a maze project needs those minutes spent on **recursion, backtracking,
and the carve algorithm.** Instead a large share went to `sys.argv` parsing, file I/O, and repeated
"now put the whole function together again" reassembly asks.

Argument parsing is not what makes this project hard. It's what makes it *tedious*. The session
optimized for coverage of the spec rather than for the concept that actually blocks students — and it
ignored an explicitly stated 30-minute budget to do it, running 8 principles deep.

## 6. Does it teach the right way? — **Mostly yes, with a tone problem and a pacing problem.**

Right: elicitation over explanation; short prompts; correcting by pointing rather than rewriting;
teaching idiom improvements (`enumerate`, `append`, `strip` not being in-place) at the exact moment
the student's own code created the need. That last one is genuinely excellent teaching — better than
most lectures, because it's need-driven.

Wrong: (a) the false-correction tone above; (b) small-talk deflection on a flat answer ("long week?");
(c) opening "no options left" style questions after it had already been teaching; (d) no student
control — **no way to skip a principle, speed up, or signal "I've got this."** Adult learners and
stressed sophomores both need an exit ramp.

## 7. The scores would cost me the class.

A student who independently articulates the backtracking unmark mechanism is not a **42**. The probe
gave a **46**. If I assign this and my students — many already anxious about CS — come back with 40s
after demonstrating real competence, they will conclude they're failing and stop using it. I'd also
have to explain those numbers to my department chair.

**My recommendation: don't show students a raw 0–100 at all,** or map it onto a scale whose meaning is
conventional. Show the map — *solid here, fragile here, untested here* — which is the genuinely
valuable artifact. The number adds discouragement without adding information.

---

## 8. "Is this meaningfully different from just using ChatGPT?" — the question every colleague will ask

**Yes — and the transcript proves it in a way marketing copy could not.** Ask ChatGPT for help with
this project and it prints the maze solver. That is the entire difference, and it is the whole product.

Concretely, from this run:
- **ChatGPT optimizes for resolution; this optimized for production by the learner.** One code block
  in 214 messages. A student cannot copy-paste their way out of this session.
- **It refuses under pressure.** The student said *"I can't remember, can you show me"* and it
  answered *"I'm going to keep it on you — that's how this works."* That refusal is the pedagogy.
  A general assistant folds instantly, because being helpful is its objective.
- **It diagnoses before it teaches.** The probe-then-design arc means the session is shaped by where
  this student actually breaks. ChatGPT has no model of what you don't know.
- **It assesses transfer.** Ending on "fix this different recursive function" tests whether the
  pattern generalized. No general chatbot closes the loop on whether learning happened.

**The honest counterpoint I'd raise with the founders:** a determined student still defeats it in
ten seconds by opening another tab. Summit's value therefore isn't *preventing* cheating — it's being
good enough at the thing students actually want (understanding, so the project stops being scary)
that they choose it. This transcript suggests it's close: the student stayed for 107 exchanges
voluntarily. **But the 42 is what breaks that.** If the tool makes an honest, engaged student feel
stupid, they'll go back to the tab that just gives them the answer — and the anti-shortcut design
will have accomplished nothing. **Fix the scoring before pitching the differentiation.**

---

## Punch list, in the order I'd fix them

1. **Stop implying correct answers are wrong.** (trust; hurts novices most)
2. **Never score a principle the probe didn't test.** (validity)
3. **Rescale or hide the number.** (adoption — this is the one that loses students *and* faculty)
4. **Honor the stated time budget; add skip / speed-up controls.** (respect for the learner)
5. **Spend the minutes on the hard concept, not the plumbing.**
6. **Treat spec lookups as lookups** — tell, don't mine.
7. **Add a "you've got this, go build" release** — the thing a good TA does.
