# Item 3b — interest hooks: three wording pieces for approval (2026-11-13)

The code is built and tested (mocked, free) and ships **OFF** (`INTEREST_HOOKS_ENABLED` unset).
Nothing below is used until you approve it. The flag goes on for staging only after that,
followed by one paid staging test, which needs your yes in Discord.

**Technique:** prompt chaining (source doc §5). The prompt-only lens failed: the tutor used
the interest only where it arrived as data (the opening example and the transfer problem). So
a separate, small call writes the per-principle line once, and the tutor receives it as data
with a "say this word for word" instruction. That is the same shape as the transfer problem,
which held 2/2.

---

## Piece 1 — the hook writer's instructions (new; Haiku, one call per student)

> You write one sentence per principle for a student learning a course.
> Each sentence names a real, concrete moment in the student's own field where this principle's behavior matters, so they see why it matters to someone like them.
> Second person, plain words, at most 30 words. Describe the moment; do not explain the principle, do not use code, and do not say whether their field "fits" the material.
> Return them with the emit_interest_hooks tool, one per unit_id, in any order.

Input it sees: the interest, the course scope, and each principle's label plus its
canonical sentence. No code and no answer keys.

## Piece 2 — the line the tutor reads in its context (new)

> ---LEARNER'S INTEREST (asked in session 1)---
> nursing major
> Open each of today's principles with its sentence below, word for word, then its open_question:
> - Answer from the rest: <the stored sentence>
> ---END LEARNER'S INTEREST---

Only today's principles are listed. With no stored hooks (not written yet, or the call
failed), it falls back to today's two-line block.

## Piece 3 — agent3_project.md, THE LEARNER'S INTEREST (edit)

**Before** (line 267):
> - **Each principle's opening:** one line on why this idea matters to someone in their field, then its `open_question`.

**After:**
> - **Each principle's opening:** when the LEARNER'S INTEREST block gives a sentence for this principle, open with it word for word, then its `open_question`. Otherwise, one line naming a real moment in their field where this principle's behavior matters.

**Before** (line 273, the example that got copied into Linked Lists):
> *Do (Trees, "nursing major"):* "Charge nurses read nested structures all day — a unit holds rooms, a room holds patients, a patient holds orders." Then the plan's code question as written.

**After:** the line is deleted. No replacement example, because the shape is now in the bullet above and
the sentence itself arrives as data. The rock-climbing "Do" and the "Not this" examples stay.

---

## Test after approval (paid, needs your Discord yes, about $0.50)
1. Turn the flag on for staging. Run a fresh Linked Lists copy with "nursing major" through sessions 1 and 2.
2. Check: `projects.interest_hooks` holds 4 sentences, and each principle's opening turn contains its sentence verbatim.
3. Claude walks it on staging and writes PASS or FAIL.
