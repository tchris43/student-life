---
name: scott-todo-gaps
description: >
  Turn a Scott-authored todo into a tagged draft SPEC + PLAN, then a single
  reply todo asking Scott only what genuinely lives in his head. Trigger when
  Taylor types "/scott-todo-gaps", pastes or names a shared todo from Scott,
  or says a variant of "Scott sent a todo — close the gaps" / "what do we need
  to ask Scott about #N". Implements the CLAUDE.md rule "Scott-originated
  todos — draft the spec, tag every gap". Read-only against the repo: it
  drafts and asks, it does not build.
---

# /scott-todo-gaps

Scott sends backend-wiring todos where the wiring is stated and the *decisions*
are not — they live in his head. This skill drafts the SPEC and PLAN from what
can actually be sourced, and turns everything else into a short list of forks:
the technical ones for Taylor in-session, the pedagogy ones batched into ONE
reply todo for Scott.

**The governing rule is in CLAUDE.md, § "Scott-originated todos — draft the spec,
tag every gap". Read it before running this.** This file is the procedure; that
section is the contract. Where they disagree, CLAUDE.md wins.

**What this skill is NOT:** a build. It ends at a tagged draft plus a reply todo.
Nothing gets implemented in the same turn.

---

## Step 0 — Get the todo verbatim

Pull it from the database, never from Taylor's paraphrase or a memory of it:

```sql
select id, task, notes, owner, created_by, status, created_at
from shared_todos where id = <N>;
```

(shared-todos project `nxolktahsuodbeyzkjbq`.) Scott's exact words are the only
tier-1 evidence there is — a paraphrase destroys the thing this skill runs on.

If Taylor pasted the todo instead, use the paste, and say in the output that the
verbatim row was not read.

---

## Step 1 — Enumerate the decisions the implementation requires

Same move as the PLAN decision-list step in the intent-verification protocol,
pointed at Scott's text instead of Taylor's. List every load-bearing HOW/WHAT
decision the wiring cannot be built without.

Cover at minimum the seams CLAUDE.md already names, because they are where
silent intent hides: empty / first-use state · ordering and tie-breaks ·
delete/cascade/uniqueness · boundary and rounding · what the payload includes and
excludes · state transitions · what happens on partial failure · what the learner
sees when it goes wrong.

Do not filter yet. A decision that turns out to be answerable is cheap; a
decision never noticed is the failure mode.

---

## Step 2 — Try to source each decision, in this order

1. **Scott's exact words** in the todo → fill, quote the sentence.
2. **The wiki** — search before re-deriving:
   ```sql
   select slug, title, content from wiki_pages
   where search @@ websearch_to_tsquery('english', '<query>');
   ```
   Fill, cite the slug.
3. **The repo / schema** — grep or Read the actual current code, tables, RPCs,
   endpoint signatures. Fill, cite `file:line`.
4. **Entailed by Scott's words** — only where ONE reading survives what he wrote.
   Fill, tag `[ASSUMED]`, and state the sentence it follows from.

**Anything that survives all four is a question, not a fill.** Plausible
pedagogy, a sensible default, "what he probably meant" — these do not get
written as prose. A drafted spec with holes in it is correct output.

Prior Scott context worth checking before asking him again:
`summit/v1/notes/scott_pedagogy_queue.md`, `summit/v1/notes/feedback_registry.md`,
and the linked `scott_feedback_*` docs.

### The mandatory-stop list — overrides "fill it if you're confident"

Steps 2.1–2.4 above are a *confidence* test, and confidence is exactly what
fails on the decisions that cost the most: the ones where the obvious default
feels certain and is wrong only because Scott's pedagogy attaches a meaning the
default lacks. Nothing there feels like a question, so nothing gets asked.

So the sourcing order does not apply to these areas. A decision touching any of
them is a `[SCOTT]` or `[TAYLOR]` fork **even when tier 2/3/4 produced a
confident answer** — cite the source next to the fork, but still surface it:

**scoring · consent/privacy · session state · auth or paywall · prompt content**

Outside those areas the reverse holds, and it is just as load-bearing: pick the
obvious default, tag it `[ASSUMED]`, and keep moving. Do not manufacture forks
out of plumbing to look thorough — a long fork list is what makes the short one
unreadable.

---

## Step 3 — Write the tagged draft

Standard SPEC shape (WHAT / WHY / Given-When-Then acceptance criteria / failure
cases) plus the PLAN decision-list, with tags inline exactly where the gap is:

- `[SCOTT]` — pedagogy or product intent. Only Scott can answer.
- `[TAYLOR]` — technical fork. Answered in-session; Scott never sees it.
- `[ASSUMED]` — tier-4 fill. Stays visible so it stays catchable.

Routing test for `[SCOTT]` vs `[TAYLOR]`: *would the answer change what the
learner experiences pedagogically?* Yes → Scott. If it only changes how the
code gets there → Taylor. When genuinely both, it is Taylor's, and Scott sees
the outcome not the question.

**Draft in chat first.** No spec/plan file gets written until Taylor has ruled on
the tags — the existing review gate applies unchanged. Once ruled, the file goes
to `summit/v1/notes/specs/<feature>_spec.md`.

---

## Step 4 — Draft ONE reply todo for Scott

Every `[SCOTT]` tag, batched into a single todo. Never a second todo, never a
question posted as it is discovered.

Rules that make it answerable in two minutes instead of twenty:

- **Third-person relay.** Refer to Taylor as "Taylor" and Scott as "Scott" — this
  is Claude conveying information between them, not Taylor speaking. (CLAUDE.md
  § "Messaging Scott".)
- **Every question is a fork with a recommendation**, not an open prompt. Scott
  answers by picking a side or overriding. "Claude assumed X because <his
  sentence>; does Scott want X, or Y?" — never "what should happen when…".
- **State what was already closed and from where**, briefly, so he does not
  re-answer what the wiki or the repo already settled.
- **Cap it.** More than ~5 forks means step 2 was run lazily — go back and source
  more. If more than 5 genuinely survive, say so explicitly and let Taylor decide
  whether to split.

Show the draft to Taylor. **Taylor sends it** — this skill never writes to
`shared_todos` on its own.

---

## Step 5 — Say what happens while Scott is silent

Do not block on him. Name, in one line, which forks get built against the
recommendation now and which wait.

Waits: the silent-expensive slice — scoring, consent, session state, auth.
Proceeds: everything else, under the stated recommendation, with the `[ASSUMED]`
tag left in the draft so his answer can correct it later.

---

## Output shape

One turn, three parts, nothing else:

1. **What the todo is asking for** — one or two plain sentences.
2. **The tagged draft** — SPEC + PLAN with tags inline.
3. **The one ask** — the `[TAYLOR]` forks to rule on, and the reply-todo draft to
   approve. If both exist, lead with whichever blocks the other and say "one more
   after this."

Everything else — sourcing trail, what the wiki already answered, cross-refs —
goes in the draft document, not in the turn.

---

## Front-loading is not zero supervision

This skill exists so Taylor rules on a batch of decisions in one context instead
of being interrupted every few minutes mid-build. That trade is real and it is
the right one. What it cannot do is move *every* decision before the build.

Two rulings still land after the code does, and the skill must say so rather
than implying the up-front batch was the whole of it:

- the **intent-check decision-list** on the diff (a few lines, not a diff read), and
- the **blast-radius list**, if the build moved a surface with more than one consumer.

Say this explicitly in the step-5 line. The failure mode is Taylor believing he
has already made every call, and treating the post-build lists as a formality.

---

## The honest floor

This catches decisions with a visible fork. It does NOT catch the one where the
obvious default is wrong *only* because of Scott's pedagogy — the same correlated
residue the rest of the protocol cannot reach. It is a speedup, not a gap-closer.
Taylor's own read of Scott's intent stays the floor.
