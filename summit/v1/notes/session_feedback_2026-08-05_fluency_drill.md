# Fluency Mode feedback — Taylor, 2026-08-05

**Status: CAPTURED, NOT YET TRIAGED.** Taylor pasted this raw and asked to save it now and walk through it together. Nothing here has been diagnosed against code or prompts yet, and no fix has been scoped. Do not act on it without Taylor.

**Open ask from Taylor:** *"Please pull up this transcript for context"* — the drill transcript this feedback came from has NOT been pulled yet. Session id unknown; find it in Supabase (fluency drill, 2026-08-05, content = pattern-page / two-pointer / two-sum material) before the walkthrough.

Content below is **verbatim Taylor**, including the agent turns he quoted. Do not paraphrase, tighten, or fix spelling — these are the words Scott reads.

---

## 1. No feedback signal on submit

> It feels like my answer just disappears. I at least want a check mark or X or something to indicate that I will keep wokring

**DEFERRED 2026-08-06 (Taylor's call) — logged as a future feature, not built.** Scoped as frontend-only in `public/fluency/drill.html`. Key finding: the honest version is a **received** signal (persistent `✓ Answer sent` chip that lasts the whole stream and clears when the next tutor turn renders), NOT a graded ✓/✗ — the drill prompt emits no verdict token on drill cards, so a client-side ✗ would fabricate a judgment the model never made. Real ✓/✗ requires a prompt change (Scott's lane).

---

## 2. Judge marks him wrong for a synonym / re-asks what he already said

> This is annyoing. This is almost exactly what I said: Close — one part shifted. What are the four parts that go on a pattern page?
>
> You had this when you built it: "the cue, the move, the discriminator, and past mistakes" — give me the whole thing from there.

> I just said the mistakes instead. I don't want to have to retype it. I also said the implementation instead of the move

---

## 3. Double-asking — it re-asks after already showing the answer

> Then it asks me again. That is too much: Solid — you caught it.Here's how your source has it: "the cue, the move, the discriminator, and past mistakes."
>
> What does that carry that yours didn't?

> It asked me again! Even while displaying it: Good. Say it back to me exactly how your source material has it: "the cue, the move, the discriminator, and past mistakes."
>
> [Your turn — source text removed.]

> Again it asked me twice. After the first pushback I want to move on: Right — it starts at the beginning and only moves when the read pointer finds a keeper.
>
> Here's how your source has it: "the write pointer starts at the beginning and only advances when the read pointer finds an element worth keeping."
>
> What does that carry that yours didn't?

> Again this is too much: Correct. Say it back to me exactly how your source material has it: "the write pointer starts at the beginning and only advances when the read pointer finds an element worth keeping."
>
> [Your turn — source text removed.]

---

## 4. "What does that carry that yours didn't?" asked every single time

> I feel like what I said was just as good. I don't want to have to answer this question everytime:
> Exactly right.You had this when you built it: "if you sorted you would lose indices. But you could maybe just use a hash map to store each value and its index" — how does that fit with what you just said?

> again too much: Right — you named the ruling-out and the alternative.
>
> Here's how your source has it: "unsorted + return indices together is the signal pair: unsorted rules out sorting, and needing to return indices rules out two pointers, forcing a hash map for O(1) lookup of previously-seen values while preserving their positions."
>
> What does that carry that yours didn't?

---

## 5. Typo policing

> I don't want it to point out my typos : minor typo on "two pointers

---

## 6. Speed round beats the drill

> Honestly the speed round is much more satisfying

---

## 7. Dead end at session end

> Once the session ends it is not clear what to do

---

## Notes for the walkthrough (Claude, not Taylor's words)

Rough grouping only — owner split is a guess and needs Taylor's ruling:

- **UI / Taylor's lane:** #1 (submit affirmation), #7 (end-of-session next step).
- **Drill prompt / likely Scott's lane:** #2 (synonym credit), #3 (re-ask after reveal), #4 (mandatory "what does that carry"), #5 (typo callouts).
- **Strategic:** #6 — the speed round is the satisfying half. Worth asking whether the drill should move toward the speed round's shape rather than being patched turn-by-turn.

Sibling to the 2026-07-28 first-live-drill findings (`session_feedback_2026-07-28_fluency_drill_maze.md`) — #3 is a recurrence of "don't double-ask (prose then code)" and #2/#4 are a recurrence of "accept fast on recall, don't socratic walk-back." Recurrence after the 2026-07-30 rebuild is itself the signal.
