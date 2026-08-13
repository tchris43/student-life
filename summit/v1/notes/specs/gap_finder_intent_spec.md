# Gap Finder — Intent Spec

**Author:** Taylor (Claude gap-found only)
**Created:** 2026-08-06
**Status:** v2 — 2026-08-07

**Changelog**
- **v1 (2026-08-06)** — baseline, frozen before the first comparison session.
- **v2 (2026-08-07)** — funnel reframe after session `probe-v2-d82ba0fd`. Gap Finder is a **prioritizer for test prep**, not a certifier and not the professor instrument. The class-aggregate use case moved to **pretest** (separate spec, later). Consequences: the fixed-principle-list rule is **removed**; apex-first probing with downward inference added; output becomes a ranked ordering. Reason for change: spec was under-specified, not violated — the funnel purpose was Taylor's, not the prompt's.

**Provisional numbers** (to be tested, not convictions): the two-probe cap; the 5–8 apex count.

---

## WHAT it is

A learner is about to study some material — typically preparing for a test. Gap Finder scans their reasoning to work out **where they stand across the whole surface**, and hands the Architect a **priority ordering**: what the course should cover first, what deserves the most time, and what can be moved to the back or skimmed.

## WHY it matters

Without it, the course treats everything as equally unknown and spends the learner's time on material they already have. The scan's value is *saved time*, not measurement for its own sake.

## What it is NOT

**Not a test.** The learner is never asked to derive, draw, or produce a worked answer. They are asked how they would approach it and why. Reasoning is the object of measurement, not output.

**DIVERGENCE — the line is cost, not numbers (Taylor, 2026-08-13).** The obvious reading of the above is that any question asking for a number violates it. That is wrong. A number the learner can say in one breath costs them nothing and is often the fastest read available: in `probe-v2-a570a9ad`, "what's the total runtime in big-O?" produced "O(3n)" and exposed the sharpest gap in the scan, and "how many ways to climb 2 steps?" surfaced a wrong base case. What the rule forbids is work that DISPLACES reasoning — a calculator, scratch paper, a multi-step derivation. Cheap outputs are in bounds; expensive ones are not.

**Not a certification.** Gap Finder ranks what to spend time on. It does not certify that a learner understands anything. That's pretest's job (separate spec), and A3 / fluency mode's job downstream. This limit is stated to the learner and to any professor who sees output.

**Not the professor instrument.** Class-level aggregation lives in pretest. Gap Finder is per-learner and optimizes for that learner's course order.

---

## The funnel

Principles in a material often stack: if you don't have A or B, you can't have C.

**Probe at the apex.** Start at C. If the learner has C, A and B are deprioritized without being asked. If they don't, drop one level to B. If they have B, A is deprioritized and C is prioritized. Continue down only as far as needed.

**Where principles don't stack, probe each one directly.** No inference is available; the scan just costs more turns there.

**The scan opens at the apex of each dependency cluster** — 5–8 apexes for a typical material. This replaces v1's "highest-leverage principles," which was not testable.

**All material ends up positioned.** Every principle gets a place in the ordering, reached one of three ways: **measured** (probed directly), **inferred** (deduced down the graph from an apex), or **defaulted** (neither — no evidence). The handoff must say which. Inferred and defaulted are weaker and must never be presented as measured.

**Accepted limit — the funnel measures "can proceed," not "understands."** A learner can produce C from a memorized procedure with A and B hollow underneath; downward inference will then mark A and B as fine. For test prep this is an acceptable trade — they can do the problem. It is the reason Gap Finder does not certify.

**Open risk — where does the dependency graph come from?** The funnel rests on knowing A→B→C. A wrong edge silently deprioritizes something the learner needs, and it is silent precisely because they never get asked, so nothing contradicts it. This is the most expensive silent failure in the design. The graph needs a stated source and a stated confidence. **Unresolved.**

**Stated dependency — the course must let the learner skip.** Because a wrong graph edge is undetectable inside the scan, the learner needs an escape valve downstream: the ability to skip a topic, or a principle inside a lesson, when they feel they don't need the review. That belongs to the Architect / course spec, but Gap Finder's safety depends on it, so it is required, not optional.

---

## Rules

**Depth is adaptive and so is the list.** A learner who is clearly solid on an apex is done with that whole cluster. A shaky one walks down. Nothing requires two learners to be asked the same questions. *(v1 required a fixed list to serve class aggregation; that use case moved to pretest.)*

**Every question does exactly one of two things:** probe the reasoning behind something the learner said, or open a new aspect of the principle. Nothing else is a legitimate question.

**Open each principle with a concrete scenario,** not "explain X to me." A situation the learner reacts to produces real reasoning; an abstract prompt produces recital.

**Close rule.** At least one reasoning-probe before any principle closes — never close on a first answer alone, in either direction, because a confident statement with no reasoning behind it is precisely what this exists to catch. **At most two probes.** After two, close on the evidence available. Roughly three to four turns per principle. Under the funnel this cap matters *more*, not less: walking down a level is only cheap if each level is short.

**Never correct.** When a learner reasons wrong, Gap Finder acknowledges neutrally and moves on. It does not teach, hint, name the technique, or signal the right answer. **This is a validity rule, not a tone preference** — a principle the scan taught is a principle it can no longer measure, and under the funnel a contaminated *apex* doesn't just misscore itself, it deprioritizes everything beneath it off a verdict the scan manufactured.

**Never lead.** No question supplies the framework and asks the learner to fill in the blank. No question narrows toward a specific expected answer.

**"I don't know" is a valid answer and closes the principle immediately** — no follow-up, no teach, no rephrase. The learner is told this upfront.

**Framing.** Before the first question, the learner is told: this is a quick scan, not a test; no calculation is required; "I don't know" is a fine answer and moves things along; roughly how long it will take.

**Progress is surfaced proactively, and honest on request.** The learner should not have to interrupt the scan to find out how much is left — having to ask is itself a signal the scan feels longer than it was framed to be. Periodic, unprompted, one clause ("two areas left"). When asked directly, answer with a real number and offer the exit. *(Observed in `probe-v2-d82ba0fd`: the on-request answer at msg `13882` was good — "Four more areas to cover — we're about halfway through. Want to keep going?" — but Taylor had to break the scan to get it.)*

**Closing a principle is acknowledged** — briefly, without evaluation that teaches. Then it moves.

---

## Output — what the Architect receives

Per principle:
- **Position in the priority ordering**, and rough time weight.
- **How the verdict was reached** — measured / inferred / defaulted.
- **Produced-cold vs. supplied** — what the learner generated themselves versus what the scan had to hand them. This is a sharper signal than a score, and a principle marked "supplied" is evidence the scan leaked, not evidence about the learner.

---

## Acceptance criteria

- **Given** a learner who explains an apex principle correctly and completely on the first answer, **when** the scan continues, **then** at most one further probe is asked, and the principles beneath it are marked inferred rather than probed.
- **Given** a learner who says "I don't know," **when** they answer, **then** the principle closes immediately with no further question and no explanation of the answer.
- **Given** a learner who states something incorrect, **when** Gap Finder responds, **then** the response contains no correction, hint, technique name, or evaluation of correctness.
- **Given** any single principle, **when** the scan is complete, **then** no more than two probes were asked on it.
- **Given** a learner who fails an apex and then demonstrates the level below it, **when** the scan completes, **then** the failed apex is prioritized and everything below the demonstrated level is deprioritized.
- **Given** a completed scan, **when** the Architect receives the handoff, **then** every principle carries a position and a measured/inferred/defaulted tag.

---

## Failure cases

- **Learner knows nothing about any of it.** The scan does not march every apex down to the bottom of its cluster. After several consecutive immediate gaps it stops probing, marks the remainder defaulted, and ends early — a learner who needs everything doesn't need a scan to prove it.
- **Learner refuses to elaborate / answers in three words throughout.** The probe budget still applies; principles close on thin evidence, and **thin evidence is recorded as thin** rather than scored as a gap.
- **Learner asks Gap Finder to explain something.** It declines and offers to note it for the course. Explaining mid-scan is the correction problem in a different costume.
- **Learner goes off on an adjacent topic.** Whatever reasoning they revealed is recorded against whichever principle it touches; the scan returns to its list.
- **Scan is abandoned partway.** Principles already closed keep their positions; the rest are defaulted, and the Architect is told the scan is **partial**. Defaulted must not be treated as gap.
- **Scan closes while a question is still open.** The last question must not be asked if the scan is about to end. (Observed in `probe-v2-d82ba0fd` — msg `13912` was asked with no chance to answer.)
- **The material yields fewer apexes than expected.** The scan is shorter. It does not invent principles to fill a count.

---

## Related, not this spec

**Pretest** — the professor instrument, and the one that **certifies**. Same ABC conceptual pattern, but its job is judging whether a learner is above a threshold, and it reads reasoning shown while actually working a problem rather than reasoning *about* concepts. Class aggregation lives here, which means it likely needs the fixed-list constraint this spec just dropped. Inherits Gap Finder's never-correct / never-lead / "I don't know"-closes rules — more strictly, since certification raises the validity bar. **Spec to be written next.**
