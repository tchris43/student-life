# Misconception cards + failure prediction — spec

**Status:** draft, 2026-08-17. Content agreed in chat before this file was written (review gate).
**Authorship:** the WHAT below is the plan as ruled by Taylor in the 2026-08-17 session.
**⚠️ Two sections are Taylor's to author and are deliberately left empty: WHY and ACCEPTANCE
CRITERIA.** Claude does not draft those — per CLAUDE.md the spec is the one artifact the agent
cannot write for him, and a Claude-drafted rationale is a rubber-stamp, not a spec.

---

## WHY

*(Taylor authors. The value, the stakes, and what makes this different from a gap map — in his own
words, not Claude's. Everything downstream diffs against this.)*

---

## WHAT — the behavior contract

### The artifact: a misconception card

One card per probed principle where the learner produced a **wrong belief** (not an absence):

| Field | Content | Where it comes from today |
|---|---|---|
| The belief | What the learner asserted, in their own words | Scorer blurb — already produced |
| What it costs | The class of input where the belief gives a wrong answer | Scorer reasoning — already produced |
| Where it bites | 2–3 named problems that discriminate on that belief | **Does not exist — authoring work** |
| The prediction | Sealed before any attempt: on THIS input you will produce THIS wrong output, for this reason | New emission at scoring time |

**Constraint — a card must be checkable on a FAILED attempt.** The prediction names a specific input
and the specific wrong output the belief produces, never "you will fail this problem." Two reasons.
Methodologically, a learner with a low baseline solve rate fails flagged and control problems alike,
and the comparison says nothing (this killed the first V1 design). Product-wise, the target user is
the person hundreds of problems in who is *already failing* — a card that only pays off for learners
who solve pays off for the wrong learners. If the learner cannot reach runnable code, hand-tracing
the named input must be enough to check the card.

A principle that returns **absence** ("no production", "couldn't name it") produces **no card**.
A learner cannot hold a wrong belief about material they have never been taught. This is the finding
behind the post-lecture scan timing below, and it means card yield is a fraction of principles probed.

### When the scan runs

- **Class-embedded: after each lecture, narrow.** One lecture's 3–5 principles, ~2 minutes.
  Post-lecture, because misconceptions are downstream of instruction.
- **No course-wide entry scan in the class product.** The syllabus already orders the material;
  a wide scan pays 25 minutes to re-derive what the professor hands over for free.
- **A course-wide scan survives as REVIEW** (Taylor, 2026-08-17). Not an entry scan — a wide sweep
  run before a dated event (midterm, finals, interview season) over material the learner has by then
  been taught. That timing is what makes it legitimate: the objection to the entry scan was that
  pre-instruction probing returns absence, and by review time the instruction has happened.
- **Self-directed prep keeps the wide scan.** Someone preparing alone has no syllabus and genuinely
  needs triage. Same engine, different target size (see the `two-products-one-engine` wiki page).
- **Mid-term re-scan** on the same principles. Cards that keep reopening are the real curriculum.

### The loop

1. Scan → cards → sealed predictions.
2. The learner attempts problems they were going to attempt anyway. They mark solved / failed.
3. A predicted failure that **actually fails** OPENS that card.
4. An open card may be taken into a Summit session on that misconception.
5. **The recheck is an ATTEMPTED PROBLEM, never a re-asked question.** Passing closes the card.

Step 5 is load-bearing and is the direct lesson of the 2026-08-17 Wizard-of-Oz run: re-asking a
question measures *stated* understanding, which moved while the learner's code did not.

### What the professor sees

Class-level only, and it must be one glance, not a dashboard: the top misconceptions by frequency,
who holds which, and last week's prediction hit rate. The professor is a **distribution channel, not
the customer** — his view is free.

### What the learner is charged for, and when

Consumer buyer, at the **interview pressure point** (Sept–Oct recruiting), for the wide
pre-interview scan + cards + predicted-failure list. Not a semester subscription: students do not pay
as students, they pay as candidates facing a dated event. Price unruled; anchor is the $179+
mock-interview session, not the $10 content subscription.

### The two numbers the system must be able to produce

1. **Prediction precision** — of problems flagged "you will fail this, for this reason", the fraction
   that actually failed, measured against matched control problems (same topic, same difficulty,
   not flagged).
2. **Close rate** — of opened cards that received a session, the fraction that then passed an
   attempted recheck problem.

Number 1 makes the diagnosis credible. Number 2 is the claim no incumbent can make, and the one that
justifies a consumer price.

### Explicitly NOT claimed

- That Summit teaches faster than any alternative.
- That a post-scan production delta is learning. It is not; see the 2026-08-17 run.

---

## ACCEPTANCE CRITERIA

*(Taylor authors, in Given / When / Then form — each one an observable pass/fail check against the
running system. Claude will gap-find afterwards, not draft.)*

---

## FAILURE CASES

*(Taylor authors. Claude's list of candidates to pressure-test against, NOT a substitute for his:
first scan of a term with no prior cards · a principle that returns absence rather than error ·
a learner who never attempts the predicted problems · a learner who attempts them out of order ·
a card whose problems are all already solved · a prediction that is wrong · a re-scan that produces a
different belief for the same principle · concurrent sessions on the same open card.)*

---

## Which dated event — ruled 2026-08-17: don't pick, let the two courses answer it

The build is identical for midterm prep and interview prep. Material is probed after instruction, a
card names the belief, an attempt confirms or clears it. Only the pitch differs, and Reynolds
supplies both cohorts:

- **Intro CS → midterm prep.** Wins on volume (every course, 2–4 times a semester) and on card
  yield — cards only come from material the learner has been taught, and freshly-taught material is
  misconception-dense by construction.
- **CS 391 → interview prep.** Wins on money (an offer, not a grade) and on **ground truth**:
  LeetCode is a free public oracle returning a verdict in minutes. Coursework has no answer key, and
  the 2026-06-03 ruling says students don't pay for coursework.

Measured per course: voluntary use after the mandated first scan · cards produced per scan · any
willingness to pay. **The paid SKU decision is deferred to ~4 weeks of pilot data (Sept–Oct).**

## LeetCode is the eval — ruled 2026-08-17

The planned backtest harness (an LLM judge picking the real card out of decoys across 74 historical
score→transcript pairs) was **dropped**. The pilot has an external, objective, instant oracle;
building a judge to approximate one is wasted work. What replaces it is a build requirement:

> **The system must capture whether a flagged problem was actually attempted and actually failed.**
> Without that capture, the oracle exists and is never read.

Known limit: LeetCode returns pass/fail, never the *reason*. The card's claim is about the reason, so
outcome capture proves prediction accuracy and not attribution. Accepted.

## Status of the V1 self-test — superseded 2026-08-17

Run once and abandoned mid-flight; recorded here because the failure is informative.

- **LC 15 (3Sum), the only item run:** Taylor's narrated algorithm, transcribed literally and
  executed on the sealed input `[-2,0,0,2,2]`, returned **9 triplets against a correct answer of 1** —
  duplicates, matching the sealed prediction. **Scored a HIT with an asterisk:** the dedupe mechanism
  was absent because Taylor could not specify one when asked directly, so the code implements no
  dedupe. Weaker than a bug he wrote himself.
- **Why it was abandoned:** three formats failed in sequence. Solve-the-problem hit a ceiling effect
  (a low baseline solve rate fails flagged and control alike). Fill-in-the-blank leads the learner —
  a blank at the decision point announces where the subtlety is, the same defect logged against the
  Gap-Finder. Narrate-and-transcribe works but is slow and makes Claude both instrument and scorer.
- **What survives:** the checkable-on-a-failed-attempt constraint above, and the finding that a
  prediction must name an input and an output rather than a pass/fail.

## Validation plan

| Tier | Who | Measures | Kill criterion |
|---|---|---|---|
| **V1** | Taylor, this week | The 3 belief-naming cards from session `probe-v2-439b8672` (2026-08-14), sealed in `v1_sealed_predictions_2026-08-17.md`, vs. matched controls. Measures whether the PREDICTED WRONG OUTPUT appears on a named input — not solve/fail | Flagged problems show no more predicted-shaped error than controls → the idea is dead |
| **V2** | 5–10 BYU students recruiting now | Precision, plus whether the card named something they did not already know about themselves | Cards read as restating what they already knew |
| **V3** | The fall pilot | Both numbers at scale; the AI-assisted-round question rides along | Precision or close rate at chance |

V1 runs on a spreadsheet and requires no build.

---

## Build

**Before V1:** the misconception → problem mapping only. Taylor's authoring, one pass per pattern.

**After V1, none of it blocking:** sealed-prediction emission at scoring time · attempt logging ·
close-loop instrumentation on the recheck.

---

## Logged, not yet built — the closing transfer problem (Taylor, 2026-08-17)

Taylor, in his words: *"would it be a big tweak if all of the questions were just to think about how
this problem should be tackled (like it is already) and then the last question is a transfer problem
just like in a session? The only difference is that this is just to see more info on what they know
and don't know."*

**Why this is the highest-yield change on the list.** The first live run (session `probe-v2-f67dd65b`)
produced 9 scored principles and exactly ONE card. The cause was not the matcher and not the catalog:
8 of 9 Scorer blurbs describe COVERAGE ("clear gap", "produced cold", "functional ownership") rather
than a belief the learner asserted, and only an asserted belief can be attached to a problem. A scan
made of "walk me through how you'd tackle this" questions collects self-report; a transfer problem
forces the learner to COMMIT to an approach on unfamiliar ground, which is what produces a
proposition that can be wrong.

Shape: the scan is unchanged, and one closing item hands a NEW problem and asks how they would attack
it. Read-only — the same close a session runs, but nothing is taught and nothing is confirmed.

Open questions before anyone writes prompt text: whether the closing problem is authored (per
material, like the catalog) or chosen by the agent · whether the transfer answer is scored as its own
principle or folded into the ones it touches · whether it fits inside the 20-minute ceiling Taylor
ruled on 2026-08-17. The scan's closing lives in the Gap-Finder prompt, so per the prompt-edit
protocol this is a technique-first, replay-tested change, and Scott sees it before it ships.

## Open, unruled

- **The Gap-Finder announces the map before the close happens.** It ends the scan with
  "that's everything — putting your map together now", then a transfer problem appears, which
  reads as a false ending (Taylor, first run, 2026-08-17). Patched in the runtime by wording the
  lead as a bridge ("Before I put that together — one last problem"). The durable fix is telling
  the Gap-Finder to hold the announcement when a close will follow — it cannot know that today,
  so the runtime would have to say so in the system prompt. That is a prompt edit: technique
  first, replay-tested, and Scott sees it.

- Price point for the pre-interview SKU. Claude's anchor: $29–49 against the $179 mock. Unruled.
- **The Gap-Finder stop rule needs re-ruling.** Taylor ruled on 2026-08-14 that a principle ends as
  soon as it can be marked — which optimizes breadth. A misconception card needs enough depth to
  *name the belief*, so the rule likely becomes: stay until the belief is named or absence is
  established. The prompt edit was never written; re-rule before drafting wording.
- Fall distribution still rests on the Reynolds conversation, which Taylor has set aside for now.

## Honest floor

- Card yield is unknown. Intro CS may sit largely in the absence bucket, in which case the product
  has little extra to say to that cohort and the two pilot courses will not perform alike.
- A confident wrong diagnosis costs more credibility than no diagnosis. Precision is not a nice-to-
  have; it is the product.
- Nothing here is invoiced this fall. The pilot's deliverable is proof, not revenue.
