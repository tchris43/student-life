# Rulings harvest — 2026-09-04

Ten decisions Taylor already made, found in `notes/` and never written to the `rulings`
ledger. Each is stated **twice**: once in plain words, once in the precise form the agent
queries. Same rule, two readers.

---

## How to use this

**Rule on the PLAIN version. Ignore the precise one unless you want to.** The plain
version is what you actually decided; the precise version is bookkeeping.

**If a plain version doesn't say what you meant — that is the finding, not a wording
nitpick.** It means the precise version is also wrong, and it has been wrong in the code
since the day it was ruled. Say so and it gets fixed in both places.

Per rule: **keep** / **fix the wording** / **drop — doesn't generalize**.

> **Why two versions at all.** `rule` is written for the thing that queries this table:
> seam vocabulary, exception clauses, stated failure directions. That precision is what
> lets one row answer the next thirty questions — and it is also what made ten of them
> unreadable when handed over for approval. A rule Taylor cannot read is a rule he cannot
> rule on, and approving it anyway is exactly the rubber-stamping the ledger exists to
> prevent. So the table now carries a `plain` column alongside `rule`. **If the two ever
> disagree, `plain` is right and `rule` is the one to fix.**

---

## H1 · Numbers a professor sees

**In plain words.** When a professor looks at numbers about their class, those numbers
count **students, not attempts**. If one student runs the same material nine times, that
is still one student. Your own test runs never appear in their numbers. And if a concept
was only attempted by two students out of thirty, don't let it sit at the top of the map
looking like a class-wide problem — put it below a divider that explains there isn't
enough evidence yet.

**Precise form.** Any number shown to a professor about a class counts people, not
sessions or rows, and excludes the owner's own runs. When per-item `n` varies across the
cohort, low-coverage items are separated behind an evidence-worded divider — never
silently re-ranked, never hidden.

**Seam** `cohort-reporting` · **Ruled** 2026-08-24, 2026-08-26 ×2
**Source** `pilot_hub.md:590`, `:1272`, `:1525`

---

## H2 · The count that decides whether work gets scored

**In plain words.** Before Summit scores a student, it counts how many real exchanges
happened, to decide there's enough there to score at all. If that count ever changes, the
change must never accidentally make scoring **stop**. When it's unsure, it counts more
rather than less — a borderline session getting scored is a much smaller problem than a
student finishing and receiving nothing.

**Precise form.** When a count decides whether work gets scored at all, any refinement to
it must fail soft toward the unrefined value, share one marker string across every reader
rather than duplicating the literal, and match only rows a learner cannot author.

**Seam** `count-that-gates-scoring` · **Ruled** 2026-08-26
**Source** `pilot_hub.md:270` — excluding failed turns from `db.countProbeExchanges`

---

## H3 · Deleting data

**In plain words.** If two fixes solve the same data problem and one of them deletes
things, take the one that doesn't. A wrong number can be corrected later; a delete can't.
And when someone asks us to delete their account but we're required to keep their payment
record for seven years, strip their identity out of that one row and fully delete
everything else.

**Precise form.** When a reversible correction and a destructive one both fix the same
symptom, take the reversible one. Where a retention obligation collides with a deletion
promise, de-identify the row carrying the obligation and hard-delete everywhere else —
and record the consequence, because a surviving row means no cascade fires and every
dependent table must be deleted from an explicit list.

**Seam** `destructive-data-operations` · **Ruled** 2026-08-24, 2026-08-28
**Source** `pilot_hub.md:704`, `:590`

---

## H4 · Hiding or removing a feature

**In plain words.** Before deciding it's fine to hide a feature, **look in the database
and check whether anyone is using it.** Don't reason about whether they probably are —
run the query. If real people are on it, hiding it isn't a cleanup, it's a change that
needs a plan.

**Precise form.** Before accepting the consequence of hiding or removing a capability,
query production for actual usage. An accepted loss must be measured, not reasoned about.
If real users are on the surface, it is a migration, not an accepted consequence.

**Seam** `removing-or-hiding-a-capability` · **Ruled** 2026-08-28
**Source** `pilot_hub.md:1367` — of 38 materials, exactly 2 carried a `course_id`, both on
Taylor's own test account

---

## H5 · When two policy documents contradict each other

**In plain words.** If the refund page says one thing and the Terms say another, fix it
toward **whatever the customer already read** — even when that's the more expensive
promise. They saw it; that's the real one. And rather than inventing a cap to limit the
damage, write down the number that would make us reconsider.

**Precise form.** When two user-facing documents contradict, amend toward the promise the
user already saw, not the one that is cheaper to honor. Attach a queryable revisit trigger
instead of a defensively-chosen cap.

**Seam** `contradictory-user-facing-policy` · **Ruled** 2026-08-28
**Source** `pilot_hub.md:850` — ToS §10.5 vs `refund-policy.html`; revisit trigger is >2
refunds after ≥80% consumption, or refunds >10% of purchases

---

## H6 · Building behind an off switch

**In plain words.** When we build something behind an off switch, the promise is that with
the switch **off**, the system behaves exactly as it did before — no differences. If there
is a difference, it gets listed and approved one at a time. A difference that only makes
us stricter about input that was already broken downstream is fine. A difference that
changes what happens to input we used to accept is not.

**Precise form.** "Flag-off is byte-identical" is the default contract for any
dark-shipped change; every deviation is enumerated and accepted individually. A deviation
that only tightens validation on input already broken downstream is acceptable; one that
changes the outcome for a previously-accepted input is not.

**Seam** `dark-shipped-flag` · **Ruled** 2026-07-24
**Source** `plans/decompose_split_plan.md:186` — a blank-only source string that Ajv's
`minLength:1` accepted and that breaks A3 the same as empty

---

## H7 · When background work stops being optional

**In plain words.** Some work runs in the background, and if it fails there's a fallback,
so nobody really notices. The moment you remove that fallback — so the student is now
blocked until the background work succeeds — you have to design what happens when it
fails, in the same sitting: how it retries, and what the student is actually told. Not as
a follow-up. Removing the fallback is exactly what turned a cheap failure into an
expensive one.

**Precise form.** The moment a fallback is removed and a background job becomes
load-bearing, retry policy and user-visible failure reporting move into the same spec —
never scheduled as follow-ups.

**Seam** `background-job-becomes-load-bearing` · **Ruled** 2026-08-11
**Source** `specs/decompose_gate_spec.md:33` — gating the session on a successful carve,
reversing the warm-start posture in `lib/decompose-runner.js:19-23`

---

## H8 · Lists that get fed back into the AI

**In plain words.** Summit remembers things about each learner and feeds them back into
the AI's instructions every session. If that list is never capped, it grows forever — it
costs more money every session and buries what's recent under what's old. Nothing crashes,
so nobody notices for months. **So cap it when you build it.** The one exception is when
the AI genuinely needs the whole list to do its job — and if that's the case, say why
right there in the code.

**Precise form.** Any per-learner collection injected into a prompt carries an explicit
bound at creation time, except where the consumer needs completeness to be correct (dedup,
op-targeting) — and that exception is stated at the injection site. Unbounded growth here
is silent: token bloat, cache-prefix churn, dilution of recent signal, no crash.

**Seam** `per-learner-collection-in-a-prompt` · **Ruled** 2026-07-25
**Source** `intent_check_golden_cases.md:112-120` — `buildCrossProjectStyleBlock` capped to
the most-recent 15; A4's op-targeting injection stays uncapped deliberately

---

## H9 · What the review agent is allowed to call a bug

**In plain words.** Sometimes code does something that looks wrong but is really a choice
that could go either way — like whether deleting something and adding it back brings the
old version with it. When the review agent finds one of those, it should **ask you which
way you want it**, not announce a bug. And once you've said "that's intended," the agent
is wrong if it flags it again.

**Precise form.** Where a behavior is a legitimate semantic choice, the agent surfaces a
confirm-or-deny fork and never asserts a defect. A case ruled intended becomes a
rest-test: the agent is thereafter wrong to report it as a bug.

**Seam** `intent-check-output` · **Ruled** 2026-07-25
**Source** `intent_check_golden_cases.md` Cases 13 and 14

---

## H10 · Deciding a problem isn't worth fixing

**In plain words.** It's fine to decide a small leak isn't worth the time. But "fine"
takes three things: you know the **actual number**, there's a test locking the behavior in
place so it can't quietly get worse, and you've written down what would make you revisit.
Without those three it isn't a decision — it's neglect you're calling a decision.

**Precise form.** A leak whose cost is bounded and measured may be accepted rather than
fixed, provided the number is recorded, a test pins the behavior against drift, and a
revisit threshold is written down. Acceptance is a decision with an expiry.

**Seam** `accepting-a-cost-instead-of-fixing` · **Ruled** 2026-09-01
**Source** `billing_charge_path_findings.md:29` — Curriculum Designer runs before the
paywall gate (`server.js:2978` vs `:3021`); 41 designs measured, avg $0.2005, max $0.6410;
pinned by `tests/unit/design-credit-leak.test.js`

---

## What was left out, and why

| Left out | Why |
|---|---|
| ~40 rulings in `feedback_registry.md` | Instance-level copy and UX calls with no general shape |
| `CLAUDE.md` "Origin: Taylor" rules | Already loaded every session — a row would duplicate a live authority |
| Scott's pedagogy rulings | Knowledge about the world → the wiki, not the decision ledger |
| Legal rulings in `notes/legal/` | The compliance packet is canonical; a copy here becomes the stale one |

**Two more worth a look if this batch lands well:** the 2026-07-30 card-mode demotion (a
rule about trusting live use over design intent) and the 2026-07-29 probe-mode ruling (who
chooses a mode — professor, not student). Both plausibly generalize; neither is clean
enough to write without Taylor's own wording.
