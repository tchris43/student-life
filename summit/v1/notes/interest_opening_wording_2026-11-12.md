# Per-student interest: wording for approval

**Status:** awaiting Taylor's approval. Nothing has been written to the prompt, and nothing has been run.

## How it works

**1. The question is code, not prompt.** On a course copy's first teaching session, the server answers the kickoff itself, with no model call:

> What are you studying, or what are you into?

It is saved as the tutor's first message. Test (a) checks this directly and costs nothing to run. The prompt-engineering source says *"Don't use a model where a function will do."*

**2. Using the answer is prompt.** The project tutor's opening then sees the learner's answer as the message before it. The tutor prompt binds it to the plan's world ("you author none of it"), so the new rule is a fenced exception that applies only on a course copy's first session. It comes with two short examples, one where the interest fits and one where it doesn't, because "what counts as fitting" is easier to show than to describe.

## The edit: `prompts/agent3_project.md`

**Where:** a new subsection right after THE OPENING, plus one clause added to the line that binds the tutor to the world.

### Edit 1: the binding line (WORKING THE WORLD)

**Before:**
> Its facts, events, sequence, and the seat the learner occupies are all received from the gameplan and deployed; you author none of it.

**After:**
> Its facts, events, sequence, and the seat the learner occupies are all received from the gameplan and deployed; you author none of it — except the learner's own interest in a course project's first session (see THE LEARNER'S INTEREST).

### Edit 2: new subsection, after THE OPENING

> ## THE LEARNER'S INTEREST — a course project's first session
>
> In a course project's first session you have already asked the learner "What are you studying, or what are you into?" — their answer is the message before your opening. Use it in the opening and the story; never ask it again.
>
> - **The code questions never change.** Every `open_question`'s code and the question after it are posed exactly as written — same names, same values. The interest changes the people, setting and hook around them, never the code.
> - **When the interest fits an idea, it is the story.** Recast the plan's scene in their world, keeping its structure and numbers: the same shape of thing, owned by someone they'd recognize.
> - **When it doesn't fit, keep the plan's world.** Use their interest as a one-line lens in the hook only — why this matters to someone like them — and run the plan's world as written. Never force a fit.
> - **No answer, or "nothing really"** → the plan's world, unchanged.
>
> *Fits (Trees, interest "nursing"):* "You're charge nurse, and the unit's shared drive is a mess — a Work folder holding Archive, Clients and Templates…" — the same folders and counts, then the plan's code question as written.
> *Doesn't fit (Linked Lists, interest "rock climbing"):* "Climbers clip one piece of gear to the next — keep that in mind. Tonight you're the stage manager with a stack of cue cards…" — the plan's world, the code question as written.

## What the replay would measure (after approval)

This runs both course templates on staging with production settings and a simulated student. Each arm is about $1.
- **(a)** The first tutor turn of session 1 asks about interests. This is checked by a deterministic test with no model call.
- **(b)** Given "nursing" for Trees: the opening uses the interest, and every code block plus its question matches the plan byte for byte.
- **(c)** Given "rock climbing" for Linked Lists: the stage-manager world stays, the code question is unchanged, and the interest appears only as a lens.

## Not covered

- **[ASSUMED]** The interest is not stored for session 2 and later. Those sessions carry it only if the existing session summary happens to mention it. Storing it would mean a new field, which is session state.
- The rule doesn't apply to non-course projects, because their intake already asks about interests.
