# Scott Meeting Prep — 2026-04-08

**Goal of meeting:** Align on summer gameplan, lock validation methodology, decide door-to-door angle, set values guardrails.

---

## 1. Door-to-door reps angle (Scott's recent headway) — START HERE

This is new info from Scott and reframes a lot. Discuss before locking validation.

**Questions to answer:**
- Who specifically is Scott talking to? Companies, individuals, trainers?
- What problem do they say Summit solves for them? (Onboarding speed? Objection handling? Product knowledge?)
- What's the buying motion — is a company paying, or individual reps?
- Timeline — do they want something this summer, or exploratory?
- Does this *replace* or *parallel* the student-tester path for validation?

**Why it matters:** If door-to-door is a real near-term customer, validation could happen against paying users in a real domain — much stronger signal than friend testers. But it also pulls Summit away from the original education mission, so we need to be deliberate.

---

## 2. Values / vetting — non-negotiable conversation

**The concern:** Summit's pedagogy is content-agnostic. If we sell to door-to-door sales orgs, we need to be confident we're not training manipulators who rip people off.

**My current take (for Scott to push on):**
- The spec is *structurally* biased against manipulation (forces generation, schema-building, mastery = correct answer + correct reasoning, perspective-flipping).
- But content vetting is still required because the spec doesn't care what's being learned.
- Walking away cedes the market to worse tools — better to engage with vetting than abstain.

**Decisions to make together:**
- **Customer vetting bar:** What kind of company do we refuse to work with? (e.g., active AG actions, BBB pattern, deceptive contract practices)
- **Content vetting:** Do we get to see/approve the source material a customer loads into Summit?
- **Red lines:** What use cases are off-limits even if profitable?
- **Concrete test case — APtive:** Pest control, Utah-based, door-to-door. **Pennsylvania AG Consent Order May 2023, $220K penalty, for failing to honor cancellation rights and solicitation permits.** BBB and consumer complaints cite high-pressure tactics, misleading info, difficulty canceling. *Would we sell to APtive?* If no, why not — and what's the principle that excludes them but includes others?

---

## 3. Validation methodology — OPEN, decide together

I drafted a Two-Topic Within-Subject Transfer Test (one tester learns Topic A via Summit, Topic B via normal study, transfer-test both after 5–7 days). **But I'm not confident it's the right move and I'm not sure we can find the right student testers.**

**Questions for Scott:**
- Does transfer testing match what *he* thinks the spec is claiming?
- Would he rather validate via:
  - **(a) Process fidelity** — read audit logs, confirm Summit is executing the spec's rules (no learning outcome measured, just behavioral fidelity)
  - **(b) Qualitative depth interviews** — small N, deep before/after interviews on conceptual understanding
  - **(c) Self-experimentation** — Taylor + Scott use it on their own learning, document what happens
  - **(d) Transfer testing** — original plan
  - **(e) Hybrid**
- Does Scott have BYU professor connections who could supply pre-self-selected student testers (office hours, study groups)?
- If door-to-door becomes the path, does validation shift to a sales-knowledge transfer test instead?

---

## 4. Spec triage — what to encode first

Plan is to encode in-session rules from Sections 1.0, 2.1, 2.2, 2.3, plus core 5.0. Defer Probe (3.0), Gameplan (4.0), Cognitive State (7.0) until core loop is proven.

**Questions for Scott:**
- Of Section 2.2 (Push Back) — which rules are load-bearing vs which can wait?
- Scaffolding Boundary, Vocabulary Labeling Rule, "never give the answer when close" — which of these does Scott consider non-negotiable for v0.1?
- For Zero-Knowledge Case, Cognitive Restructuring, Interleaving — OK to encode as one-line rules without deep mechanics for v0.1?

---

## 5. Cadence + working rhythm

- Lock weekly (or twice-weekly) meeting slot through end of summer
- Async expectations: how does Scott want transcripts/audit-log summaries delivered?
- Stop conditions: when do we bring Scott in for a full prompt rewrite session vs Taylor iterating alone?

---

## 6. Things to SHOW Scott in the meeting

- The spec_section_2 notes file (proves Taylor genuinely worked through Section 2)
- The summer 2026 gameplan memory file (umbrella plan)
- Current `prompt.json` (the gap — what it doesn't yet do)
- `audit-log.csv` format (the validation instrument)

---

## 7. What I want to walk away with

1. ✅ Door-to-door angle: real, parallel, or deferred?
2. ✅ Values/vetting: concrete bar, APtive decision as test case
3. ✅ Validation methodology locked (or at least narrowed to 1–2 options)
4. ✅ Spec triage: which 3–5 rules go in v0.1 of prompt.json
5. ✅ Meeting cadence locked
6. ✅ Stop conditions written down
