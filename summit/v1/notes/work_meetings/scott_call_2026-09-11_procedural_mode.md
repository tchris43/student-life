# Scott call — 2026-09-11 — procedural mode, Probe mode-split, "Friction" rebrand

Source: full voice transcript, captured in-session. Scott = pedagogy/intent author throughout.
Scott asked Taylor to send him a todo with everything raised here.

---

## 1. The new idea — a PROCEDURAL mode (Scott's)

**The gap it names.** Summit today teaches *why* code works. For a CS learner whose
real goal is a coding exam or an interview, understanding-the-concept is necessary but
not sufficient — they also have to be able to *produce* the thing under conditions.
Scott's framing: knowing a hammer hits nails is not the same as pulling the right tool
out of the belt and using it correctly.

**Where it sits in the taxonomy.** Not conceptual, not recall — a **bridge between
them**. It is still conceptual work (you must choose the right base case, the right
account, the right algorithm) but it is judged on whether you can *deploy* it. Today the
only two axes are conceptual and recall; procedural is the third.

**Architectural shape they landed on** (Scott's proposal, Taylor agreed):
- Agent 3 runs as normal and builds the concept.
- Then, **instead of the transfer problem**, hand off to a **practice session**.
- Practice session drops the learner into the realistic situation and asks them to
  actually write the code. Scaffolding reduces over turns — starts at "I have to design
  a website, I don't know where to begin," ends at "you have a website, it needs these
  factors, give me all the code."

**What practice mode IS — Scott's exact contrast with Probe:**

| | Probe (Gap Finder) | Procedural / practice |
|---|---|---|
| Reasoning | pushes for it, asks "why did you do that" | doesn't worry about it — covered in the prior session |
| Answers | **refuses** to give them | **helps**, gives them |
| Purpose | purely diagnostic | training module / practice test |

Taylor's line: *"it's a lot like Gap Finder, deliberately on the other end of it."*
It is a practice test, not a diagnostic.

**Scoping decisions made on the call:**
- Lives in **Projects**, not Probe. Principles may later flow back into Probe, but Probe
  stays a separate idea.
- **Priority: second, right beneath the pilot.** Background work, not Friday work.
- Scott is building the prompt side himself and trying to keep the backend footprint
  small — *"probably just another text box, maybe some tokens."* He had not read the
  prompt yet as of this call.
- Deliberately not overbuilt — get the pilot ready first.

**Worked example used throughout — recursion / Fibonacci.** Realistic Probe output for
Scott's intro class: *"you don't understand the stopping condition."* Both agreed the
*reasoning* for that gap resolves almost instantly once stated ("it'll loop forever" —
everyone immediately accepts it). The hard part is **choosing the right base case**,
which is exactly the procedural slice.

---

## 2. Per-class read — which of Scott's courses needs what

Scott's own assessment of his four course contexts:

- **Intro CS class (test readiness)** — Probe/Gap Finder probably covers it. Students
  won't write much code on the test; they select whether code is correct. Some
  procedural value, but not required.
- **Algorithms / interview-prep class** — *the tricky one.* Wants gap-finding on
  algorithm concepts, but Scott thinks it "could really benefit from having them write
  more code." **Must keep the conceptual half** — the whole point of the class is knowing
  when to reach for which algorithm. This is the strongest case for conceptual→procedural
  chaining.
- **Database class (possible assignment)** — completely conceptual. Probe alone is fine.
- **Non-CS example — Isaiah:** procedure is not helpful, pure conceptual.
- **Non-CS example — accounting:** you can know what an asset is and still not be able
  to record one on a balance sheet. Strong procedural case.

**Open product question this raises:** in the pre-project experience (master intake →
architect → decomposer), **a professor should be able to declare what they want** —
conceptual only, procedural only, or both. Possibly "drop Agent 3 entirely and send them
straight into procedure." Scott called this still fuzzy in his own mind.

---

## 3. Probe — one mode or three? (Scott's open question, unresolved)

Scott raised it and it did **not** get settled.

- Gap Finder is the only Probe mode with real work in it; it is what Probe runs on
  almost all the time.
- **The pretest and basic-probe prompts are effectively dead placeholders.** Scott's
  words: treat them *"less like an audit and more like a blank canvas."*
- The question: keep investing only in Gap Finder, or split into three modes serving
  (a) test-readiness / mimic-the-test, (b) interview-prep gap-finding, (c) pure
  conceptual check?
- Scott's lean: Gap Finder may already cover (b) and (c); (a) is where a real pretest
  mode might be needed.

**Agreed action:** Scott will spend time this week auditing the current Probe pipeline
himself (he hasn't experienced it recently), think about the mode split, and may edit
prompts directly. Taylor is lead on Probe; Scott explicitly asked to collaborate rather
than take over, and Taylor said yes. **Gap Finder is where all the work is — treat edits
there as load-bearing; the other two are open canvas.**

---

## 4. "Friction" — possible rebrand of Summit

Trigger: a BYU talk (Scott heard it, Taylor hasn't listened yet) on **AI displacing
critical thinking** — that we need friction and struggle to learn, that it changes us.

- Scott: *"friction is a built name, and everyone on campus is gonna know what it means."*
  Pitch to BYU becomes: we listened to a president talk about AI, and built an AI that
  **creates** friction instead of eliminating it.
- Taylor liked it — the inversion (everyone else removes friction; we add it) is the same
  instinct behind the name "learnHarder." Unsure how it reads off-campus.
- **Scott's position:** BYU pilot is the biggest client; he'd be down to rename outright
  for the pilot, contingent on a simple logo. Taylor: fine to rebrand whenever, but keep
  it as-is for the pilot to avoid slowing Friday down.
- **Domains checked live on the call: friction.com is for sale; friction.ai is for sale
  with a $98k minimum offer.** Both dead ends. No domain decision made.
- **Nothing was decided.** No rename is in flight.

---

## 5. Other items from the call

- **Taylor's Friday bar:** hard push through Friday to get quality high enough to say
  "it's ready to use now." Procedural mode explicitly sits *beneath* that.
- **Scott offered to hunt prompt bugs** ("some prompts that sometimes bug").
- **Scott asked Taylor to look at the newer, more designable Probe pipeline and give
  feedback on it.**
- **Shared calendar:** Taylor described his Momentum scheduler + API key setup that lets
  his Claude book his own work blocks — that's how the Friday estimate was derived. Scott
  asked about a shared calendar so he can see when Taylor is working. Taylor said yes.
- Scott confirmed he was fine being recorded.

---

## 6. What is NOT decided (do not build against these)

- Whether procedural is a mode of Agent 3, a separate agent, or a new session type.
- Whether a professor can select conceptual / procedural / both at intake, and where
  that setting lives.
- Whether Probe splits into three modes.
- Whether Summit becomes Friction.
