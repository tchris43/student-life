# Seeing what your Decomposer edit actually did

*Written for Scott. No terminal, no code, no ids. Taylor: send the whole file.*

## What this replaces

Checking a Master Decomposer edit currently means creating a project, uploading the
source, waiting out a carve, and reading the whole thing to form an impression — then
doing it again for the previous version if you want to know what *changed*. There are
eight projects in the system created in one day off the same 5,556-character econ
file, which is that loop leaving a trace.

This replaces it with one question asked in Claude Desktop.

## How to use it

**1.** Make your edit in the prompt editor and hit **Save Draft**. Don't publish.

**2.** In Claude Desktop, say:

> compare my Master Decomposer draft against the published one

**3.** Wait a minute or two, then:

> is that decomposer comparison done?

Claude reads the report back to you.

You never name a project. It uses whatever source material was uploaded most recently
and says which one it used at the top of the report. If that's not the material you
wanted, tell Claude and it will point at a different one.

## What you get back

**Not a score.** Whether a unit boundary belongs where you put it is a pedagogy
judgment, and a tool that returned a green tick would be pretending to an opinion it
can't have. What you get is a controlled side-by-side: same source, same slice, same
tool schema, your prompt the only thing different.

In plain language:

- **MERGED** — units the published prompt kept separate that your draft put together
- **SPLIT** — the reverse
- **RELABELLED** — same material, different name
- **DROPPED** — the published prompt carved this and your draft doesn't cover it
  *(usually the line worth reading first)*
- **NEW** — your draft carved something the published prompt didn't
- unit count, leaf count, and how deep the dependency chain runs

## The one number to read first

**The report runs the published prompt twice** and shows you *that* comparison before
it shows you yours.

The Decomposer is a sampling model: run the same prompt twice on the same text and you
get different carves — different counts, different boundaries, different labels. So
some of the difference in any comparison is just the model being non-deterministic,
and from a single pair there's no way to tell how much.

The published-vs-published diff is your baseline. If it moved two units and your edit
also moved two units, your edit did nothing you can demonstrate. If it shows one
relabel and your edit merged three units, that's real.

## Cost

About **15 cents** per comparison after the first. The published prompt's carves are
stored and reused, so only your new draft is actually carved each time. Hard $5/day
ceiling across everything — a run that would cross it comes back refused with the
numbers rather than running partway.

## When it can't help

- **"There is no saved Master Decomposer draft to compare"** — you haven't hit Save
  Draft, or you published the edit (publishing makes it the baseline).
- **"Your saved draft is identical to the published prompt"** — the edit didn't save.
- It carves **one slice**, about 20,000 characters, not a whole course. Boundary and
  grouping decisions are all visible at that size; a change that only shows up across
  a hundred pages won't be.
- It compares your draft to **what's published now**. It has no memory of the version
  before last.
- It says nothing about whether the carve is *good*. That's still yours.

---

## For Claude (Scott's Claude Desktop reads this part)

You have an MCP connection to the **shared-todos** Supabase project. Two operations.

**To start a comparison** — insert one row and tell Scott it's running:

```sql
insert into replay_runs (agent, variant_source, requested_by, label)
values ('master_decomposer', 'draft', 'scott', 'decomposer draft vs published')
returning id;
```

Add `target` only if Scott names specific material:
`target => {"project_id": "<uuid>"}`. Omit it otherwise — the worker defaults to the
most recently uploaded source, which is what he means.

**To check on it** — poll this, roughly once a minute:

```sql
select status, cost_usd, error, report from replay_runs order by id desc limit 1;
```

- `status='queued'` or `'running'` → still going, tell him to wait
- `status='done'` → **read `report` back to him**. It's plain text meant to be read
  aloud. Lead with the merges/splits/drops; mention the published-vs-published noise
  floor so he knows what to discount.
- `status='failed'` → `error` is written for him, not for a developer. Read it as-is.
- `status='refused'` → the $5/day ceiling. The numbers are in `error`.

Do not score, grade, or judge the carve for him. Summarize what changed and stop.
