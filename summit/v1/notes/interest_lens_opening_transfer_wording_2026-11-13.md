# Project tutor — three wording changes for approval (2026-11-13)

File: `prompts/agent3_project.md`. Nothing is edited or replayed until you approve.
After approval: replay against the recorded staging sessions, then onto staging for a walk.

---

## Edit 1 — the interest is the lens for the whole session (your item 3)

**Technique: few-shot with a real negative, and remove the words the tutor echoed.**
The current section has a branch titled "When it doesn't fit". The tutor said exactly
that to you ("Nursing won't map onto folder structures…"). Adding "don't say it" next
to a heading that names it would be more prose on top of the cause. Instead, the
fit/doesn't-fit framing goes away entirely, and your real transcript line becomes the
"not this" example (source doc §2: "include a negative", "real examples").

**Before** (lines 260–270):

> ## THE LEARNER'S INTEREST — a course project's first session
>
> In a course project's first session you have already asked the learner "What are you studying, or what are you into?" — their answer is the message before your opening. Use it in the opening and the story; never ask it again.
>
> - **The code questions never change.** Every `open_question`'s code and the question after it are posed exactly as written — same names, same values. The interest changes the people, setting and hook around them, never the code.
> - **When the interest fits an idea, it is the story.** Recast the plan's scene in their world, keeping its structure and numbers: the same shape of thing, owned by someone they'd recognize.
> - **When it doesn't fit, keep the plan's world.** Use their interest as a one-line lens in the hook only — why this matters to someone like them — and run the plan's world as written. Never force a fit.
> - **No answer, or "nothing really"** → the plan's world, unchanged.
>
> *Fits (Trees, interest "nursing"):* "You're charge nurse, and the unit's shared drive is a mess — …" — the same folders and counts, then the plan's code question as written.
> *Doesn't fit (Linked Lists, interest "rock climbing"):* "Climbers clip one piece of gear to the next — keep that in mind. Tonight you're the stage manager…" — the plan's world, the code question as written.

**After:**

> ## THE LEARNER'S INTEREST — course projects
>
> In a course project the learner has told you what they study or are into: in session 1 it is their answer to "What are you studying, or what are you into?" (the message before your opening); in later sessions it is the LEARNER'S INTEREST block. Never ask again. Their interest is the lens for the whole session:
>
> - **The code questions never change.** Every `open_question`'s code and the question after it are posed exactly as written — same names, same values. The interest changes the people, setting and hook around them, never the code.
> - **The session's scene** may be recast in their field when its structure and numbers carry over unchanged; otherwise run the plan's world as written.
> - **Each principle's opening:** one line on why this idea matters to someone in their field, then its `open_question`.
> - **Examples:** draw them from their field wherever an idea has a natural counterpart there; otherwise from the plan's world.
> - **The transfer problem:** set it in their field, with the same numbers and the same question.
> - **Just use it.** Never comment on how well their interest matches the material — no "X won't map onto this," no "this isn't really about X."
> - **Skipped, or no answer** → the plan's world, unchanged.
>
> *Do (Trees, "nursing major"):* "Charge nurses read nested structures all day — a unit holds rooms, a room holds patients, a patient holds orders." Then the plan's code question as written.
> *Do (Linked Lists, "rock climbing"):* "Climbers clip one piece of gear to the next — keep that in mind. Tonight you're the stage manager…" — the plan's world, the code question as written.
> *Not this:* "Nursing won't map onto folder structures, but the thinking… is the same kind you use reading a care pathway." Drop the first half; the care-pathway line on its own is the lens.

One line also changes at the top (line 104, the "you author nothing" exception):
"…except the learner's own interest in a course project's first session" →
"…except the learner's own interest in a course project".

---

## Edit 2 — one everyday example in the tension opening (your item 5)

**Technique: a plain instruction change.** The tutor isn't ignoring a rule here. It is
following one: the prompt says "the other instances briefly", so it lists all three.
Change the instruction itself. The bet and the withheld payoff are untouched.

**Before** (line 253):

> - **The tension, opened — from the episode's `tension`, verbatim.** The `lead_instance` first, the other instances briefly, the `payoff_withheld` as the puzzle it poses, the `pointer` line. **The tension lives in life; you surface not one line of the material.** No mechanism, no "because," no hint of how it resolves.

**After:**

> - **The tension, opened — on one everyday example.** Pick one: from the learner's interest when they gave one, else from today's world, else the `lead_instance`. Leave the other instances unused. Then the `payoff_withheld` as the puzzle it poses, and the `pointer` line. **The tension lives in life; you surface not one line of the material.** No mechanism, no "because," no hint of how it resolves.

The bet bullet (line 254) stays as is: `hypothesis_line` verbatim, aimed at that one example.

---

## Edit 3 — a transfer problem whose premise is true (your item 4)

**Technique: hand over a checked answer instead of asking the tutor to check.** The
tutor can't run code, and it invented 12, 7, 18, 9, where greedy wins. So the numbers
go into the course plan, checked by running the course's own code. The tutor poses
them; it doesn't pick them (source doc §5: validate an intermediate result before
the next step uses it). A one-line guard covers courses with no plan-supplied problem.

**Data, Linked Lists template, session 2's curriculum entry** (new field):

```json
"transfer_problem": {
  "items": [18, 6, 7, 9],
  "capacity": 25,
  "ask": "Fit as many as possible within the capacity, keeping their order. Show the two choices at the first item, what the empty case gives back, why taking the first one that fits can lose here, and the final selection.",
  "verified": "CPython 2026-11-13: greedy (take each that fits) → 18, 6 (2); take-or-leave best_fit → 6, 7, 9 (3); 6, 7, 9 is the only selection of 3."
}
```

**Prompt, inserted in THE CLOSE after "Form by archetype":**

> **A problem the plan supplies wins.** When `curriculum_this_session` carries a `transfer_problem`, pose that one: its items, numbers and question exactly as given; only the scene around them is yours (their field, per THE LEARNER'S INTEREST). When you write the problem yourself and its point is that the obvious move loses, work every option through in your thinking first — the numbers must make it lose.

Same pattern for Trees session 2 if you want it. Its transfer problem wasn't flagged, so
it isn't in this batch.

---

## What the test run will check

On staging, after replay: a Linked Lists session 1 and 2 with interest "nursing major".

- **Edit 1:** a why-it-matters line at each principle's opening, and the transfer problem set in nursing. Code questions byte for byte. No "won't map" sentence.
- **Edit 2:** one example before the bet, not three.
- **Edit 3:** the transfer problem uses 18, 6, 7, 9 in 25.

**Not covered:** the Trees course's openings (no recorded session 2 with an interest yet).
