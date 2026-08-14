# Seeing what your Decomposer edit actually did

*Written for Scott. No terminal, no code, no ids.*

## The problem this solves

Right now, checking a Master Decomposer edit means creating a project, uploading the
source, waiting out a carve, and reading the whole thing to form an impression — then
doing it again for the previous version if you want to know what *changed*. The repo
shows eight projects created in one day off the same 5,556-character econ file, which
is that loop leaving a trace.

This replaces it with one question asked in Claude Desktop.

## How to use it

1. Make your edit in the prompt editor and hit **Save Draft**. (Don't publish.)
2. In Claude Desktop, say:

   > compare my Master Decomposer draft against the published one

3. Wait a minute or two, then ask:

   > is that decomposer comparison done?

Claude reads the report back to you.

That's it. You never name a project — it uses whatever source material was uploaded
most recently, and the report says which one it used at the top. If that isn't the
material you wanted, say so and Claude will point it at a different one.

## What you get back

Not a score. Decomposition quality is taste — whether a unit boundary belongs where
you put it is your call, and a tool that returned a green tick would be pretending to
have an opinion it can't have. What it gives you is a controlled side-by-side: same
source, same slice, same tool schema, your prompt the only thing different.

It reports, in plain language:

- **MERGED** — units the published prompt kept separate that your draft put together
- **SPLIT** — the reverse
- **RELABELLED** — same material, different name
- **DROPPED** — the published prompt carved this, your draft didn't cover it *(usually
  the one worth looking at first)*
- **NEW** — your draft carved something the published prompt didn't
- unit count, leaf count, and how deep the dependency chain goes

## The one number to read first

**The report runs the published prompt twice** and shows you that comparison before it
shows you yours.

That's because the Decomposer is a sampling model: run the *same* prompt twice on the
*same* text and you get different carves — different counts, different boundaries,
different labels. So some of the difference in any comparison is just the model being
non-deterministic, and there is no way to tell how much from a single pair.

The published-vs-published diff is that baseline. If it shows two units moved and your
edit also moved two units, your edit did nothing you can prove. If it shows one relabel
and your edit merged three units, that's real.

## Cost

About **15 cents** per comparison after the first one, on the econ-sized source. The
published prompt's carves are stored and reused, so only your new draft is actually
carved each time. There's a hard $5/day ceiling across everything; if a run would cross
it, it comes back refused with the numbers rather than running partway.

## When it can't help

- **"There is no saved Master Decomposer draft to compare"** — you haven't hit Save
  Draft, or you published the edit (which makes it the baseline).
- **"Your saved draft is identical to the published prompt"** — the edit didn't save.
- It carves **one slice** (about 20,000 characters), not a whole course. Boundary and
  grouping decisions are all visible at that size; a change that only shows up across a
  hundred pages won't be.
- It compares **your draft to what's published now**. It has no memory of the version
  before last.
