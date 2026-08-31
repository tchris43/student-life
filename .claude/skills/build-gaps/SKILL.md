---
name: build-gaps
description: >
  Front-load a build. Enumerate every decision the work requires, source what
  can be sourced, and hand Taylor ONE batch of forks to rule on in a single
  sitting — so the build itself runs without interruption. Trigger when Taylor
  types "/build-gaps", or says a variant of "let's make all the decisions first
  and then you just go build it" / "ask me anything you need before you start"
  / "I don't want to supervise this one". The Taylor-authored counterpart to
  /scott-todo-gaps. Read-only: it decides, it does not build.
---

# /build-gaps

Taylor's context-switching cost is the expensive resource, not his answers. Ten
questions asked in one sitting while his head is already in the problem cost far
less than the same ten spread across four hours of build. This skill does the
batching.

**What it is NOT:** a build, and not a substitute for Taylor authoring the SPEC.
On a Taylor-originated feature the WHAT is his (CLAUDE.md § "Taylor Makes the
Decisions"). This skill runs on the HOW, and gap-finds the WHAT — it does not
hand him finished spec prose to rubber-stamp.

---

## Step 1 — Enumerate every decision, before filtering

List every load-bearing decision the build cannot proceed without. Do not
pre-filter for "I could probably figure that out" — a decision that turns out to
be answerable is cheap; a decision never noticed is the whole failure mode.

The seams where silent intent hides, from CLAUDE.md, as the minimum sweep:

empty / first-use state · ordering and tie-breaks · delete/cascade/uniqueness ·
boundary and rounding · what a payload includes and excludes · state transitions ·
partial failure · what the user sees when it goes wrong

Verify shapes now, not at build time: grep or Read the actual tables, columns,
RPCs, and endpoint signatures the design leans on. A schema assumption caught
here costs nothing; caught mid-build it costs a migration cycle.

---

## Step 2 — Source what can be sourced, in this order

1. **Taylor's own words** — this session, the spec, the todo. Quote it.
2. **The repo / schema** — grep or Read. Cite `file:line`. Not an assumption; a lookup.
3. **The wiki / prior notes** — `wiki_pages`, `feedback_registry.md`, the decision
   logs. Cite the slug or path. Do not re-derive what is already written down.
4. **The obvious default** — where one reading plainly survives. Fill, tag
   `[ASSUMED]`, keep going.

Most decisions die here, and that is the point. Everything sourced is a decision
Taylor does not have to make twice.

### The mandatory-stop list — overrides "fill it if you're confident"

Steps 1–4 are a *confidence* test, and confidence is what fails on the decisions
that cost the most: the obvious default that is wrong only because Taylor's
intent attaches a meaning the default lacks. Nothing there feels like a question,
so an instruction to "ask if you have questions" never fires on it.

So a decision touching any of these is a fork Taylor rules on, **even when step 2
produced a confident answer** — cite the source beside it, but still surface it:

**scoring · consent/privacy · session state · auth or paywall · prompt content**

Outside those, the reverse is just as binding: take the default, tag `[ASSUMED]`,
move on. Manufacturing forks out of plumbing to look thorough is what makes the
real forks unreadable.

---

## Step 3 — Hand over ONE batch

Not a menu, not prose. A numbered list where each line is: the decision, Claude's
recommendation (→ **X**), and a `file:line` or doc ref for anything needing
detail. Detail lives behind the ref, surfaced only if Taylor asks.

- **Sequence in dependency order** — the fork that shapes the others first.
- **Cap it around 5–7.** More than that means step 2 was run lazily; go back and
  source more. If more genuinely survive, say so and let Taylor decide whether to
  split the build instead of the list.
- **`[ASSUMED]` fills are listed separately and briefly** — awareness, not asks.
  He can override any of them; he does not have to read them to proceed.
- Pseudocode gets **assembled after** the rulings, not offered up front as the
  thing to react to.

Tag the turn `→ YOU: rule`, per the intent-verification protocol.

---

## Step 4 — Build, unsupervised

Once ruled, the build runs to completion without checking in. That is what was
bought. Do not re-ask a settled decision, and do not narrate progress.

If a genuinely new fork appears mid-build — one nobody could have enumerated in
step 1 — the mandatory-stop list decides. Inside it: stop and ask. Outside it:
take the default, tag `[ASSUMED]`, and carry it into the step-5 list rather than
interrupting.

---

## Step 5 — The two rulings that could not be front-loaded

Front-loading moves every decision that is knowable before code exists. It does
not move the ones that only appear once code touches reality. Say so at hand-off
rather than implying the up-front batch was all of it:

- **Intent-check decision-list** on the diff — a few lines to rule on, not a diff
  to read. Run per CLAUDE.md; spot-verify each finding against source first.
- **Blast-radius list** — only if the build moved a surface with more than one
  consumer. Plus the contract test, where a silent regression there is expensive.

Then the one-line pass declaration: which of {intent-check, blast-radius,
contract-test} ran, and why any was skipped.

---

## The honest floor

This catches decisions with a visible fork. It does not catch a faithfully-built
but wrong spec, and it does not catch the residue where Claude's obvious default
and Taylor's intent diverge silently and neither notices. Front-loading buys
uninterrupted build time and one context switch instead of ten. It does not buy
zero supervision, and the moment it is sold that way the post-build lists start
getting rubber-stamped — which is the failure this whole protocol exists to
prevent.
