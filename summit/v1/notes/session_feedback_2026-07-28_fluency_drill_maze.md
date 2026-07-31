# Fluency drill — first live run feedback (2026-07-28, Taylor, Mazes project)

**What this is:** Taylor's first live Fluency drill (Scott's v1 drill prompt, first real test — shared-todo #69), run on the CS 111 maze project right after the teaching session. Transcript: drill session `b1fb6bbc-a9d0-469a-a9d9-cec508b3bd11` (78 msgs, 23:13→23:39 UTC, ~26 min, quit early). 16 reps logged across 16 nodes / 30 in scope, 1 sharpened sentence, speed round came back empty.

Companion doc: `professor_read_2026-07-28_maze_session.md` (the probe + teaching session read). This one covers the DRILL only.

---

## Professor read — "would I recommend this where memorization is key?"

**Verdict: not yet — the retrieval engine is real, but the judge wobbled on a precise fact and destabilized a correct memory. For memorization-critical content that's the one unforgivable failure mode. Fixable, and the trajectory is right.**

### What a professor would like
- **It is genuine retrieval practice.** The learner produced everything; the tutor never fed an answer first. 16 forced-production reps in 26 minutes is real testing-effect work, not re-reading.
- **The error-catch rep was excellent.** `spot = "."` → "That's the bug you caught in your session. What's wrong with that line?" — that's a professor-grade move: it drilled the *actual mistake from the learner's own history*. Taylor explicitly liked this. Flashcards can't do this.
- **The strength model under the hood** (assistance-graded reps, half-life, automaticity) is theoretically ahead of Anki-style flashcards.

### The disqualifying incident (until fixed)
The `sys.argv` exchange. Taylor's FIRST answer — width at 2, height at 3, filename at 4 — was **correct**. Then:
1. Agent asked a walk-back question ("Does that still hold?") about an already-correct answer → implied error where there was none.
2. Taylor flipped to 3,4,5 (now wrong). Agent said "Right." — affirming the wrong answer — then caught its own contradiction mid-message ("Wait — you just said 3,4,5. Which is it?").
3. Agent's recount scaffold asserted a **false fact**: "`python` is index 0, `maze.py` is index 1." `python` is not in `sys.argv`; argv[0] is the script name. This premise also contradicts the agent's own final answer (flag at 1).
4. Taylor landed back on 2,3,4 — partly by luck, through a wrong model.

A tool whose pitch is "trust it to install precise facts" cannot walk a learner *off* a correct answer and hand them a false scaffold on the way back. This is the CLAUDE.md step-7 class of problem: the judge's correctness IS the product, it's silent when wrong, and unit tests can't prove it. **A drill-judge eval on real transcripts is the ship gate for the memorization use case.**

### Secondary professor concerns
- **Pacing:** ~1.6 min/item average. Multi-turn socratic decomposition per node (the file-read block took ~6 turns) is teaching-session pacing, not consolidation pacing. Memorization users will quit (Taylor did).
- **Learner agency:** Taylor said "no move on" and the tutor overrode it ("Let's get one clean pass before we move"). Defensible pedagogy in a teaching session; in a drill it reads as the tool not listening.
- **No progress visibility:** no way to see how much is left → can't budget effort → quit feels like the only exit.
- **Use-case caveat (Taylor's own flag):** memorizing your own project code is not the designed use case (consolidating built schemas for future retrieval). But vocab/anatomy/terminology courses — where profs would actually reach for this — hit exactly the failure modes above, so the signal transfers.

---

## Taylor's feedback, organized

### 1. Drill behavior — Scott's lane (prompt) + eval (Taylor)
- **(a) Never walk back a correct answer.** The "Does that still hold?" pattern made a right answer feel wrong, twice. If correct → confirm and advance. Period.
- **(b) Wrong answers: red X + show the real answer + Enter to move on.** Requeue the item for later this session instead of extended socratic repair — *for recall/terminal items*.
- **(c) Keep the pushback for conceptual items.** The `spot = "."` challenge was the best moment of the session. The accept/reject-fast posture is for facts; the pressure-test posture is for concepts. The type split already exists in the node model — the prompt should branch on it.
- **(d) Honor "move on."** Learner said it, tutor overrode it.
- **(e) Judge ground-truth wobble** (the sys.argv false scaffold) → needs the backtest-style eval before this is sold for memorization-heavy courses.
- **(f) Over-drilling / scope creep:** asked for the full terminal call, index minutiae, "now put it all together" after the parts were each produced, and a "propagation step one-liner" Taylor called a waste of time. Rapid-fire wanted.
- **(g) Confusing slip:** agent introduced `carve(x+1, y)` unprompted while drilling the *solver*, then corrected itself — reads as the tutor being confused.
- **(h) Ask for the target form first.** "What happens after all four fail?" (prose) then "give me the two lines" (code) = double-asking. Ask for the code the first time.
- **(i) "Six words or fewer" sharpening felt forced** and Taylor wasn't sure the compressed line landed.

### 2. UX rebuild — flashcard model (Taylor owns, biggest build item)
- Each question = a **card** with a text box at the bottom.
- Card **flips** on submit: green ✓ exits right (done for today), red ✗ exits left (**requeues later this session**), wrong shows the real answer, **Enter advances**.
- **Counter `1/30`** — numerator increments per correct; session has a visible end.
- **Ignore button** per card → node permanently removed from Fluency Mode, denominator decrements (29).
- **Terminal/recall items as flashcards; conceptual items keep typed production** (Taylor: "the second it gets to terms, I'd prefer a flashcard rather than typing").

### 3. Entry points / navigation (Taylor owns)
- **Fluency button on each project page.**
- **Fluency button top-left of dashboard** = drill everything due today (the current "GO" plan endpoint already exists: `/api/fluency/plan`).
- **Retire `fluency.html`** once both exist — go straight into drilling.

### 4. Speed round empty — diagnosed, working as designed but the design is starved
Speed round only draws from nodes that are **(i) sharpened** (have a cued sharp sentence from the drill's sharpen step — only 1 of 30 nodes got one; `sharpen` fired once in 16 reps) **and (ii) in the NOT_AUTOMATIC bucket** (retained-above-floor but not yet fast — the one sharpened node was fresh + assisted, so 0 qualified). 1 × 0 = empty round, with no explanation shown.
- Minimum fix: an empty-state message explaining what feeds the speed round.
- Real question for Scott: is sharpen-then-speed too strict a pipeline / should sharpening fire far more often, or should speed round fall back to canonical text as the target when no sharp sentence exists?

---

## Status / routing
- Registry rows added under `## Fluency Mode (drill runtime / speed round)` in `feedback_registry.md`.
- Drill-behavior items (1a–1i) → Scott (prompt is his; #69 live-testing is exactly this). Eval (1e) → Taylor builds harness, Scott rules rubric.
- UX flashcard rebuild (2) + entry points (3) → Taylor, needs a spec pass before build (new interaction model, not a tweak).
- Speed round (4) → empty-state copy is quick; the pipeline question is ⏳ Scott-pending.
