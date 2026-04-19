# Summit plan — when decisions happen, what triggers them

**Principle:** plan *when* to decide, not *what* to do. Decisions are the anchors; actions flex to meet them.

**Division of labor:**
- **Taylor:** all code, product architecture, prompt iteration. Observes sessions (live or recorded) so iteration is grounded in real user context.
- **Scott:** everything external — recruiting (reps, students, professors), running sessions, Noah relationship, spec evolution. Taylor helps where capacity allows.
- **Both:** decide together at every gate. Review written learnings jointly.

**Capacity:** Taylor ~15 hrs/week (consistent, around the internship). Scott ~20 hrs/week. Combined ~35 hrs/week.

---

## Phase 1 — Prep (Apr 18 – 27)

**Actions**
- Taylor: polish product for L0, finalize v0.1 prompt.
- Scott: text Noah for 3–5 real Aptive objections, start rep recruitment, start professor outreach for fall (long lead time — begin now).
- Both: write pre-committed L0 validation criteria together.

**Decision at end of window:** ready to run L0?

**Criteria for readiness**
- Written L0 validation criteria signed off by both founders
- At least 1 rep scheduled for an L0 call
- At least 1 student tester identified for Apr 28+

---

## Phase 2 — L0, both markets (Apr 28 – May 11)

**Actions**
- Scott: run 1–2 student sessions and 1 rep session. Scott's recent Econ classmate session also counts.
- Taylor: observe each session (live or recorded) so the next prompt iteration is grounded in real context.
- Both: write a 1-paragraph learning after every session.

**Decision at end of window:** Which market(s) validated?

**Criteria for validation (draft — refine together in Phase 1)**
- **Generation:** user's second attempt at an answer is meaningfully better than the first
- **Rule fidelity:** Summit never gave the answer, never assigned reading, never introduced a term before the concept was built
- **Engagement:** user pushed back, stayed in the session, did not quit out of frustration
- **Return intent:** user says they would do another session
- **No total breakdown:** no session ended with user confused or worse off than they started

---

## Phase 3 — L1, iterate against reality (May 12 – early August)

**Cadence:** biweekly loops per validated market. Each loop:
1. Taylor revises prompt based on last loop's written learnings.
2. Scott runs 1–2 new sessions (fresh testers each time) per validated market.
3. Taylor observes, both write learnings.

**Decision at each loop:** continue, adjust, or pivot?

**Criteria loop-over-loop**
- Rule violations are decreasing (or stable at zero)
- Engagement is holding — users finish sessions and some return voluntarily
- Each session produces at least one moment of generation Summit didn't hand them

**Stop conditions**
- **Persevere** if 3 loops show decreasing rule violations + productive engagement
- **Iterate** up to 5 loops if progress is present but not yet reliable
- **Pivot** if 5 loops still show failure → emergency founder session

---

## Phase 4 — L1 gate decision (late July)

**Decision:** Which market has a reliable-enough prompt to scale?

**Criteria**
- 3+ consecutive loops with consistent engagement and no systematic Rule 1 drift
- At least one user has demonstrated durable understanding (applied the concept to a new problem, not just recalled it)
- Founders agree the prompt is ready for multi-user deployment, not just tester-by-tester

---

## Phase 5 — L2, build for the validated path (August)

**Actions (only for whichever market cleared L1)**
- **Education:** professor-facing configuration, implementer onboarding, BYO-tokens design.
- **D2D:** multi-objection session flow, shared audit log Scott and Noah can both see.
- Scott keeps running at least 1 session per validated market per week — don't stop measuring during build.

**Capacity guardrail:** L2 scope = minimum viable pilot only. For every feature, ask: *"does September's pilot literally fail without this?"* If no, defer. Taylor has ~60 hrs of build time in August. That budget cannot absorb full-spec L2 — only the minimum the pilot needs.

**Milestone by end of August:** a committed professor partner for fall classroom pilot (if education cleared). No professor → no L3 on the education side.

**Decision at end of August:** Is the system ready for a real pilot?

**Criteria**
- Professor has loaded source material and has a class roster
- Measurement plan for the pilot agreed with the professor
- Summit runs stably for multi-user use
- D2D side: Noah has his audit dashboard and has confirmed reps will use it

---

## Phase 6 — L3, pilot (September onward)

**Actions**
- **D2D:** Aptive off-season pilot if D2D cleared L2. Scott coordinates Noah and reps. Taylor maintains product.
- **Education:** fall classroom pilot if education cleared L2 AND professor is committed.

**Decision at end of fall:** Does real-world use confirm what L0–L2 data suggested?

**Criteria** (set when L3 begins — depends on which pilot runs and the comparison baseline)

---

## Parallel threads (ongoing all summer)

- **Noah updates (Scott):** event-driven at major points — L0 results, L1 breakthroughs, when approaching the pilot ask. Not on a fixed cadence.
- **Professor recruitment (Scott, Taylor helps):** starts in Phase 1. Target: committed partner identified by mid-July, committed in writing by end of August.
- **Founder sync:** cadence TBD with Scott. Short check-in + any decisions pending from the current phase.

---

## Early-warning triggers (re-scope if any of these fire)

- Taylor loses 2+ consecutive weeks of Summit time to internship overflow → emergency founder meeting to cut scope
- No professor has engaged by end of June → professor recruitment becomes the #1 priority until resolved
- L0 runs beyond May 18 without clear validated/ambiguous/failed call → founder meeting to decide why, and whether to force a call

---

## Open questions for Scott

1. Do the draft L0 validation criteria feel right, or should they be tightened?
2. Who's Scott's best professor lead? What's the outreach plan?
3. What cadence does Scott want for the founder sync — weekly, biweekly, ad-hoc?
